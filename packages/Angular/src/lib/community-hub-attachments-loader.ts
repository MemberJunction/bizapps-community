import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
  AssertValidUUID,
  ClassifyAttachmentKind,
  IsFeaturedLibraryFolder,
  NormalizeAttachmentMimeType,
  ResolveAuthoritativeFileUrl,
  SanitizeCommunityAttachmentUrl,
  type CommunityArtifactAttachmentItem,
  type CommunityAttachmentItem,
  type CommunityFileAttachmentItem,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import type {
  CommunityCommonsReply,
  LiveForumTopicTagRow,
} from './community-hub-commons.types.ts';
import {
  LoadAllPaginatedBatches,
  LoadAllPaginatedRows,
  type PaginatedBatchQuerySpec,
  type PaginatedLoadResult,
} from './community-hub-ideation.ts';
import {
  mapForumReplyRow,
  type ForumPostReactionRow,
  type ForumPostTagRow,
  type ForumReplyRow,
} from './community-hub-models.ts';

function buildUuidInClause(ids: ReadonlyArray<string>, label: string): string {
  return ids.map((id) => `'${AssertValidUUID(id, label)}'`).join(',');
}

interface LiveAttachmentRow {
  ID: string;
  PostID: string;
  SpaceItemID: string;
  Caption: string | null;
  Sequence: number;
}

interface LiveSpaceItemRow {
  ID: string;
  SpaceID: string;
  EntityID: string;
  RecordID: string;
  Band?: 'Shared' | 'Team' | null;
  Folder: string | null;
  ArtifactVersionID: string | null;
}

interface LiveArtifactVersionRow {
  ID: string;
  ArtifactID: string;
  VersionNumber: number | null;
  Name: string | null;
  ContentMode: string | null;
  Content: string | null;
  FileID: string | null;
  FileName: string | null;
  MimeType: string | null;
  ContentSizeBytes: number | null;
}

interface LiveArtifactRow {
  ID: string;
  Name: string;
  Type: string | null;
}

interface LiveFileRow {
  ID: string;
  Name: string;
  ContentType: string | null;
  ProviderKey?: string | null;
  Status?: string | null;
  Size?: number | null;
  ContentSizeBytes?: number | null;
  DownloadURL?: string | null;
  Url?: string | null;
  Content?: string | null;
}

/**
 * Hydrates attachments (`ForumPostAttachments` → `Space Items` → `Artifact Versions` →
 * `Artifacts` / `Files`) for a set of posts without truncating `MJ: Files` fields.
 */
export async function loadAttachmentsForPosts(params: {
  rv: RunView;
  user: UserInfo;
  postIds: ReadonlyArray<string>;
  authoredPostIds: ReadonlySet<string>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  preserveExisting?: boolean;
  isStale?: () => boolean;
}): Promise<void> {
  if (!params.preserveExisting) {
    params.attachmentsByPostId.clear();
  } else {
    for (const pid of params.postIds) {
      params.attachmentsByPostId.delete(pid.toLowerCase());
    }
  }
  if (params.postIds.length === 0) return;

  try {
    const md = new Metadata();
    let artifactsEntityId: string | null =
      typeof md.EntityByName === 'function' ? md.EntityByName('MJ: Artifacts')?.ID ?? null : null;
    if (!artifactsEntityId) {
      const entRes = await params.rv.RunView<{ ID: string }>(
        {
          EntityName: 'MJ: Entities',
          ExtraFilter: `Name = 'MJ: Artifacts'`,
          Fields: ['ID'],
          ResultType: 'simple',
          MaxRows: 1,
        },
        params.user,
      );
      artifactsEntityId = entRes?.Success ? entRes.Results?.[0]?.ID ?? null : null;
    }

    const postIn = buildUuidInClause(params.postIds, 'attachmentPostId');
    const attRes = await LoadAllPaginatedRows<LiveAttachmentRow>({
      runView: params.rv,
      entityName: COMMUNITY_ENTITY_NAMES.ForumPostAttachments,
      extraFilter: `PostID IN (${postIn})`,
      fields: ['ID', 'PostID', 'SpaceItemID', 'Caption', 'Sequence'],
      user: params.user,
    });
    if (!attRes.success || attRes.rows.length === 0) return;

    const spaceItemIds = Array.from(new Set(attRes.rows.map((a) => a.SpaceItemID)));
    const siRes = await LoadAllPaginatedRows<LiveSpaceItemRow>({
      runView: params.rv,
      entityName: 'MJ_BizApps_Collaboration: Space Items',
      extraFilter: `ID IN (${buildUuidInClause(spaceItemIds, 'spaceItemId')})`,
      fields: ['ID', 'SpaceID', 'EntityID', 'RecordID', 'Band', 'Folder', 'ArtifactVersionID'],
      user: params.user,
    });
    if (!siRes.success || siRes.rows.length === 0) return;

    const siById = new Map(siRes.rows.map((s) => [s.ID.toLowerCase(), s]));
    const versionIds = Array.from(
      new Set(siRes.rows.map((s) => s.ArtifactVersionID).filter((v): v is string => Boolean(v))),
    );

    const versionById = new Map<string, LiveArtifactVersionRow>();
    if (versionIds.length > 0) {
      const verRes = await LoadAllPaginatedRows<LiveArtifactVersionRow>({
        runView: params.rv,
        entityName: 'MJ: Artifact Versions',
        extraFilter: `ID IN (${buildUuidInClause(versionIds, 'artifactVersionId')})`,
        fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
        user: params.user,
      });
      if (verRes.success) {
        for (const v of verRes.rows) {
          versionById.set(v.ID.toLowerCase(), v);
        }
      }
    }

    const artifactIds = new Set<string>();
    const fileIds = new Set<string>();
    for (const si of siRes.rows) {
      const recordUuid = si.RecordID.startsWith('ID|') ? si.RecordID.slice(3) : si.RecordID;
      const ver = si.ArtifactVersionID ? versionById.get(si.ArtifactVersionID.toLowerCase()) : undefined;
      const isDirectArtifact = Boolean(artifactsEntityId && UUIDsEqual(si.EntityID, artifactsEntityId));
      if (ver?.ArtifactID && ver.ContentMode !== 'File') artifactIds.add(ver.ArtifactID);
      if (ver?.FileID) fileIds.add(ver.FileID);
      try {
        AssertValidUUID(recordUuid, 'recordUuid');
        if (isDirectArtifact || (ver && ver.ContentMode !== 'File')) {
          artifactIds.add(recordUuid);
        } else {
          fileIds.add(recordUuid);
        }
      } catch {
        // Ignore non-UUID record references.
      }
    }

    type AttachmentTargetBatchRow = LiveArtifactRow | LiveFileRow | LiveArtifactVersionRow;
    const targetQueries: PaginatedBatchQuerySpec[] = [];
    const artIdx = artifactIds.size > 0 ? targetQueries.length : -1;
    if (artifactIds.size > 0) {
      targetQueries.push({
        entityName: 'MJ: Artifacts',
        extraFilter: `ID IN (${buildUuidInClause(Array.from(artifactIds), 'artifactId')})`,
        fields: ['ID', 'Name', 'Type'],
      });
    }
    const fileIdx = fileIds.size > 0 ? targetQueries.length : -1;
    const compVerIdx = fileIds.size > 0 ? targetQueries.length + 1 : -1;
    if (fileIds.size > 0) {
      targetQueries.push(
        {
          entityName: 'MJ: Files',
          extraFilter: `ID IN (${buildUuidInClause(Array.from(fileIds), 'fileId')})`,
        },
        {
          entityName: 'MJ: Artifact Versions',
          extraFilter: `FileID IN (${buildUuidInClause(Array.from(fileIds), 'companionFileId')})`,
          fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
        },
      );
    }

    const targetResults =
      targetQueries.length > 0
        ? await LoadAllPaginatedBatches<AttachmentTargetBatchRow>({
            runView: params.rv,
            queries: targetQueries,
            user: params.user,
          })
        : [];

    if (params.isStale?.()) return;

    const artifactById = new Map<string, LiveArtifactRow>();
    if (artIdx >= 0) {
      const artRes = targetResults[artIdx] as PaginatedLoadResult<LiveArtifactRow>;
      if (artRes.success) {
        for (const a of artRes.rows) artifactById.set(a.ID.toLowerCase(), a);
      }
    }

    const fileById = new Map<string, LiveFileRow>();
    if (fileIdx >= 0) {
      const fileRes = targetResults[fileIdx] as PaginatedLoadResult<LiveFileRow>;
      if (fileRes.success) {
        for (const f of fileRes.rows) fileById.set(f.ID.toLowerCase(), f);
      }
    }

    const companionVersionByFileId = new Map<string, LiveArtifactVersionRow>();
    if (compVerIdx >= 0) {
      const compVerRes = targetResults[compVerIdx] as PaginatedLoadResult<LiveArtifactVersionRow>;
      if (compVerRes.success) {
        for (const v of compVerRes.rows) {
          if (!v.FileID) continue;
          const key = v.FileID.toLowerCase();
          const existing = companionVersionByFileId.get(key);
          if (!existing || (v.VersionNumber ?? 0) > (existing.VersionNumber ?? 0)) {
            companionVersionByFileId.set(key, v);
          }
        }
      }
    }

    for (const att of attRes.rows) {
      const si = siById.get(att.SpaceItemID.toLowerCase());
      if (!si) continue;
      const ver = si.ArtifactVersionID ? versionById.get(si.ArtifactVersionID.toLowerCase()) ?? null : null;
      const recordUuid = si.RecordID.startsWith('ID|') ? si.RecordID.slice(3) : si.RecordID;
      const isDirectArtifact = Boolean(artifactsEntityId && UUIDsEqual(si.EntityID, artifactsEntityId));
      const isFileBackedVersion = Boolean(ver && ver.ContentMode === 'File');
      const artifact =
        (ver?.ArtifactID && !isFileBackedVersion ? artifactById.get(ver.ArtifactID.toLowerCase()) : undefined) ??
        (!isFileBackedVersion && isDirectArtifact ? artifactById.get(recordUuid.toLowerCase()) : undefined) ??
        null;
      const featureInLibrary = IsFeaturedLibraryFolder(si.Folder);
      const authoredByCurrentUser = params.authoredPostIds.has(att.PostID.toLowerCase());
      const attAuthorUserId = authoredByCurrentUser ? params.user.ID : null;
      const attAuthorName = authoredByCurrentUser ? params.user.Name || 'Community Member' : 'Community Member';
      const band = si.Band === 'Team' ? 'Team' : 'Shared';

      let mapped: CommunityAttachmentItem;
      if (artifact && !isFileBackedVersion) {
        const item: CommunityArtifactAttachmentItem = {
          id: att.ID,
          kind: 'artifact',
          spaceId: si.SpaceID,
          postId: att.PostID,
          spaceItemId: si.ID,
          forumPostAttachmentId: att.ID,
          artifactId: artifact.ID,
          artifactVersionId: ver?.ID ?? si.ArtifactVersionID,
          artifactTypeName: artifact.Type?.trim() || 'Artifact',
          artifactName: artifact.Name || ver?.Name || att.Caption || 'Untitled Artifact',
          previewContent: ver?.Content ?? null,
          contentType: ver?.MimeType ?? null,
          versionNumber: ver?.VersionNumber ?? null,
          showInlinePreview: true,
          caption: att.Caption,
          sequence: att.Sequence,
          featureInLibrary,
          folder: si.Folder,
          band,
          authorUserId: attAuthorUserId,
          authorName: attAuthorName,
        };
        mapped = item;
      } else {
        const fileId = ver?.FileID ?? (isDirectArtifact ? null : recordUuid);
        const companionVer = fileId ? companionVersionByFileId.get(fileId.toLowerCase()) ?? null : null;
        const resolvedArtifactId = ver?.ArtifactID ?? companionVer?.ArtifactID ?? (isDirectArtifact ? recordUuid : null);
        const fileRow = fileId ? fileById.get(fileId.toLowerCase()) ?? null : null;
        const fileName = ver?.FileName || fileRow?.Name || companionVer?.FileName || att.Caption || 'attachment';
        const mimeType = NormalizeAttachmentMimeType(
          ver?.MimeType || fileRow?.ContentType || companionVer?.MimeType || 'application/octet-stream',
        );
        const kind = ClassifyAttachmentKind(mimeType, false);
        const normalizedKind = kind === 'artifact' ? 'file' : kind;
        const candidateUrl =
          ver?.Content ??
          (fileRow ? ResolveAuthoritativeFileUrl(fileRow, normalizedKind) : null) ??
          companionVer?.Content ??
          null;
        const safeUrl = SanitizeCommunityAttachmentUrl(candidateUrl, normalizedKind) ?? '';
        const resolvedSizeBytes =
          ver?.ContentSizeBytes ??
          fileRow?.ContentSizeBytes ??
          fileRow?.Size ??
          companionVer?.ContentSizeBytes ??
          0;
        const fileItem: CommunityFileAttachmentItem = {
          id: att.ID,
          kind: normalizedKind,
          spaceId: si.SpaceID,
          postId: att.PostID,
          spaceItemId: si.ID,
          forumPostAttachmentId: att.ID,
          fileId,
          fileName,
          mimeType,
          sizeBytes: resolvedSizeBytes,
          url: safeUrl,
          artifactId: resolvedArtifactId,
          artifactVersionId: ver?.ID ?? si.ArtifactVersionID ?? companionVer?.ID ?? null,
          caption: att.Caption,
          sequence: att.Sequence,
          featureInLibrary,
          folder: si.Folder,
          band,
          authorUserId: attAuthorUserId,
          authorName: attAuthorName,
        };
        mapped = fileItem;
      }

      const key = att.PostID.toLowerCase();
      const existing = params.attachmentsByPostId.get(key) ?? [];
      existing.push(mapped);
      existing.sort((a, b) => a.sequence - b.sequence);
      params.attachmentsByPostId.set(key, existing);
    }
  } catch {
    // Leave attachmentsByPostId empty if host environment omits attachment metadata tables.
  }
}

/**
 * Loads replies, current-user upvote reactions, topic tags, and attachments for root posts in a single batch.
 */
export async function loadPostSupplementaryMetadata(params: {
  rv: RunView;
  user: UserInfo;
  rootPostIds: ReadonlyArray<string>;
  loadedTopicTags: ReadonlyArray<LiveForumTopicTagRow>;
  authoredPostIds: Set<string>;
  repliesByRootPostId: Map<string, CommunityCommonsReply[]>;
  upvotedPostIds: Set<string>;
  tagNamesByPostId: Map<string, string[]>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  isStale?: () => boolean;
}): Promise<void> {
  const validIds = params.rootPostIds.filter((id) => {
    try {
      AssertValidUUID(id, 'postId');
      return true;
    } catch {
      return false;
    }
  });
  if (validIds.length === 0) return;

  const validUserId = AssertValidUUID(params.user.ID, 'user.ID');
  const idInClause = buildUuidInClause(validIds, 'rootPostId');
  const tagNameById = new Map(params.loadedTopicTags.map((t) => [t.ID.toLowerCase(), t.Name]));

  type SupplementaryRow = ForumReplyRow | ForumPostReactionRow | ForumPostTagRow;
  const suppResults = await LoadAllPaginatedBatches<SupplementaryRow>({
    runView: params.rv,
    queries: [
      {
        entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
        extraFilter: `RootPostID IN (${idInClause}) AND Status IN ('Published', 'Answered', 'Resolved')`,
        fields: ['ID', 'RootPostID', 'ParentPostID', 'AuthorUserID', 'BodyMarkdown', 'Status', 'ReactionScore'],
      },
      {
        entityName: COMMUNITY_ENTITY_NAMES.ForumPostReactions,
        extraFilter: `UserID = '${validUserId}' AND ReactionKind = 'Upvote' AND PostID IN (${idInClause})`,
        fields: ['ID', 'PostID'],
      },
      {
        entityName: COMMUNITY_ENTITY_NAMES.ForumPostTags,
        extraFilter: `PostID IN (${idInClause})`,
        fields: ['ID', 'PostID', 'TopicTagID'],
      },
    ],
    user: params.user,
  });
  if (params.isStale?.()) return;

  const repliesRes = suppResults[0] as PaginatedLoadResult<ForumReplyRow>;
  const myReactionsRes = suppResults[1] as PaginatedLoadResult<ForumPostReactionRow>;
  const postTagsRes = suppResults[2] as PaginatedLoadResult<ForumPostTagRow>;

  params.repliesByRootPostId.clear();
  if (repliesRes.success) {
    for (const r of repliesRes.rows) {
      if (r.AuthorUserID && UUIDsEqual(r.AuthorUserID, params.user.ID)) {
        params.authoredPostIds.add(r.ID.toLowerCase());
      }
      const rootKey = r.RootPostID?.toLowerCase();
      if (!rootKey) continue;
      const replyItem = mapForumReplyRow(r, params.user.ID, params.user.Name, params.attachmentsByPostId);
      const list = params.repliesByRootPostId.get(rootKey) ?? [];
      list.push(replyItem);
      params.repliesByRootPostId.set(rootKey, list);
    }
  }

  params.upvotedPostIds.clear();
  if (myReactionsRes.success) {
    for (const rx of myReactionsRes.rows) {
      params.upvotedPostIds.add(rx.PostID.toLowerCase());
    }
  }

  params.tagNamesByPostId.clear();
  if (postTagsRes.success) {
    for (const pt of postTagsRes.rows) {
      const tagName = tagNameById.get(pt.TopicTagID.toLowerCase());
      if (!tagName) continue;
      const postKey = pt.PostID.toLowerCase();
      const existing = params.tagNamesByPostId.get(postKey) ?? [];
      if (!existing.includes(tagName)) {
        existing.push(tagName);
        params.tagNamesByPostId.set(postKey, existing);
      }
    }
  }

  const replyIds: string[] = [];
  for (const replyList of params.repliesByRootPostId.values()) {
    for (const reply of replyList) {
      try {
        replyIds.push(AssertValidUUID(reply.id, 'replyId'));
      } catch {
        // Skip non-UUID synthetic IDs.
      }
    }
  }

  await loadAttachmentsForPosts({
    rv: params.rv,
    user: params.user,
    postIds: Array.from(new Set([...validIds, ...replyIds])),
    authoredPostIds: params.authoredPostIds,
    attachmentsByPostId: params.attachmentsByPostId,
    isStale: params.isStale,
  });
}

export async function loadRepliesForRootPost(params: {
  rv: RunView;
  user: UserInfo;
  rootPostId: string;
  authoredPostIds: ReadonlySet<string>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
}): Promise<CommunityCommonsReply[]> {
  const validRootId = AssertValidUUID(params.rootPostId, 'rootPostId');
  const res = await LoadAllPaginatedRows<ForumReplyRow>({
    runView: params.rv,
    entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
    extraFilter: `RootPostID = '${validRootId}' AND Status IN ('Published', 'Answered', 'Resolved')`,
    fields: ['ID', 'RootPostID', 'ParentPostID', 'AuthorUserID', 'BodyMarkdown', 'Status', 'ReactionScore'],
    user: params.user,
  });
  if (!res.success) {
    throw new Error(res.errorMessage || 'Failed to reload replies from server.');
  }
  const replyIds = res.rows
    .map((r) => r.ID)
    .filter((id) => {
      try {
        AssertValidUUID(id, 'replyId');
        return true;
      } catch {
        return false;
      }
    });
  if (replyIds.length > 0) {
    await loadAttachmentsForPosts({
      rv: params.rv,
      user: params.user,
      postIds: replyIds,
      authoredPostIds: params.authoredPostIds,
      attachmentsByPostId: params.attachmentsByPostId,
      preserveExisting: true,
    });
  }
  return res.rows.map((r) => mapForumReplyRow(r, params.user.ID, params.user.Name, params.attachmentsByPostId));
}
