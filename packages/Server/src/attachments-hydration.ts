import { Metadata, RunView, type RunViewParams, type RunViewResult, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
  AssertValidUUID,
  COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
  ClassifyAttachmentKind,
  ComputeAttachmentContentByteLength,
  EscapeSqlLiteral,
  IsFeaturedLibraryFolder,
  NormalizeAttachmentMimeType,
  ResolveAuthoritativeFileUrl,
  SanitizePersistedAttachmentUrl,
  type CommunityArtifactAttachmentItem,
  type CommunityAttachmentItem,
  type CommunityFileAttachmentItem,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import { authorizePostAccess, resolveForumAccess, resolveSpaceAccess } from './attachments-access.ts';
import {
  COLLABORATION_SPACE_ITEMS_ENTITY,
  DEFAULT_LIBRARY_PAGE_SIZE,
  MAX_ATTACHMENTS_SCAN,
  MAX_FORUMS_PER_SPACE,
  MAX_LIBRARY_PAGE_SIZE,
  MJ_ARTIFACT_VERSIONS_ENTITY,
  MJ_ARTIFACTS_ENTITY,
  MJ_FILES_ENTITY,
  PUBLICLY_READABLE_POST_STATUSES,
  buildSqlInUuidList,
  extractRecordUuid,
  tryResolveEntityId,
  type CollaborationSpaceItemRow,
  type ForumArtifactPostRow,
  type ForumPostAttachmentRow,
  type ForumPostRow,
  type ForumRow,
  type MJArtifactRow,
  type MJArtifactVersionRow,
  type MJFileRow,
  type QuerySpaceMediaLibraryParams,
  type SpaceMediaLibraryQueryResult,
} from './attachments-types.ts';

export async function loadSpaceItemsMap(
  spaceItemIds: ReadonlyArray<string>,
  expectedSpaceId: string,
  canSeeTeamBand: boolean,
  contextUser: UserInfo,
): Promise<Map<string, CollaborationSpaceItemRow>> {
  const map = new Map<string, CollaborationSpaceItemRow>();
  if (spaceItemIds.length === 0) {
    return map;
  }
  const rv = new RunView();
  const res = await rv.RunView<CollaborationSpaceItemRow>(
    {
      EntityName: COLLABORATION_SPACE_ITEMS_ENTITY,
      ExtraFilter: `ID IN (${buildSqlInUuidList(spaceItemIds, 'spaceItemIds')})`,
      Fields: ['ID', 'SpaceID', 'EntityID', 'RecordID', 'Band', 'Folder', 'ArtifactVersionID', '__mj_CreatedAt'],
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    },
    contextUser,
  );
  if (!res?.Success) {
    throw new Error(`Unable to load SpaceItems: ${res?.ErrorMessage ?? 'query failed'}.`);
  }
  for (const si of res.Results ?? []) {
    if (!UUIDsEqual(si.SpaceID, expectedSpaceId)) {
      continue;
    }
    if (!canSeeTeamBand && si.Band === 'Team') {
      continue;
    }
    map.set(si.ID.toLowerCase(), si);
  }
  return map;
}

export async function hydrateAttachmentItems(params: {
  attachments: ReadonlyArray<ForumPostAttachmentRow>;
  spaceItemsMap: Map<string, CollaborationSpaceItemRow>;
  postMap: Map<string, ForumPostRow>;
  forumMap: Map<string, ForumRow>;
  contextUser: UserInfo;
}): Promise<CommunityAttachmentItem[]> {
  const md = new Metadata();
  const rv = new RunView();

  const artifactsEntityId = await tryResolveEntityId(md, MJ_ARTIFACTS_ENTITY, params.contextUser);
  const artifactVersionIds = new Set<string>();
  const artifactIds = new Set<string>();
  const fileIds = new Set<string>();

  for (const att of params.attachments) {
    const si = params.spaceItemsMap.get(att.SpaceItemID.toLowerCase());
    if (!si) continue;
    if (si.ArtifactVersionID) {
      artifactVersionIds.add(si.ArtifactVersionID);
    }
    const recordUuid = extractRecordUuid(si.RecordID);
    if (recordUuid) {
      if (artifactsEntityId && UUIDsEqual(si.EntityID, artifactsEntityId)) {
        artifactIds.add(recordUuid);
      } else {
        fileIds.add(recordUuid);
      }
    }
  }

  const versionMap = new Map<string, MJArtifactVersionRow>();
  if (artifactVersionIds.size > 0) {
    const verRes = await rv.RunView<MJArtifactVersionRow>(
      {
        EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
        ExtraFilter: `ID IN (${buildSqlInUuidList(Array.from(artifactVersionIds), 'artifactVersionIds')})`,
        Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
        ResultType: 'simple',
        MaxRows: MAX_ATTACHMENTS_SCAN,
      },
      params.contextUser,
    );
    if (verRes?.Success) {
      for (const v of verRes.Results ?? []) {
        versionMap.set(v.ID.toLowerCase(), v);
        artifactIds.add(v.ArtifactID);
        if (v.FileID) {
          fileIds.add(v.FileID);
        }
      }
    }
  }

  const postIds = Array.from(new Set(params.attachments.map((a) => a.PostID)));
  type HydrateBatchRow = MJArtifactRow | MJFileRow | MJArtifactVersionRow | ForumArtifactPostRow;
  const hydrateQueries: RunViewParams[] = [];
  const artIdx = artifactIds.size > 0 ? hydrateQueries.length : -1;
  if (artifactIds.size > 0) {
    hydrateQueries.push({
      EntityName: MJ_ARTIFACTS_ENTITY,
      ExtraFilter: `ID IN (${buildSqlInUuidList(Array.from(artifactIds), 'artifactIds')})`,
      Fields: ['ID', 'Name', 'TypeID', 'Type'],
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    });
  }
  const fileIdx = fileIds.size > 0 ? hydrateQueries.length : -1;
  const compIdx = fileIds.size > 0 ? hydrateQueries.length + 1 : -1;
  if (fileIds.size > 0) {
    hydrateQueries.push(
      {
        EntityName: MJ_FILES_ENTITY,
        ExtraFilter: `ID IN (${buildSqlInUuidList(Array.from(fileIds), 'fileIds')})`,
        ResultType: 'simple',
        MaxRows: MAX_ATTACHMENTS_SCAN,
      },
      {
        EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
        ExtraFilter: `FileID IN (${buildSqlInUuidList(Array.from(fileIds), 'companionFileIds')})`,
        Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
        OrderBy: 'VersionNumber DESC',
        ResultType: 'simple',
        MaxRows: MAX_ATTACHMENTS_SCAN,
      },
    );
  }
  const apIdx = postIds.length > 0 ? hydrateQueries.length : -1;
  if (postIds.length > 0) {
    hydrateQueries.push({
      EntityName: COMMUNITY_ENTITY_NAMES.ForumArtifactPosts,
      ExtraFilter: `ID IN (${buildSqlInUuidList(postIds, 'artifactPostIds')})`,
      Fields: ['ID', 'ArtifactID', 'PinnedArtifactVersionID', 'SpaceItemID', 'ArtifactModality', 'CollaborationMode', 'ShowInlinePreview'],
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    });
  }

  const hydrateResults =
    hydrateQueries.length > 0 ? await rv.RunViews<HydrateBatchRow>(hydrateQueries, params.contextUser) : [];

  const artifactMap = new Map<string, MJArtifactRow>();
  if (artIdx >= 0) {
    const artRes = hydrateResults[artIdx] as RunViewResult<MJArtifactRow> | undefined;
    if (artRes?.Success) {
      for (const a of artRes.Results ?? []) {
        artifactMap.set(a.ID.toLowerCase(), a);
      }
    }
  }

  const fileMap = new Map<string, MJFileRow>();
  if (fileIdx >= 0) {
    const fileRes = hydrateResults[fileIdx] as RunViewResult<MJFileRow> | undefined;
    if (fileRes?.Success) {
      for (const f of fileRes.Results ?? []) {
        fileMap.set(f.ID.toLowerCase(), f);
      }
    }
  }

  const companionVersionByFileId = new Map<string, MJArtifactVersionRow>();
  if (compIdx >= 0) {
    const compRes = hydrateResults[compIdx] as RunViewResult<MJArtifactVersionRow> | undefined;
    if (compRes?.Success) {
      for (const v of compRes.Results ?? []) {
        if (!v.FileID) continue;
        const key = v.FileID.toLowerCase();
        const existing = companionVersionByFileId.get(key);
        if (!existing || (v.VersionNumber ?? 0) > (existing.VersionNumber ?? 0)) {
          companionVersionByFileId.set(key, v);
        }
      }
    }
  }

  const artifactPostMap = new Map<string, ForumArtifactPostRow>();
  if (apIdx >= 0) {
    const apRes = hydrateResults[apIdx] as RunViewResult<ForumArtifactPostRow> | undefined;
    if (apRes?.Success) {
      for (const ap of apRes.Results ?? []) {
        artifactPostMap.set(ap.SpaceItemID.toLowerCase(), ap);
      }
    }
  }

  const results: CommunityAttachmentItem[] = [];
  for (const att of params.attachments) {
    const si = params.spaceItemsMap.get(att.SpaceItemID.toLowerCase());
    const post = params.postMap.get(att.PostID.toLowerCase());
    if (!si || !post) {
      continue;
    }
    const forum = params.forumMap.get(post.ForumID.toLowerCase());
    const version = si.ArtifactVersionID ? versionMap.get(si.ArtifactVersionID.toLowerCase()) ?? null : null;
    const recordUuid = extractRecordUuid(si.RecordID);
    const isDirectArtifact = Boolean(artifactsEntityId && UUIDsEqual(si.EntityID, artifactsEntityId));
    const isFileBackedVersion = Boolean(version && version.ContentMode === 'File');
    const linkedArtifactPost = artifactPostMap.get(si.ID.toLowerCase()) ?? null;
    const resolvedArtifactId =
      linkedArtifactPost?.ArtifactID ??
      (!isFileBackedVersion && isDirectArtifact ? recordUuid : null) ??
      (version && version.ContentMode !== 'File' ? version.ArtifactID : null);

    const featureInLibrary = IsFeaturedLibraryFolder(si.Folder);
    const createdAt = att.__mj_CreatedAt ?? si.__mj_CreatedAt ?? post.__mj_CreatedAt ?? null;

    if (resolvedArtifactId) {
      const artifact = artifactMap.get(resolvedArtifactId.toLowerCase()) ?? null;
      const item: CommunityArtifactAttachmentItem = {
        id: att.ID,
        kind: 'artifact',
        spaceId: si.SpaceID,
        postId: post.ID,
        spaceItemId: si.ID,
        forumPostAttachmentId: att.ID,
        artifactId: resolvedArtifactId,
        artifactVersionId: linkedArtifactPost?.PinnedArtifactVersionID ?? version?.ID ?? si.ArtifactVersionID,
        artifactTypeName: artifact?.Type?.trim() || 'Artifact',
        artifactName: artifact?.Name || version?.Name || att.Caption || 'Untitled Artifact',
        previewContent: version?.Content ?? null,
        contentType: version?.MimeType ?? null,
        versionNumber: version?.VersionNumber ?? null,
        modality: linkedArtifactPost?.ArtifactModality ?? null,
        collaborationMode: linkedArtifactPost?.CollaborationMode ?? null,
        showInlinePreview: linkedArtifactPost?.ShowInlinePreview ?? true,
        caption: att.Caption,
        sequence: att.Sequence,
        featureInLibrary,
        folder: si.Folder,
        band: si.Band,
        authorUserId: post.AuthorUserID,
        authorName: post.AuthorUser ?? null,
        createdAt,
        postTitle: post.Title,
        forumId: forum?.ID ?? post.ForumID,
        forumName: forum?.Name ?? null,
      };
      results.push(item);
      continue;
    }

    const fileId = version?.FileID ?? (isDirectArtifact ? null : recordUuid);
    const companionVer = fileId ? companionVersionByFileId.get(fileId.toLowerCase()) ?? null : null;
    const artifactId = version?.ArtifactID ?? companionVer?.ArtifactID ?? (isDirectArtifact ? recordUuid : null);
    const fileRow = fileId ? fileMap.get(fileId.toLowerCase()) ?? null : null;
    const fileName = version?.FileName || fileRow?.Name || companionVer?.FileName || att.Caption || 'attachment';
    const mimeType = NormalizeAttachmentMimeType(
      version?.MimeType || fileRow?.ContentType || companionVer?.MimeType || 'application/octet-stream',
    );
    const kind = ClassifyAttachmentKind(mimeType, false);
    const normalizedKind = kind === 'artifact' ? 'file' : kind;
    const rawContentOrFileUrl =
      version?.Content ??
      (fileRow ? ResolveAuthoritativeFileUrl(fileRow, normalizedKind) : null) ??
      companionVer?.Content ??
      null;
    const safeUrl =
      SanitizePersistedAttachmentUrl(
        rawContentOrFileUrl,
        normalizedKind,
      ) ?? '';
    const resolvedSizeBytes =
      version?.ContentSizeBytes ??
      ComputeAttachmentContentByteLength(version?.Content, version?.ContentMode) ??
      fileRow?.ContentSizeBytes ??
      fileRow?.Size ??
      companionVer?.ContentSizeBytes ??
      ComputeAttachmentContentByteLength(companionVer?.Content, companionVer?.ContentMode) ??
      0;

    const item: CommunityFileAttachmentItem = {
      id: att.ID,
      kind: normalizedKind,
      spaceId: si.SpaceID,
      postId: post.ID,
      spaceItemId: si.ID,
      forumPostAttachmentId: att.ID,
      fileId,
      fileName,
      mimeType,
      sizeBytes: resolvedSizeBytes,
      url: safeUrl,
      artifactId,
      artifactVersionId: version?.ID ?? si.ArtifactVersionID ?? companionVer?.ID ?? null,
      caption: att.Caption,
      sequence: att.Sequence,
      featureInLibrary,
      folder: si.Folder,
      band: si.Band,
      authorUserId: post.AuthorUserID,
      authorName: post.AuthorUser ?? null,
      createdAt,
      postTitle: post.Title,
      forumId: forum?.ID ?? post.ForumID,
      forumName: forum?.Name ?? null,
    };
    results.push(item);
  }

  return results;
}

/**
 * Queries attachments for a single authorized post (fail-closed if caller lacks read access).
 */
export async function queryPostAttachments(params: {
  postId: string;
  contextUser: UserInfo;
}): Promise<CommunityAttachmentItem[]> {
  const auth = await authorizePostAccess(params.postId, 'read', params.contextUser);
  const { post, forumContext, spaceAccess } = auth;
  const { forum } = forumContext;
  const rv = new RunView();

  const attRes = await rv.RunView<ForumPostAttachmentRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPostAttachments,
      ExtraFilter: `PostID = '${AssertValidUUID(post.ID, 'post.ID')}'`,
      Fields: ['ID', 'PostID', 'SpaceItemID', 'Caption', 'Sequence', '__mj_CreatedAt'],
      OrderBy: 'Sequence ASC, __mj_CreatedAt ASC',
      ResultType: 'simple',
      MaxRows: COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST * 2,
    },
    params.contextUser,
  );
  if (!attRes?.Success) {
    throw new Error(`Unable to load attachments for Post ${post.ID}: ${attRes?.ErrorMessage ?? 'query failed'}.`);
  }
  const rows = attRes.Results ?? [];
  if (rows.length === 0) {
    return [];
  }

  const spaceItemIds = Array.from(new Set(rows.map((r) => r.SpaceItemID)));
  const spaceItemsMap = await loadSpaceItemsMap(spaceItemIds, forum.SpaceID, spaceAccess.canSeeTeamBand, params.contextUser);
  const postMap = new Map<string, ForumPostRow>([[post.ID.toLowerCase(), post]]);
  const forumMap = new Map<string, ForumRow>([[forum.ID.toLowerCase(), forum]]);

  return hydrateAttachmentItems({
    attachments: rows,
    spaceItemsMap,
    postMap,
    forumMap,
    contextUser: params.contextUser,
  });
}

/**
 * Queries the Space Media & Artifacts Library scoped strictly to authorized spaces and forums.
 * Never leaks `PrivateForum` or `Team`-band media to unauthorized callers, enforces bounded
 * pagination (`maxRows` <= 100), and sanitizes every returned URL.
 */
export async function querySpaceMediaLibrary(
  params: QuerySpaceMediaLibraryParams,
): Promise<SpaceMediaLibraryQueryResult> {
  if (!params.contextUser || !params.contextUser.ID) {
    throw new Error('Space media library query requires an authenticated contextUser.');
  }
  AssertValidUUID(params.contextUser.ID, 'contextUser.ID');
  const validSpaceId = AssertValidUUID(params.spaceId, 'spaceId');
  const rv = new RunView();

  const spaceAccess = await resolveSpaceAccess(validSpaceId, params.contextUser);
  if (!spaceAccess.canReadSpace) {
    throw new Error(`Caller is not authorized to query media library for Space ${validSpaceId}.`);
  }

  const forumsRes = await rv.RunView<ForumRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.Forums,
      ExtraFilter: `SpaceID = '${validSpaceId}'`,
      Fields: ['ID', 'SpaceID', 'Name', 'VisibilityBand', 'InheritsSpaceMembers', 'PostingPolicy', 'Status'],
      ResultType: 'simple',
      MaxRows: MAX_FORUMS_PER_SPACE,
    },
    params.contextUser,
  );
  if (!forumsRes?.Success) {
    throw new Error(`Unable to load Forums for Space ${validSpaceId}: ${forumsRes?.ErrorMessage ?? 'query failed'}.`);
  }

  const authorizedForums = new Map<string, ForumRow>();
  for (const forum of forumsRes.Results ?? []) {
    const forumAccess = await resolveForumAccess(forum, spaceAccess, params.contextUser);
    if (forumAccess.decision.canReadForum) {
      authorizedForums.set(forum.ID.toLowerCase(), forum);
    }
  }

  if (params.forumId) {
    const validRequestedForumId = AssertValidUUID(params.forumId, 'forumId');
    const requested = authorizedForums.get(validRequestedForumId.toLowerCase());
    if (!requested) {
      throw new Error(`Caller is not authorized to access Forum ${validRequestedForumId} in Space ${validSpaceId}.`);
    }
    authorizedForums.clear();
    authorizedForums.set(requested.ID.toLowerCase(), requested);
  }

  if (authorizedForums.size === 0) {
    return { items: [], totalCount: 0, hasMore: false };
  }

  const pageSize = Math.max(
    1,
    Math.min(MAX_LIBRARY_PAGE_SIZE, Math.floor(params.maxRows ?? DEFAULT_LIBRARY_PAGE_SIZE)),
  );
  const startRow = Math.max(0, Math.floor(params.startRow ?? 0));

  const spaceFilterParts = [`SpaceID = '${validSpaceId}'`];
  if (params.folder === 'Library' || params.folder === 'Post Media') {
    spaceFilterParts.push(`Folder = '${EscapeSqlLiteral(params.folder)}'`);
  }
  if (!spaceAccess.canSeeTeamBand) {
    spaceFilterParts.push(`Band = 'Shared'`);
  }

  const spaceItemsRes = await rv.RunView<CollaborationSpaceItemRow>(
    {
      EntityName: COLLABORATION_SPACE_ITEMS_ENTITY,
      ExtraFilter: spaceFilterParts.join(' AND '),
      Fields: ['ID', 'SpaceID', 'EntityID', 'RecordID', 'Band', 'Folder', 'ArtifactVersionID', '__mj_CreatedAt'],
      OrderBy: '__mj_CreatedAt DESC',
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    },
    params.contextUser,
  );
  if (!spaceItemsRes?.Success) {
    throw new Error(`Unable to query SpaceItems for Space ${validSpaceId}: ${spaceItemsRes?.ErrorMessage ?? 'query failed'}.`);
  }

  const spaceItemsMap = new Map<string, CollaborationSpaceItemRow>();
  const spaceItemIds: string[] = [];
  for (const si of spaceItemsRes.Results ?? []) {
    if (!spaceAccess.canSeeTeamBand && si.Band === 'Team') {
      continue;
    }
    spaceItemsMap.set(si.ID.toLowerCase(), si);
    spaceItemIds.push(si.ID);
  }

  if (spaceItemIds.length === 0) {
    return { items: [], totalCount: 0, hasMore: false };
  }

  const attRes = await rv.RunView<ForumPostAttachmentRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPostAttachments,
      ExtraFilter: `SpaceItemID IN (${buildSqlInUuidList(spaceItemIds, 'spaceItemIds')})`,
      Fields: ['ID', 'PostID', 'SpaceItemID', 'Caption', 'Sequence', '__mj_CreatedAt'],
      OrderBy: '__mj_CreatedAt DESC, Sequence ASC',
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    },
    params.contextUser,
  );
  if (!attRes?.Success) {
    throw new Error(`Unable to query ForumPostAttachments for Space ${validSpaceId}: ${attRes?.ErrorMessage ?? 'query failed'}.`);
  }

  const attachmentRows = attRes.Results ?? [];
  if (attachmentRows.length === 0) {
    return { items: [], totalCount: 0, hasMore: false };
  }

  const postIds = Array.from(new Set(attachmentRows.map((a) => a.PostID)));
  const postsRes = await rv.RunView<ForumPostRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `ID IN (${buildSqlInUuidList(postIds, 'postIds')})`,
      Fields: [
        'ID',
        'ForumID',
        'ParentPostID',
        'AuthorUserID',
        'AuthorUser',
        'Title',
        'VisibilityBand',
        'Status',
        'IsLocked',
        '__mj_CreatedAt',
      ],
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    },
    params.contextUser,
  );
  if (!postsRes?.Success) {
    throw new Error(`Unable to verify source posts for Space ${validSpaceId}: ${postsRes?.ErrorMessage ?? 'query failed'}.`);
  }

  const authorizedPostMap = new Map<string, ForumPostRow>();
  for (const p of postsRes.Results ?? []) {
    const forum = authorizedForums.get(p.ForumID.toLowerCase());
    if (!forum) continue;
    if (!PUBLICLY_READABLE_POST_STATUSES.has(p.Status)) continue;
    if (p.VisibilityBand === 'Team' && !spaceAccess.canSeeTeamBand) continue;
    authorizedPostMap.set(p.ID.toLowerCase(), p);
  }

  const authorizedAttachments = attachmentRows.filter((a) => authorizedPostMap.has(a.PostID.toLowerCase()));
  if (authorizedAttachments.length === 0) {
    return { items: [], totalCount: 0, hasMore: false };
  }

  const hydrated = await hydrateAttachmentItems({
    attachments: authorizedAttachments,
    spaceItemsMap,
    postMap: authorizedPostMap,
    forumMap: authorizedForums,
    contextUser: params.contextUser,
  });

  const normalizedSearch = params.searchText?.trim().toLowerCase() ?? '';
  const filtered = hydrated.filter((item) => {
    if (params.folder === 'Library' && !item.featureInLibrary) return false;
    if (params.folder === 'Post Media' && item.featureInLibrary) return false;
    if (params.kind && item.kind !== params.kind) return false;
    if (normalizedSearch) {
      const haystacks = [
        item.caption ?? '',
        item.postTitle ?? '',
        item.forumName ?? '',
        item.authorName ?? '',
        item.kind === 'artifact' ? item.artifactName : item.fileName,
        item.kind === 'artifact' ? item.artifactTypeName : item.mimeType,
      ];
      if (!haystacks.some((h) => h.toLowerCase().includes(normalizedSearch))) return false;
    }
    return true;
  });

  const totalCount = filtered.length;
  const paged = filtered.slice(startRow, startRow + pageSize);
  return {
    items: paged,
    totalCount,
    hasMore: startRow + paged.length < totalCount,
  };
}
