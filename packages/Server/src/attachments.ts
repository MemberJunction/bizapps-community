import type { UserInfo } from '@memberjunction/core';
import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import {
  authorizePostAccess,
  resolveForumAccess,
  resolveSpaceAccess,
} from './attachments-access.ts';
import {
  queryPostAttachments,
  querySpaceMediaLibrary,
} from './attachments-hydration.ts';
import {
  persistPostAttachments,
  updateAttachmentLibraryState,
} from './attachments-persistence.ts';
import type {
  AuthorizedForumContext,
  AuthorizedPostContext,
  ForumRow,
  PersistPostAttachmentsParams,
  QuerySpaceMediaLibraryParams,
  SpaceAccessResolution,
  SpaceMediaLibraryQueryResult,
  UpdateAttachmentLibraryStateParams,
  UpdateAttachmentLibraryStateResult,
} from './attachments-types.ts';

export type {
  AuthorizedForumContext,
  AuthorizedPostContext,
  ForumRow,
  PersistArtifactAttachmentInput,
  PersistCommunityAttachmentInput,
  PersistFileAttachmentInput,
  PersistPostAttachmentsParams,
  QuerySpaceMediaLibraryParams,
  SpaceAccessResolution,
  SpaceMediaLibraryQueryResult,
  UpdateAttachmentLibraryStateParams,
  UpdateAttachmentLibraryStateResult,
} from './attachments-types.ts';

/**
 * Fail-closed server service for authorizing, persisting, updating, and querying Community post/reply
 * attachments and Space Media & Artifacts Library entries (`SpaceItem` + `ForumPostAttachment` /
 * `ForumArtifactPost`).
 */
export class CommunityAttachmentServerService {
  /**
   * Resolves a user's read/write/band access to a Collaboration Space using `contextUser`-scoped
   * `RunView` queries. Fails closed if the space is missing, queries fail, or the caller holds
   * neither ownership nor an active `SpaceMember` seat.
   */
  public ResolveSpaceAccess(spaceId: string, contextUser: UserInfo): Promise<SpaceAccessResolution> {
    return resolveSpaceAccess(spaceId, contextUser);
  }

  /**
   * Evaluates a user's access to a Forum given resolved Space access. Enforces `PrivateForum`
   * explicit active membership and `Team`-band ceiling rules via `CommunityRules.EvaluateForumAccess`.
   */
  public ResolveForumAccess(
    forum: ForumRow,
    spaceAccess: SpaceAccessResolution,
    contextUser: UserInfo,
  ): Promise<AuthorizedForumContext> {
    return resolveForumAccess(forum, spaceAccess, contextUser);
  }

  /**
   * Authorizes read or write access to attachments on a specific ForumPost. Fails closed if
   * the post, forum, or space cannot be resolved or the caller lacks sufficient permission.
   */
  public AuthorizePostAccess(
    postId: string,
    mode: 'read' | 'write',
    contextUser: UserInfo,
  ): Promise<AuthorizedPostContext> {
    return authorizePostAccess(postId, mode, contextUser);
  }

  /**
   * Validates and persists one or more post/reply attachments atomically with compensating rollback.
   */
  public PersistPostAttachments(
    params: PersistPostAttachmentsParams,
  ): Promise<CommunityAttachmentItem[]> {
    return persistPostAttachments(params);
  }

  /**
   * Updates `Feature in Space Library` (`SpaceItem.Folder`), `Caption`, or `Sequence` for an
   * existing `ForumPostAttachment` after verifying post write authorization and Space ownership.
   */
  public UpdateAttachmentLibraryState(
    params: UpdateAttachmentLibraryStateParams,
  ): Promise<UpdateAttachmentLibraryStateResult> {
    return updateAttachmentLibraryState(params);
  }

  /**
   * Queries attachments for a single authorized post (fail-closed if caller lacks read access).
   */
  public QueryPostAttachments(params: {
    postId: string;
    contextUser: UserInfo;
  }): Promise<CommunityAttachmentItem[]> {
    return queryPostAttachments(params);
  }

  /**
   * Queries the Space Media & Artifacts Library scoped strictly to authorized spaces and forums.
   */
  public QuerySpaceMediaLibrary(
    params: QuerySpaceMediaLibraryParams,
  ): Promise<SpaceMediaLibraryQueryResult> {
    return querySpaceMediaLibrary(params);
  }
}
