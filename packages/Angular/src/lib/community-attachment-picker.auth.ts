import type { RunView, RunViewParams, RunViewResult, UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { CommunityEngineBase } from '@mj-biz-apps/community-engine-base';
import {
  AssertValidUUID,
  COMMUNITY_ATTACHMENT_MAX_AGGREGATE_BYTES_PER_POST,
  COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
  COMMUNITY_ATTACHMENT_MAX_FILE_BYTES,
  CommunityRules,
  IsAllowedAttachmentMimeType,
  NormalizeAttachmentMimeType,
  SanitizePersistedAttachmentUrl,
  ValidateAttachmentBatchLimits,
  type CommunityVisibilityBand,
  type ForumVisibilityBand,
} from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumEntity,
  type mjBizAppsCommunityForumMemberEntity,
  type mjBizAppsCommunityForumRoleTypeEntity,
} from '@mj-biz-apps/community-entities';
import type {
  ClientAttachmentRunViewLike,
  ClientPostAttachmentAuthorizationResult,
  DraftCommunityAttachment,
} from './community-attachment-picker.types.ts';

interface ClientAuthPostRow {
  ID: string;
  ForumID: string;
  ParentPostID: string | null;
  AuthorUserID: string | null;
  VisibilityBand: CommunityVisibilityBand;
  IsLocked: boolean;
}

interface ClientAuthForumRow {
  ID: string;
  SpaceID: string;
  Name: string;
  VisibilityBand: ForumVisibilityBand;
  InheritsSpaceMembers: boolean;
  PostingPolicy: mjBizAppsCommunityForumEntity['PostingPolicy'];
  Status: mjBizAppsCommunityForumEntity['Status'];
}

interface ClientAuthSpaceRow {
  ID: string;
  OwnerID?: string | null;
}

interface ClientAuthSpaceMemberRow {
  ID: string;
  SpaceID: string;
  UserID: string;
  Band?: 'Shared' | 'Team' | null;
  Status: 'Active' | 'Invited' | 'Removed';
}

interface ClientAuthForumMemberRow {
  ID: string;
  ForumID: string;
  UserID: string;
  ForumRoleTypeID: string;
  Status: mjBizAppsCommunityForumMemberEntity['Status'];
}

type ClientAuthRoleCapabilitiesRow = Pick<
  mjBizAppsCommunityForumRoleTypeEntity,
  'ID' | 'CanConfigureForum' | 'CanModerateQueue' | 'CanCreateRootPost' | 'CanReply'
>;

interface ClientArtifactTypeRow {
  ID: string;
  Name: string;
  ContentType: string | null;
  IsEnabled?: boolean | null;
}

async function runBatchViews<TRow>(
  rv: ClientAttachmentRunViewLike,
  params: RunViewParams[],
  user: UserInfo,
): Promise<RunViewResult<TRow>[]> {
  if (params.length === 0) return [];
  if (typeof rv.RunViews === 'function') {
    return await rv.RunViews<TRow>(params, user);
  }
  const results: RunViewResult<TRow>[] = [];
  for (const p of params) {
    results.push(await rv.RunView<TRow>(p, user));
  }
  return results;
}

/**
 * Authorizes a client attachment write against the authoritative `ForumPost`, `Forum`,
 * `Space`, `SpaceMember`, `ForumMember`, existing post attachment limits, and target
 * `MJ: Artifacts` / `MJ: Artifact Versions` / `MJ: Files` access under `user`.
 * Derives the authoritative `spaceId` and `band` (`Shared` vs `Team`) so `Team` posts
 * are never silently indexed into the `Shared` band.
 */
export async function AuthorizeClientPostAttachmentWrite(params: {
  rv: ClientAttachmentRunViewLike;
  postId: string;
  spaceId?: string | null;
  user: UserInfo;
  incomingDrafts: ReadonlyArray<DraftCommunityAttachment>;
}): Promise<ClientPostAttachmentAuthorizationResult> {
  const deny = (errorMessage: string): ClientPostAttachmentAuthorizationResult => ({
    authorized: false,
    spaceId: params.spaceId ?? '',
    band: 'Shared',
    errorMessage,
  });

  let validPostId: string;
  let validUserId: string;
  try {
    validPostId = AssertValidUUID(params.postId, 'postId');
    validUserId = AssertValidUUID(params.user?.ID ?? '', 'user.ID');
  } catch (err) {
    return deny(err instanceof Error ? err.message : 'Valid post and user identifiers are required.');
  }

  const postRes = await params.rv.RunView<ClientAuthPostRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `ID = '${validPostId}'`,
      Fields: ['ID', 'ForumID', 'ParentPostID', 'AuthorUserID', 'VisibilityBand', 'IsLocked'],
      ResultType: 'simple',
      MaxRows: 1,
    },
    params.user,
  );
  if (!postRes?.Success || !postRes.Results?.[0]) {
    return deny(`ForumPost ${validPostId} was not found or access is denied.`);
  }
  const post = postRes.Results[0];

  let validForumId: string;
  try {
    validForumId = AssertValidUUID(post.ForumID, 'post.ForumID');
  } catch {
    return deny('Source post has an invalid ForumID.');
  }

  const forumRes = await params.rv.RunView<ClientAuthForumRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.Forums,
      ExtraFilter: `ID = '${validForumId}'`,
      Fields: ['ID', 'SpaceID', 'Name', 'VisibilityBand', 'InheritsSpaceMembers', 'PostingPolicy', 'Status'],
      ResultType: 'simple',
      MaxRows: 1,
    },
    params.user,
  );
  if (!forumRes?.Success || !forumRes.Results?.[0]) {
    return deny(`Forum ${validForumId} was not found or access is denied.`);
  }
  const forum = forumRes.Results[0];

  let authoritativeSpaceId: string;
  try {
    authoritativeSpaceId = AssertValidUUID(forum.SpaceID, 'forum.SpaceID');
  } catch {
    return deny(`Forum ${forum.ID} has an invalid SpaceID.`);
  }

  if (params.spaceId && params.spaceId.trim() && !UUIDsEqual(authoritativeSpaceId, params.spaceId.trim())) {
    return deny(`Requested Space ${params.spaceId} does not match source Forum Space ${authoritativeSpaceId}.`);
  }

  if (forum.Status !== 'Active') {
    return deny(`Forum "${forum.Name}" has status "${forum.Status}" and does not accept attachment writes.`);
  }

  type MembershipBatchRow = ClientAuthSpaceRow | ClientAuthSpaceMemberRow | ClientAuthForumMemberRow;
  const membershipResults = await runBatchViews<MembershipBatchRow>(
    params.rv,
    [
      {
        EntityName: 'MJ_BizApps_Collaboration: Spaces',
        ExtraFilter: `ID = '${authoritativeSpaceId}'`,
        Fields: ['ID', 'OwnerID'],
        ResultType: 'simple',
        MaxRows: 1,
      },
      {
        EntityName: 'MJ_BizApps_Collaboration: Space Members',
        ExtraFilter: `SpaceID = '${authoritativeSpaceId}' AND UserID = '${validUserId}' AND Status = 'Active'`,
        Fields: ['ID', 'SpaceID', 'UserID', 'Band', 'Status'],
        ResultType: 'simple',
        MaxRows: 1,
      },
      {
        EntityName: COMMUNITY_ENTITY_NAMES.ForumMembers,
        ExtraFilter: `ForumID = '${validForumId}' AND UserID = '${validUserId}'`,
        Fields: ['ID', 'ForumID', 'UserID', 'ForumRoleTypeID', 'Status'],
        ResultType: 'simple',
        MaxRows: 1,
      },
    ],
    params.user,
  );
  const spaceRes = membershipResults[0] as RunViewResult<ClientAuthSpaceRow> | undefined;
  const spaceMemberRes = membershipResults[1] as RunViewResult<ClientAuthSpaceMemberRow> | undefined;
  const forumMemberRes = membershipResults[2] as RunViewResult<ClientAuthForumMemberRow> | undefined;

  if (!spaceRes?.Success || !spaceRes.Results?.[0]) {
    return deny(`Collaboration Space ${authoritativeSpaceId} was not found or access is denied.`);
  }
  if (!spaceMemberRes?.Success || !forumMemberRes?.Success) {
    return deny('Unable to verify Space or Forum membership for attachment write.');
  }

  const space = spaceRes.Results[0];
  const spaceMember = spaceMemberRes.Results?.[0] ?? null;
  const isSpaceOwner = Boolean(space.OwnerID && UUIDsEqual(space.OwnerID, validUserId));
  if (!isSpaceOwner && !spaceMember) {
    return deny(`Caller is not authorized to access Collaboration Space ${authoritativeSpaceId}.`);
  }
  const canSeeTeamBand = isSpaceOwner || spaceMember?.Band === 'Team';

  const forumMember = forumMemberRes.Results?.[0] ?? null;
  let roleType: ClientAuthRoleCapabilitiesRow | null = null;
  if (forumMember) {
    const validRoleId = AssertValidUUID(forumMember.ForumRoleTypeID, 'ForumRoleTypeID');
    const cachedRole = CommunityEngineBase.Instance.GetForumRoleTypeById(validRoleId);
    if (cachedRole) {
      roleType = {
        ID: cachedRole.ID,
        CanConfigureForum: cachedRole.CanConfigureForum,
        CanModerateQueue: cachedRole.CanModerateQueue,
        CanCreateRootPost: cachedRole.CanCreateRootPost,
        CanReply: cachedRole.CanReply,
      };
    } else {
      const roleRes = await params.rv.RunView<ClientAuthRoleCapabilitiesRow>(
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumRoleTypes,
          ExtraFilter: `ID = '${validRoleId}'`,
          Fields: ['ID', 'CanConfigureForum', 'CanModerateQueue', 'CanCreateRootPost', 'CanReply'],
          ResultType: 'simple',
          MaxRows: 1,
        },
        params.user,
      );
      if (!roleRes?.Success || !roleRes.Results?.[0]) {
        return deny(`Unable to resolve ForumRoleType ${validRoleId} for Forum ${validForumId}.`);
      }
      roleType = roleRes.Results[0];
    }
  }

  const decision = CommunityRules.EvaluateForumAccess({
    spaceAccess: {
      canReadSpace: true,
      canSeeTeamBand,
      isSpaceOpenForWrites: true,
    },
    forum: {
      visibilityBand: forum.VisibilityBand,
      inheritsSpaceMembers: Boolean(forum.InheritsSpaceMembers),
      postingPolicy: forum.PostingPolicy,
      status: forum.Status,
    },
    forumMembership:
      forumMember && roleType
        ? {
            status: forumMember.Status,
            canConfigureForum: Boolean(roleType.CanConfigureForum),
            canModerateQueue: Boolean(roleType.CanModerateQueue),
            canCreateRootPost: Boolean(roleType.CanCreateRootPost),
            canReply: Boolean(roleType.CanReply),
          }
        : null,
  });

  if (!decision.canReadForum) {
    return deny(`Caller is not authorized to access Forum ${forum.ID}.`);
  }
  if (post.VisibilityBand === 'Team' && !decision.canSeeTeamPosts) {
    return deny(`Caller is not authorized to access Team-band post ${post.ID}.`);
  }

  const isModerator = decision.canModerateQueue;
  if (post.IsLocked && !isModerator) {
    return deny(`Post ${post.ID} is locked; attachments cannot be modified.`);
  }
  const isAuthor = post.AuthorUserID !== null && UUIDsEqual(post.AuthorUserID, validUserId);
  if (!isAuthor && !isModerator) {
    return deny('Only the post author or a forum moderator may modify attachments on this post.');
  }
  const isReply = post.ParentPostID !== null;
  if (isAuthor && !isModerator) {
    if (!isReply && !decision.canCreateRootPost) {
      return deny('Caller does not hold permission to attach media to root posts in this forum.');
    }
    if (isReply && !decision.canReply) {
      return deny('Caller does not hold permission to attach media to replies in this forum.');
    }
  }

  const resolvedBand = CommunityRules.ResolvePostVisibilityBand({
    forumVisibilityBand: forum.VisibilityBand,
    requestedBand: post.VisibilityBand,
    authorCanSeeTeamBand: canSeeTeamBand,
  });

  const existingAttRes = await params.rv.RunView<{ ID: string; SpaceItemID: string }>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPostAttachments,
      ExtraFilter: `PostID = '${validPostId}'`,
      Fields: ['ID', 'SpaceItemID'],
      ResultType: 'simple',
      MaxRows: COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST + 5,
    },
    params.user,
  );
  if (!existingAttRes?.Success) {
    return deny(`Unable to inspect existing attachments on Post ${validPostId}.`);
  }
  const existingAtts = existingAttRes.Results ?? [];
  const existingSizeEntries: Array<{ sizeBytes?: number | null }> = [];
  if (existingAtts.length > 0) {
    const siIds = Array.from(new Set(existingAtts.map((a) => `'${AssertValidUUID(a.SpaceItemID, 'SpaceItemID')}'`)));
    const siRes = await params.rv.RunView<{ ID: string; ArtifactVersionID: string | null }>(
      {
        EntityName: 'MJ_BizApps_Collaboration: Space Items',
        ExtraFilter: `ID IN (${siIds.join(',')})`,
        Fields: ['ID', 'ArtifactVersionID'],
        ResultType: 'simple',
        MaxRows: COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST + 5,
      },
      params.user,
    );
    const verIds = Array.from(
      new Set((siRes?.Success ? siRes.Results ?? [] : []).map((s) => s.ArtifactVersionID).filter((v): v is string => Boolean(v))),
    );
    const sizeByVer = new Map<string, number | null>();
    if (verIds.length > 0) {
      const verRes = await params.rv.RunView<{ ID: string; ContentSizeBytes: number | null }>(
        {
          EntityName: 'MJ: Artifact Versions',
          ExtraFilter: `ID IN (${verIds.map((id) => `'${AssertValidUUID(id, 'ArtifactVersionID')}'`).join(',')})`,
          Fields: ['ID', 'ContentSizeBytes'],
          ResultType: 'simple',
          MaxRows: COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST + 5,
        },
        params.user,
      );
      for (const v of verRes?.Success ? verRes.Results ?? [] : []) {
        sizeByVer.set(v.ID.toLowerCase(), v.ContentSizeBytes);
      }
    }
    const sizeBySi = new Map<string, number | null>();
    for (const si of siRes?.Success ? siRes.Results ?? [] : []) {
      sizeBySi.set(si.ID.toLowerCase(), si.ArtifactVersionID ? sizeByVer.get(si.ArtifactVersionID.toLowerCase()) ?? null : null);
    }
    for (const att of existingAtts) {
      existingSizeEntries.push({ sizeBytes: sizeBySi.get(att.SpaceItemID.toLowerCase()) ?? null });
    }
  }

  const incomingSizeEntries = params.incomingDrafts.map((d) => ({
    sizeBytes: d.kind === 'artifact' ? null : d.sizeBytes,
  }));
  const batchLimits = ValidateAttachmentBatchLimits([...existingSizeEntries, ...incomingSizeEntries], {
    maxFileBytes: COMMUNITY_ATTACHMENT_MAX_FILE_BYTES,
    maxCountPerPost: COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
    maxAggregateBytesPerPost: COMMUNITY_ATTACHMENT_MAX_AGGREGATE_BYTES_PER_POST,
  });
  if (!batchLimits.valid) {
    return deny(batchLimits.errors.join(' '));
  }

  interface TargetVersionVerifyRow {
    ID: string;
    ArtifactID: string;
    ContentMode: string | null;
    FileID: string | null;
    MimeType: string | null;
    ContentSizeBytes: number | null;
    Content: string | null;
  }
  type TargetVerifyBatchRow = { ID: string } | TargetVersionVerifyRow;
  interface TargetVerifySlot {
    kind: 'artifact' | 'artifactVersion' | 'file' | 'fileArtifactVersion';
    queryIndex: number;
    draftKind: DraftCommunityAttachment['kind'];
    targetId: string;
    artifactId?: string;
    fileId?: string | null;
  }

  const verifyQueries: RunViewParams[] = [];
  const verifySlots: TargetVerifySlot[] = [];

  for (const draft of params.incomingDrafts) {
    if (draft.kind === 'artifact') {
      const validArtifactId = AssertValidUUID(draft.artifactId, 'artifactId');
      verifySlots.push({
        kind: 'artifact',
        queryIndex: verifyQueries.length,
        draftKind: draft.kind,
        targetId: validArtifactId,
      });
      verifyQueries.push({
        EntityName: 'MJ: Artifacts',
        ExtraFilter: `ID = '${validArtifactId}'`,
        Fields: ['ID'],
        ResultType: 'simple',
        MaxRows: 1,
      });

      const targetVersionId = draft.pinnedVersionId ?? draft.latestVersionId ?? null;
      if (targetVersionId) {
        const validVerId = AssertValidUUID(targetVersionId, 'artifactVersionId');
        verifySlots.push({
          kind: 'artifactVersion',
          queryIndex: verifyQueries.length,
          draftKind: draft.kind,
          targetId: validVerId,
          artifactId: validArtifactId,
        });
        verifyQueries.push({
          EntityName: 'MJ: Artifact Versions',
          ExtraFilter: `ID = '${validVerId}' AND ArtifactID = '${validArtifactId}'`,
          Fields: ['ID'],
          ResultType: 'simple',
          MaxRows: 1,
        });
      }
    } else {
      if (draft.fileId) {
        const validFileId = AssertValidUUID(draft.fileId, 'fileId');
        verifySlots.push({
          kind: 'file',
          queryIndex: verifyQueries.length,
          draftKind: draft.kind,
          targetId: validFileId,
        });
        verifyQueries.push({
          EntityName: 'MJ: Files',
          ExtraFilter: `ID = '${validFileId}'`,
          Fields: ['ID'],
          ResultType: 'simple',
          MaxRows: 1,
        });
      }
      if (draft.artifactVersionId) {
        const validVerId = AssertValidUUID(draft.artifactVersionId, 'artifactVersionId');
        verifySlots.push({
          kind: 'fileArtifactVersion',
          queryIndex: verifyQueries.length,
          draftKind: draft.kind,
          targetId: validVerId,
          fileId: draft.fileId ?? null,
        });
        verifyQueries.push({
          EntityName: 'MJ: Artifact Versions',
          ExtraFilter: `ID = '${validVerId}'`,
          Fields: ['ID', 'ArtifactID', 'ContentMode', 'FileID', 'MimeType', 'ContentSizeBytes', 'Content'],
          ResultType: 'simple',
          MaxRows: 1,
        });
      }
    }
  }

  if (verifyQueries.length > 0) {
    const verifyResults = await runBatchViews<TargetVerifyBatchRow>(params.rv, verifyQueries, params.user);
    for (const slot of verifySlots) {
      const res = verifyResults[slot.queryIndex];
      if (slot.kind === 'artifact') {
        if (!res?.Success || !res.Results?.[0]) {
          return deny(`Artifact ${slot.targetId} was not found or caller lacks read access.`);
        }
      } else if (slot.kind === 'artifactVersion') {
        if (!res?.Success || !res.Results?.[0]) {
          return deny(`Artifact Version ${slot.targetId} for Artifact ${slot.artifactId} was not found or access is denied.`);
        }
      } else if (slot.kind === 'file') {
        if (!res?.Success || !res.Results?.[0]) {
          return deny(`File ${slot.targetId} was not found or caller lacks read access.`);
        }
      } else if (slot.kind === 'fileArtifactVersion') {
        const verRes = res as RunViewResult<TargetVersionVerifyRow> | undefined;
        if (!verRes?.Success || !verRes.Results?.[0]) {
          return deny(`Artifact Version ${slot.targetId} was not found or access is denied.`);
        }
        const ver = verRes.Results[0];
        if (ver.ContentMode !== 'File') {
          return deny(`Artifact Version ${slot.targetId} has ContentMode "${ver.ContentMode ?? 'null'}", expected "File".`);
        }
        if (slot.fileId && (!ver.FileID || !UUIDsEqual(ver.FileID, slot.fileId))) {
          return deny(`Artifact Version ${slot.targetId} does not belong to File ${slot.fileId}.`);
        }
        if (ver.MimeType && !IsAllowedAttachmentMimeType(NormalizeAttachmentMimeType(ver.MimeType))) {
          return deny(`Artifact Version ${slot.targetId} MIME type "${ver.MimeType}" is not permitted.`);
        }
        if (slot.draftKind !== 'artifact' && ver.Content && !SanitizePersistedAttachmentUrl(ver.Content, slot.draftKind)) {
          return deny(`Artifact Version ${slot.targetId} content URL uses an unsafe, temporary, or unsupported scheme.`);
        }
      }
    }
  }

  return {
    authorized: true,
    spaceId: authoritativeSpaceId,
    band: resolvedBand,
    errorMessage: null,
  };
}

/**
 * Resolves an enabled `MJ: Artifact Types` ID suitable for storing an uploaded Community file/media attachment.
 */
export async function ResolveClientArtifactTypeId(
  rv: Pick<RunView, 'RunView'>,
  kind: 'image' | 'video' | 'audio' | 'file',
  mimeType: string,
  user: UserInfo,
): Promise<string | null> {
  const res = await rv.RunView<ClientArtifactTypeRow>(
    {
      EntityName: 'MJ: Artifact Types',
      ExtraFilter: 'IsEnabled = 1',
      Fields: ['ID', 'Name', 'ContentType', 'IsEnabled'],
      ResultType: 'simple',
      MaxRows: 100,
    },
    user,
  );
  const rows = res?.Success ? res.Results ?? [] : [];
  if (rows.length === 0) {
    return null;
  }

  const normalizedMime = NormalizeAttachmentMimeType(mimeType);
  const exactMime = rows.find(
    (r) => r.ContentType && NormalizeAttachmentMimeType(r.ContentType) === normalizedMime,
  );
  if (exactMime) return exactMime.ID;

  const preferredNamesByKind: Record<'image' | 'video' | 'audio' | 'file', string[]> = {
    image: ['image'],
    video: ['video', 'video production'],
    audio: ['audio'],
    file: ['generic binary', 'file', 'document'],
  };
  for (const targetName of preferredNamesByKind[kind]) {
    const match = rows.find((r) => r.Name.trim().toLowerCase() === targetName);
    if (match) return match.ID;
  }

  const wildcardMime = rows.find(
    (r) => r.ContentType && r.ContentType.trim().toLowerCase() === `${kind}/*`,
  );
  if (wildcardMime) return wildcardMime.ID;

  const genericBinary = rows.find((r) => r.Name.trim().toLowerCase() === 'generic binary');
  return genericBinary?.ID ?? rows[0].ID;
}
