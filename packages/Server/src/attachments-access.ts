import { RunView, type RunViewResult, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { AssertValidUUID, CommunityRules } from '@mj-biz-apps/community-core';
import { CommunityEngineBase } from '@mj-biz-apps/community-engine-base';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  COLLABORATION_SPACE_MEMBERS_ENTITY,
  COLLABORATION_SPACES_ENTITY,
  PUBLICLY_READABLE_POST_STATUSES,
  requireValidContextUser,
  type AuthorizedForumContext,
  type AuthorizedPostContext,
  type CollaborationSpaceMemberRow,
  type CollaborationSpaceRow,
  type ForumMemberRow,
  type ForumPostRow,
  type ForumRoleCapabilitiesRow,
  type ForumRow,
  type SpaceAccessResolution,
} from './attachments-types.ts';

/**
 * Resolves a user's read/write/band access to a Collaboration Space using `contextUser`-scoped
 * `RunView` queries. Fails closed if the space is missing, queries fail, or the caller holds
 * neither ownership nor an active `SpaceMember` seat.
 */
export async function resolveSpaceAccess(spaceId: string, contextUser: UserInfo): Promise<SpaceAccessResolution> {
  const validUserId = requireValidContextUser(contextUser, 'Space access check');
  const validSpaceId = AssertValidUUID(spaceId, 'spaceId');
  const rv = new RunView();

  type SpaceAccessRow = CollaborationSpaceRow | CollaborationSpaceMemberRow;
  const accessBatch = await rv.RunViews<SpaceAccessRow>(
    [
      {
        EntityName: COLLABORATION_SPACES_ENTITY,
        ExtraFilter: `ID = '${validSpaceId}'`,
        Fields: ['ID', 'OwnerID', 'Name'],
        ResultType: 'simple',
        MaxRows: 1,
      },
      {
        EntityName: COLLABORATION_SPACE_MEMBERS_ENTITY,
        ExtraFilter: `SpaceID = '${validSpaceId}' AND UserID = '${validUserId}' AND Status = 'Active'`,
        Fields: ['ID', 'SpaceID', 'UserID', 'Band', 'Status'],
        ResultType: 'simple',
        MaxRows: 1,
      },
    ],
    contextUser,
  );
  const spaceRes = accessBatch[0] as RunViewResult<CollaborationSpaceRow> | undefined;
  const memberRes = accessBatch[1] as RunViewResult<CollaborationSpaceMemberRow> | undefined;

  if (!spaceRes?.Success) {
    throw new Error(`Unable to verify Collaboration Space ${validSpaceId}: ${spaceRes?.ErrorMessage ?? 'query failed'}.`);
  }
  const space = spaceRes.Results?.[0];
  if (!space) {
    throw new Error(`Collaboration Space ${validSpaceId} was not found or access is denied.`);
  }

  const isOwner = UUIDsEqual(space.OwnerID, validUserId);
  if (!memberRes?.Success) {
    throw new Error(`Unable to verify Space membership for Space ${validSpaceId}: ${memberRes?.ErrorMessage ?? 'query failed'}.`);
  }
  const activeMember = memberRes.Results?.[0] ?? null;

  if (!isOwner && !activeMember) {
    return {
      spaceId: validSpaceId,
      canReadSpace: false,
      canSeeTeamBand: false,
      isSpaceOpenForWrites: false,
      isOwner: false,
    };
  }

  return {
    spaceId: validSpaceId,
    canReadSpace: true,
    canSeeTeamBand: isOwner || activeMember?.Band === 'Team',
    isSpaceOpenForWrites: true,
    isOwner,
  };
}

/**
 * Evaluates a user's access to a Forum given resolved Space access. Enforces `PrivateForum`
 * explicit active membership and `Team`-band ceiling rules via `CommunityRules.EvaluateForumAccess`.
 */
export async function resolveForumAccess(
  forum: ForumRow,
  spaceAccess: SpaceAccessResolution,
  contextUser: UserInfo,
): Promise<AuthorizedForumContext> {
  const validUserId = requireValidContextUser(contextUser, 'Forum access check');
  const validForumId = AssertValidUUID(forum.ID, 'forum.ID');
  const rv = new RunView();

  const memberRes = await rv.RunView<ForumMemberRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumMembers,
      ExtraFilter: `ForumID = '${validForumId}' AND UserID = '${validUserId}'`,
      Fields: ['ID', 'ForumID', 'UserID', 'ForumRoleTypeID', 'Status'],
      ResultType: 'simple',
      MaxRows: 1,
    },
    contextUser,
  );
  if (!memberRes?.Success) {
    throw new Error(`Unable to verify Forum membership for Forum ${validForumId}: ${memberRes?.ErrorMessage ?? 'query failed'}.`);
  }
  const member = memberRes.Results?.[0] ?? null;

  let roleType: ForumRoleCapabilitiesRow | null = null;
  if (member) {
    const validRoleId = AssertValidUUID(member.ForumRoleTypeID, 'ForumRoleTypeID');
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
      const roleRes = await rv.RunView<ForumRoleCapabilitiesRow>(
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumRoleTypes,
          ExtraFilter: `ID = '${validRoleId}'`,
          Fields: ['ID', 'CanConfigureForum', 'CanModerateQueue', 'CanCreateRootPost', 'CanReply'],
          ResultType: 'simple',
          MaxRows: 1,
        },
        contextUser,
      );
      if (!roleRes?.Success || !roleRes.Results?.[0]) {
        throw new Error(`Unable to resolve ForumRoleType ${validRoleId} for Forum ${validForumId}.`);
      }
      roleType = roleRes.Results[0];
    }
  }

  const decision = CommunityRules.EvaluateForumAccess({
    spaceAccess: {
      canReadSpace: spaceAccess.canReadSpace,
      canSeeTeamBand: spaceAccess.canSeeTeamBand,
      isSpaceOpenForWrites: spaceAccess.isSpaceOpenForWrites,
    },
    forum: {
      visibilityBand: forum.VisibilityBand,
      inheritsSpaceMembers: Boolean(forum.InheritsSpaceMembers),
      postingPolicy: forum.PostingPolicy,
      status: forum.Status,
    },
    forumMembership:
      member && roleType
        ? {
            status: member.Status,
            canConfigureForum: Boolean(roleType.CanConfigureForum),
            canModerateQueue: Boolean(roleType.CanModerateQueue),
            canCreateRootPost: Boolean(roleType.CanCreateRootPost),
            canReply: Boolean(roleType.CanReply),
          }
        : null,
  });

  const hasActiveForumMembership = member?.Status === 'Active';
  if (forum.VisibilityBand === 'PrivateForum' && !hasActiveForumMembership) {
    return {
      forum,
      hasActiveForumMembership: false,
      decision: {
        canReadForum: false,
        canSeeTeamPosts: false,
        canCreateRootPost: false,
        canReply: false,
        canModerateQueue: false,
        requiresModerationQueue: false,
      },
    };
  }

  return {
    forum,
    hasActiveForumMembership,
    decision,
  };
}

/**
 * Authorizes read or write access to attachments on a specific ForumPost. Fails closed if
 * the post, forum, or space cannot be resolved or the caller lacks sufficient permission.
 */
export async function authorizePostAccess(
  postId: string,
  mode: 'read' | 'write',
  contextUser: UserInfo,
): Promise<AuthorizedPostContext> {
  const validUserId = requireValidContextUser(contextUser, 'Post attachment authorization');
  const validPostId = AssertValidUUID(postId, 'postId');
  const rv = new RunView();

  const postRes = await rv.RunView<ForumPostRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `ID = '${validPostId}'`,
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
      MaxRows: 1,
    },
    contextUser,
  );
  if (!postRes?.Success || !postRes.Results?.[0]) {
    throw new Error(`ForumPost ${validPostId} was not found or access is denied.`);
  }
  const post = postRes.Results[0];

  const validForumId = AssertValidUUID(post.ForumID, 'post.ForumID');
  const forumRes = await rv.RunView<ForumRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.Forums,
      ExtraFilter: `ID = '${validForumId}'`,
      Fields: ['ID', 'SpaceID', 'Name', 'VisibilityBand', 'InheritsSpaceMembers', 'PostingPolicy', 'Status'],
      ResultType: 'simple',
      MaxRows: 1,
    },
    contextUser,
  );
  if (!forumRes?.Success || !forumRes.Results?.[0]) {
    throw new Error(`Forum ${validForumId} was not found or access is denied.`);
  }
  const forum = forumRes.Results[0];

  const spaceAccess = await resolveSpaceAccess(forum.SpaceID, contextUser);
  if (!spaceAccess.canReadSpace) {
    throw new Error(`Caller is not authorized to access Collaboration Space ${forum.SpaceID}.`);
  }

  const forumContext = await resolveForumAccess(forum, spaceAccess, contextUser);
  if (!forumContext.decision.canReadForum) {
    throw new Error(`Caller is not authorized to read Forum ${forum.ID}.`);
  }

  if (post.VisibilityBand === 'Team' && !forumContext.decision.canSeeTeamPosts) {
    throw new Error(`Caller is not authorized to access Team-band post ${post.ID}.`);
  }

  if (mode === 'read') {
    const isAuthor = post.AuthorUserID !== null && UUIDsEqual(post.AuthorUserID, validUserId);
    if (!PUBLICLY_READABLE_POST_STATUSES.has(post.Status) && !isAuthor && !forumContext.decision.canModerateQueue) {
      throw new Error(`Post ${post.ID} is not published and caller lacks moderation access.`);
    }
    return { post, forumContext, spaceAccess };
  }

  if (forum.Status !== 'Active') {
    throw new Error(`Forum "${forum.Name}" has status "${forum.Status}" and does not accept attachment writes.`);
  }

  const isModerator = forumContext.decision.canModerateQueue;
  if (post.IsLocked && !isModerator) {
    throw new Error(`Post ${post.ID} is locked; attachments cannot be modified.`);
  }

  const isAuthor = post.AuthorUserID !== null && UUIDsEqual(post.AuthorUserID, validUserId);
  if (!isAuthor && !isModerator) {
    throw new Error('Only the post author or a forum moderator may modify attachments on this post.');
  }

  const isReply = post.ParentPostID !== null;
  if (isAuthor && !isModerator) {
    if (!isReply && !forumContext.decision.canCreateRootPost) {
      throw new Error('Caller does not hold permission to create or attach media to root posts in this forum.');
    }
    if (isReply && !forumContext.decision.canReply) {
      throw new Error('Caller does not hold permission to attach media to replies in this forum.');
    }
  }

  return { post, forumContext, spaceAccess };
}
