import { AssertValidUUID, type CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import type {
  mjBizAppsCommunityForumPostEntity,
  mjBizAppsCommunityForumPostReactionEntity,
} from '@mj-biz-apps/community-entities';
import {
  ConvertDraftsToCommunityAttachments,
  ValidateDraftAttachmentsForSubmit,
} from './community-attachment-picker.ts';
import {
  computeInitials,
  rollbackCreatedEntities,
} from './community-hub-commons.fixtures.ts';
import type {
  CommunityCommonsReply,
  PersistDetailReplyParams,
  PersistDetailReplyResult,
  ReplyForumPostEntityLike,
  ToggleReactionParams,
  ToggleReactionResult,
} from './community-hub-commons.types.ts';
import { InvokeToggleCommunityPostReactionMutation } from './community-hub-mutations.ts';

/**
 * Persists a child `ForumPost` reply (`comment` in Q&A forums, `reply` elsewhere, `RootPostID`, `ParentPostID`,
 * `ReplyDepth`, `Status = 'Published'`) in live mode and reloads replies from the database.
 */
export async function PersistDetailReply(params: PersistDetailReplyParams): Promise<PersistDetailReplyResult> {
  const trimmed = params.replyBody.trim();
  if (!trimmed) {
    return {
      success: false,
      offlineFallback: params.isOfflineDemoMode,
      errorMessage: 'Please enter a reply before posting.',
      statusMessage: null,
      replies: params.item.replies,
      replyCount: params.item.replyCount,
    };
  }

  const draftAttachments = params.draftAttachments ?? [];
  if (draftAttachments.length > 0) {
    const attValidation = ValidateDraftAttachmentsForSubmit(draftAttachments);
    if (!attValidation.valid) {
      return {
        success: false,
        offlineFallback: params.isOfflineDemoMode,
        errorMessage: attValidation.errors.join(' '),
        statusMessage: null,
        replies: params.item.replies,
        replyCount: params.item.replyCount,
      };
    }
  }

  if (params.isOfflineDemoMode) {
    const replyId = `reply-${crypto.randomUUID()}`;
    let attachedItems: CommunityAttachmentItem[] = [];
    if (draftAttachments.length > 0) {
      if (params.persistAttachments) {
        const attOutcome = await params.persistAttachments({
          postId: replyId,
          spaceId: params.spaceId?.trim() || params.item.spaceId,
          drafts: draftAttachments,
        });
        if (!attOutcome.success) {
          return {
            success: false,
            offlineFallback: true,
            errorMessage: attOutcome.errorMessage ?? 'Failed to attach files to reply.',
            statusMessage: null,
            replies: params.item.replies,
            replyCount: params.item.replyCount,
          };
        }
        attachedItems = attOutcome.persistedAttachments;
      } else {
        attachedItems = ConvertDraftsToCommunityAttachments({
          drafts: draftAttachments,
          spaceId: params.spaceId?.trim() || params.item.spaceId,
          postId: replyId,
          authorUserId: params.currentUserId,
          authorName: params.authorName || 'Community Member',
        });
      }
    }

    const newReply: CommunityCommonsReply = {
      id: replyId,
      authorName: params.authorName || 'Community Member',
      authorRole: params.authorRole || 'Enterprise Member · MemberJunction',
      authorInitials: computeInitials(params.authorName || 'Community Member'),
      timestampLabel: 'Just now',
      bodyMarkdown: trimmed,
      isAccepted: false,
      upvotes: 1,
      ...(attachedItems.length > 0 ? { attachments: attachedItems } : {}),
    };
    const nextReplies = [...params.item.replies, newReply];
    return {
      success: true,
      offlineFallback: true,
      errorMessage: null,
      statusMessage: 'Reply added to thread.',
      replies: nextReplies,
      replyCount: nextReplies.length,
      persistedReplyId: replyId,
      persistedAttachments: attachedItems,
    };
  }

  const replyCode = params.forumTypeCode?.trim().toLowerCase() === 'qa-knowledge-base' ? 'comment' : 'reply';
  const replyPostTypeId = params.postTypeIdByCode.get(replyCode) ?? null;
  if (!replyPostTypeId) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage: `PostType "${replyCode}" is not configured — cannot save reply.`,
      statusMessage: null,
      replies: params.item.replies,
      replyCount: params.item.replyCount,
    };
  }

  if (!params.createForumPostEntity) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage: 'Metadata provider is unavailable — cannot save reply.',
      statusMessage: null,
      replies: params.item.replies,
      replyCount: params.item.replyCount,
    };
  }

  let validRootPostId: string;
  let validForumId: string;
  let validUserId: string;
  try {
    validRootPostId = AssertValidUUID(params.item.sourcePostId, 'rootPostId');
    validForumId = AssertValidUUID(params.item.forumId ?? '', 'forumId');
    validUserId = AssertValidUUID(params.currentUserId ?? '', 'currentUserId');
  } catch (err) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage: err instanceof Error ? err.message : 'Invalid thread or user identifier — cannot save reply.',
      statusMessage: null,
      replies: params.item.replies,
      replyCount: params.item.replyCount,
    };
  }

  let savedReplyEntity: ReplyForumPostEntityLike | null = null;
  let persistedAttachments: CommunityAttachmentItem[] = [];
  try {
    const replyEntity = await params.createForumPostEntity();
    if (!replyEntity) {
      return {
        success: false,
        offlineFallback: false,
        errorMessage: 'Could not instantiate Forum Post reply entity.',
        statusMessage: null,
        replies: params.item.replies,
        replyCount: params.item.replyCount,
      };
    }

    replyEntity.ForumID = validForumId;
    replyEntity.PostTypeID = replyPostTypeId;
    replyEntity.RootPostID = validRootPostId;
    replyEntity.ParentPostID = validRootPostId;
    replyEntity.ReplyDepth = 1;
    replyEntity.AuthorUserID = validUserId;
    replyEntity.BodyMarkdown = trimmed;
    replyEntity.Status = 'Published';

    const saved = await replyEntity.Save();
    if (!saved) {
      return {
        success: false,
        offlineFallback: false,
        errorMessage: replyEntity.LatestResult?.CompleteMessage?.trim() || 'Failed to save reply on server.',
        statusMessage: null,
        replies: params.item.replies,
        replyCount: params.item.replyCount,
      };
    }
    savedReplyEntity = replyEntity;

    if (draftAttachments.length > 0) {
      const targetSpaceId = params.spaceId?.trim() || params.item.spaceId;
      if (!params.persistAttachments || !targetSpaceId) {
        const rollbackFailures = await rollbackCreatedEntities([
          { label: 'ReplyForumPost', entity: savedReplyEntity },
        ]);
        const rollbackSuffix =
          rollbackFailures.length > 0 ? ` (Rollback cleanup failed: ${rollbackFailures.join('; ')})` : '';
        return {
          success: false,
          offlineFallback: false,
          errorMessage:
            `Target Space or attachment persistence provider is unavailable — rolled back reply so attachments are not dropped.${rollbackSuffix}`,
          statusMessage: null,
          replies: params.item.replies,
          replyCount: params.item.replyCount,
        };
      }

      const attOutcome = await params.persistAttachments({
        postId: replyEntity.ID,
        spaceId: targetSpaceId,
        drafts: draftAttachments,
      });
      if (!attOutcome.success) {
        const rollbackFailures = await rollbackCreatedEntities([
          { label: 'ReplyForumPost', entity: savedReplyEntity },
        ]);
        const rollbackSuffix =
          rollbackFailures.length > 0 ? ` (Rollback cleanup failed: ${rollbackFailures.join('; ')})` : '';
        return {
          success: false,
          offlineFallback: false,
          errorMessage: attOutcome.errorMessage
            ? `Failed to save reply attachments: ${attOutcome.errorMessage} — rolled back reply.${rollbackSuffix}`
            : `Failed to save reply attachments — rolled back reply.${rollbackSuffix}`,
          statusMessage: null,
          replies: params.item.replies,
          replyCount: params.item.replyCount,
        };
      }
      persistedAttachments = attOutcome.persistedAttachments;
    }

    const reloaded = params.reloadThreadReplies
      ? await params.reloadThreadReplies(validRootPostId)
      : params.item.replies;

    const savedStatus: mjBizAppsCommunityForumPostEntity['Status'] = replyEntity.Status;
    const statusMessage =
      savedStatus === ('PendingModeration' as mjBizAppsCommunityForumPostEntity['Status'])
        ? 'Reply submitted and queued for moderator approval.'
        : 'Reply saved to thread.';

    return {
      success: true,
      offlineFallback: false,
      errorMessage: null,
      statusMessage,
      replies: [...reloaded],
      replyCount: reloaded.length,
      persistedReplyId: replyEntity.ID,
      persistedAttachments,
    };
  } catch (err) {
    if (savedReplyEntity) {
      await savedReplyEntity.Delete?.().catch(() => false);
    }
    return {
      success: false,
      offlineFallback: false,
      errorMessage: err instanceof Error ? err.message : 'Server error while saving reply.',
      statusMessage: null,
      replies: params.item.replies,
      replyCount: params.item.replyCount,
    };
  }
}

/**
 * Toggles a persisted `ForumPostReaction` (`ReactionKind = 'Upvote'`) row in live mode and
 * refreshes the authoritative `ForumPost.ReactionScore` from the server.
 */
export async function ToggleReactionViaProvider(params: ToggleReactionParams): Promise<ToggleReactionResult> {
  if (params.isOfflineDemoMode) {
    const nextUpvoted = !params.item.upvotedByMe;
    const nextCount = Math.max(0, params.item.upvoteCount + (nextUpvoted ? 1 : -1));
    return {
      success: true,
      offlineFallback: true,
      upvotedByMe: nextUpvoted,
      upvoteCount: nextCount,
      errorMessage: null,
    };
  }

  if (params.executor) {
    try {
      const payload = await InvokeToggleCommunityPostReactionMutation(params.executor, {
        PostID: params.item.sourcePostId,
        ReactionType: params.reactionKind ?? 'Upvote',
      });
      if (payload.Success) {
        return {
          success: true,
          offlineFallback: false,
          upvotedByMe: !!payload.Reacted,
          upvoteCount: payload.ReactionScore ?? 0,
          errorMessage: null,
        };
      }
      return {
        success: false,
        offlineFallback: false,
        upvotedByMe: params.item.upvotedByMe,
        upvoteCount: params.item.upvoteCount,
        errorMessage: payload.ErrorMessage ?? 'Failed to toggle reaction.',
      };
    } catch (err) {
      return {
        success: false,
        offlineFallback: false,
        upvotedByMe: params.item.upvotedByMe,
        upvoteCount: params.item.upvoteCount,
        errorMessage: err instanceof Error ? err.message : 'Server error while toggling reaction.',
      };
    }
  }

  const reactionKind: mjBizAppsCommunityForumPostReactionEntity['ReactionKind'] = params.reactionKind ?? 'Upvote';

  if (
    !params.findExistingReactionId ||
    !params.loadReactionEntityById ||
    !params.createReactionEntity ||
    !params.refreshPostReactionScore
  ) {
    return {
      success: false,
      offlineFallback: false,
      upvotedByMe: params.item.upvotedByMe,
      upvoteCount: params.item.upvoteCount,
      errorMessage: 'Reaction persistence provider is unavailable.',
    };
  }

  let validPostId: string;
  let validUserId: string;
  try {
    validPostId = AssertValidUUID(params.item.sourcePostId, 'postId');
    validUserId = AssertValidUUID(params.currentUserId ?? '', 'userId');
  } catch (err) {
    return {
      success: false,
      offlineFallback: false,
      upvotedByMe: params.item.upvotedByMe,
      upvoteCount: params.item.upvoteCount,
      errorMessage: err instanceof Error ? err.message : 'Invalid post or user identifier for reaction.',
    };
  }

  try {
    const existingId = await params.findExistingReactionId(validPostId, validUserId, reactionKind);
    let nextUpvoted = false;

    if (existingId) {
      const validReactionId = AssertValidUUID(existingId, 'reactionId');
      const existingEntity = await params.loadReactionEntityById(validReactionId);
      if (!existingEntity) {
        return {
          success: false,
          offlineFallback: false,
          upvotedByMe: params.item.upvotedByMe,
          upvoteCount: params.item.upvoteCount,
          errorMessage: 'Existing reaction record could not be loaded for removal.',
        };
      }
      const deleted = await existingEntity.Delete();
      if (!deleted) {
        return {
          success: false,
          offlineFallback: false,
          upvotedByMe: params.item.upvotedByMe,
          upvoteCount: params.item.upvoteCount,
          errorMessage: existingEntity.LatestResult?.CompleteMessage?.trim() || 'Failed to remove upvote on server.',
        };
      }
      nextUpvoted = false;
    } else {
      const createdEntity = await params.createReactionEntity();
      if (!createdEntity) {
        return {
          success: false,
          offlineFallback: false,
          upvotedByMe: params.item.upvotedByMe,
          upvoteCount: params.item.upvoteCount,
          errorMessage: 'Could not instantiate reaction entity.',
        };
      }
      createdEntity.PostID = validPostId;
      createdEntity.UserID = validUserId;
      createdEntity.ReactionKind = reactionKind;
      createdEntity.Weight = 1;
      const saved = await createdEntity.Save();
      if (!saved) {
        return {
          success: false,
          offlineFallback: false,
          upvotedByMe: params.item.upvotedByMe,
          upvoteCount: params.item.upvoteCount,
          errorMessage: createdEntity.LatestResult?.CompleteMessage?.trim() || 'Failed to save upvote on server.',
        };
      }
      nextUpvoted = true;
    }

    const refreshedScore = await params.refreshPostReactionScore(validPostId);
    const nextCount =
      typeof refreshedScore === 'number' && Number.isFinite(refreshedScore)
        ? refreshedScore
        : Math.max(0, params.item.upvoteCount + (nextUpvoted ? 1 : -1));

    return {
      success: true,
      offlineFallback: false,
      upvotedByMe: nextUpvoted,
      upvoteCount: nextCount,
      errorMessage: null,
    };
  } catch (err) {
    return {
      success: false,
      offlineFallback: false,
      upvotedByMe: params.item.upvotedByMe,
      upvoteCount: params.item.upvoteCount,
      errorMessage: err instanceof Error ? err.message : 'Server error while updating reaction.',
    };
  }
}
