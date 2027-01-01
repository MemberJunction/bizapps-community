import { CompositeKey, Metadata } from '@memberjunction/core';
import { GraphQLActionClient, GraphQLDataProvider } from '@memberjunction/graphql-dataprovider';
import {
  AssertValidUUID,
  type CommunityModerationInlineActionKey,
} from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumPostEntity,
  type mjBizAppsCommunityForumPostFlagEntity,
} from '@mj-biz-apps/community-entities';
import { ResolveCommunityActionIDWithRunView } from '../community-hub-wedge.ts';

export interface CommunityModerationCardActionRequest {
  action: CommunityModerationInlineActionKey;
  flagId: string | null;
  postId: string | null;
  reasonCategory: string | null;
  moderatorNote: string | null;
}

export interface CommunityModerationCardActionResponse {
  success: boolean;
  bannerLabel: string;
  bannerDetail: string;
  errorMessage?: string;
}

export interface CommunityModerationCardExecutor {
  execute(
    request: CommunityModerationCardActionRequest,
  ): Promise<CommunityModerationCardActionResponse>;
}

function appendModeratorNote(existingDetails: string | null, note: string | null, actionLabel: string): string | null {
  const trimmedNote = note?.trim() ?? '';
  if (!trimmedNote) {
    return existingDetails;
  }
  const suffix = `[Moderator ${actionLabel}]: ${trimmedNote}`;
  return existingDetails && existingDetails.trim().length > 0
    ? `${existingDetails.trim()}\n${suffix}`
    : suffix;
}

/**
 * Default live executor for `CommunityModerationCardComponent`:
 *   - `dismiss-flag`: updates `MJ_BizApps_Community: Forum Post Flags` (`Status = 'Dismissed'`,
 *     `ResolutionOutcome = 'Dismissed'`). Server-side `ForumPostFlagServerEntity` enforces
 *     moderator authorization and stamps `ActionCompletedAt` on open moderation notifications.
 *   - `hide-post`: updates `MJ_BizApps_Community: Forum Posts` (`Status = 'Archived'`) and resolves
 *     the flag (`Status = 'ActionTaken'`, `ResolutionOutcome = 'Hidden'`). Server-side
 *     `ForumPostServerEntity` + `ForumPostFlagServerEntity` enforce moderator auth and stamp
 *     `ActionCompletedAt`.
 *   - `escalate`: invokes `Community.ModerationEscalation` via `GraphQLActionClient.RunAction`
 *     with `EscalationSource = 'moderator_card'` so the server validates moderator auth, stamps
 *     `ActionCompletedAt` on prior open notifications, and notifies forum admins.
 */
export async function ExecuteCommunityModerationCardAction(
  request: CommunityModerationCardActionRequest,
): Promise<CommunityModerationCardActionResponse> {
  const provider = Metadata.Provider;
  const currentUser = provider?.CurrentUser;
  if (!provider || !currentUser) {
    return {
      success: false,
      bannerLabel: '',
      bannerDetail: '',
      errorMessage: 'An authenticated MemberJunction session is required for moderation actions.',
    };
  }

  try {
    const md = new Metadata();

    if (request.action === 'dismiss-flag') {
      if (!request.flagId) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: 'Missing FlagID; cannot dismiss flag.',
        };
      }
      const validFlagId = AssertValidUUID(request.flagId, 'flagId');
      const flag = await md.GetEntityObject<mjBizAppsCommunityForumPostFlagEntity>(
        COMMUNITY_ENTITY_NAMES.ForumPostFlags,
        CompositeKey.FromID(validFlagId),
      );
      if (!flag) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: `Forum Post Flag ${validFlagId} could not be loaded.`,
        };
      }
      if (flag.Status !== 'Open') {
        return {
          success: true,
          bannerLabel: 'Already Resolved',
          bannerDetail: `This flag was already resolved (${flag.Status}) by another moderator.`,
        };
      }
      flag.Status = 'Dismissed';
      flag.ResolutionOutcome = 'Dismissed';
      flag.ResolvedByUserID = currentUser.ID;
      flag.ResolvedAt = new Date();
      flag.ReasonDetails = appendModeratorNote(flag.ReasonDetails, request.moderatorNote, 'dismissal note');
      const saved = await flag.Save();
      if (!saved) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: flag.LatestResult?.CompleteMessage || 'Dismissing the flag was rejected by the server.',
        };
      }
      return {
        success: true,
        bannerLabel: 'Flag Dismissed',
        bannerDetail: 'The flag has been dismissed and removed from the open moderation queue.',
      };
    }

    if (request.action === 'hide-post') {
      if (!request.postId) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: 'Missing PostID; cannot hide post.',
        };
      }
      const validPostId = AssertValidUUID(request.postId, 'postId');

      // 1. Pre-check flag status BEFORE hiding so stale cards settle cleanly without mutating.
      let openFlag: mjBizAppsCommunityForumPostFlagEntity | null = null;
      if (request.flagId) {
        const validFlagId = AssertValidUUID(request.flagId, 'flagId');
        const flag = await md.GetEntityObject<mjBizAppsCommunityForumPostFlagEntity>(
          COMMUNITY_ENTITY_NAMES.ForumPostFlags,
          CompositeKey.FromID(validFlagId),
        );
        if (!flag) {
          return {
            success: false,
            bannerLabel: '',
            bannerDetail: '',
            errorMessage: `Forum Post Flag ${validFlagId} could not be loaded.`,
          };
        }
        if (flag.Status !== 'Open') {
          return {
            success: true,
            bannerLabel: 'Already Resolved',
            bannerDetail: `This flag was already resolved (${flag.Status}) by another moderator.`,
          };
        }
        openFlag = flag;
      }

      // 2. Archive/hide the offending post FIRST (fail-safe: if post save fails, flag stays Open
      //    and retryable; if flag save fails afterward, offending content is already safely hidden).
      const post = await md.GetEntityObject<mjBizAppsCommunityForumPostEntity>(
        COMMUNITY_ENTITY_NAMES.ForumPosts,
        CompositeKey.FromID(validPostId),
      );
      if (!post) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: `Forum Post ${validPostId} could not be loaded.`,
        };
      }
      post.Status = 'Archived';
      const postSaved = await post.Save();
      if (!postSaved) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: post.LatestResult?.CompleteMessage || 'Hiding the post was rejected by the server.',
        };
      }

      // 3. Resolve the open flag now that the post is safely hidden.
      if (openFlag) {
        openFlag.Status = 'ActionTaken';
        openFlag.ResolutionOutcome = 'Hidden';
        openFlag.ResolvedByUserID = currentUser.ID;
        openFlag.ResolvedAt = new Date();
        openFlag.ReasonDetails = appendModeratorNote(openFlag.ReasonDetails, request.moderatorNote, 'hide note');
        const flagSaved = await openFlag.Save();
        if (!flagSaved) {
          return {
            success: false,
            bannerLabel: '',
            bannerDetail: '',
            errorMessage:
              openFlag.LatestResult?.CompleteMessage ||
              'The post was hidden, but resolving the flag record failed; retry to close the flag.',
          };
        }
      }

      return {
        success: true,
        bannerLabel: 'Post Hidden',
        bannerDetail: 'The flagged post has been hidden from the community and the flag resolved.',
      };
    }

    if (request.action === 'escalate') {
      if (!request.postId) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: 'Missing PostID; cannot escalate moderation item.',
        };
      }
      const validPostId = AssertValidUUID(request.postId, 'postId');
      const actionId = await ResolveCommunityActionIDWithRunView('ModerationEscalation');
      if (!actionId) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: 'Community.ModerationEscalation action is missing or disabled in MJ: Actions.',
        };
      }

      const actionClient = new GraphQLActionClient(provider as GraphQLDataProvider);
      const actionParams: Array<{ Name: string; Value: string; Type: 'Input' }> = [
        { Name: 'PostID', Value: validPostId, Type: 'Input' },
        { Name: 'CreateFlag', Value: 'true', Type: 'Input' },
        { Name: 'EscalationSource', Value: 'moderator_card', Type: 'Input' },
      ];
      if (request.flagId) {
        actionParams.push({
          Name: 'FlagID',
          Value: AssertValidUUID(request.flagId, 'flagId'),
          Type: 'Input',
        });
      }
      if (request.reasonCategory) {
        actionParams.push({
          Name: 'ReasonCategory',
          Value: request.reasonCategory,
          Type: 'Input',
        });
      }
      if (request.moderatorNote?.trim()) {
        actionParams.push({
          Name: 'ModeratorNote',
          Value: request.moderatorNote.trim(),
          Type: 'Input',
        });
      }

      const res = await actionClient.RunAction(actionId, actionParams);
      if (res?.Success !== true) {
        return {
          success: false,
          bannerLabel: '',
          bannerDetail: '',
          errorMessage: res?.Message || 'Moderation escalation failed.',
        };
      }
      return {
        success: true,
        bannerLabel: 'Escalated to Forum Admins',
        bannerDetail: res.Message || 'This moderation item has been escalated to forum administrators.',
      };
    }

    return {
      success: false,
      bannerLabel: '',
      bannerDetail: '',
      errorMessage: `Unsupported moderation action "${String(request.action)}".`,
    };
  } catch (err) {
    return {
      success: false,
      bannerLabel: '',
      bannerDetail: '',
      errorMessage: err instanceof Error ? err.message : 'Unexpected error executing moderation action.',
    };
  }
}

export const DefaultCommunityModerationCardExecutor: CommunityModerationCardExecutor = {
  execute: ExecuteCommunityModerationCardAction,
};
