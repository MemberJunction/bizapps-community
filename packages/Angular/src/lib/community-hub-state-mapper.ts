import type { UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import type {
  mjBizAppsCommunityForumArtifactPostEntity,
  mjBizAppsCommunityForumInteractivePostEntity,
} from '@mj-biz-apps/community-entities';
import {
  ExtractResolvedMetadataFromBatch,
  type BatchedArtifactsLoadResult,
} from './community-artifact-viewer.ts';
import type { CommunityCommonsReply } from './community-hub-commons.types.ts';
import type {
  IdeaAllocationAggregateRow,
  PaginatedLoadResult,
} from './community-hub-ideation.ts';
import type {
  AnswerPostRow,
  CommunityHubIdeaItem,
  CommunityHubLivingDocItem,
  CommunityHubQACanonItem,
  ForumPostRow,
  IdeaPostRow,
} from './community-hub-models.ts';

export type SubtypePostMetaRow = Pick<
  ForumPostRow,
  'ID' | 'ForumID' | 'Title' | 'BodyMarkdown' | 'AuthorUserID' | 'ReplyCount' | 'ReactionScore' | 'PromotedToSpaceID'
>;

export interface LivingDocTypeRef {
  id: string;
  postTypeCode: CommunityHubLivingDocItem['postTypeCode'];
  experienceKind?: mjBizAppsCommunityForumInteractivePostEntity['ExperienceKind'] | null;
  artifactId?: string | null;
  pinnedArtifactVersionId?: string | null;
  artifactModality?: mjBizAppsCommunityForumArtifactPostEntity['ArtifactModality'] | null;
  collaborationMode?: mjBizAppsCommunityForumArtifactPostEntity['CollaborationMode'] | null;
  isArtifactPost?: boolean;
}

export function mapLoadedSubtypes(params: {
  user: UserInfo;
  scopedSpaceId: string | null;
  answersResult: PaginatedLoadResult<AnswerPostRow & { Title: string | null }>;
  ideasResult: PaginatedLoadResult<IdeaPostRow>;
  subtypePostsRes: PaginatedLoadResult<SubtypePostMetaRow>;
  myAllocsRes: PaginatedLoadResult<IdeaAllocationAggregateRow>;
  subtypePostById: ReadonlyMap<string, SubtypePostMetaRow>;
  livingDocIdsWithType: ReadonlyArray<LivingDocTypeRef>;
  authoredPostIds: Set<string>;
  hubLoadError: string | null;
}): {
  qaCanonItems: CommunityHubQACanonItem[];
  ideationItems: CommunityHubIdeaItem[];
  allUserAllocations: IdeaAllocationAggregateRow[];
  ideationLoadFailed: boolean;
  ideationErrorMessage: string | null;
  livingDocItems: CommunityHubLivingDocItem[];
  hubLoadError: string | null;
} {
  let hubLoadError = params.hubLoadError;
  let qaCanonItems: CommunityHubQACanonItem[] = [];
  if (params.answersResult.success && params.answersResult.rows.length > 0) {
    const matchingAnswers = params.scopedSpaceId
      ? params.answersResult.rows.filter((a) => params.subtypePostById.has(a.ID.toLowerCase()))
      : params.answersResult.rows;
    qaCanonItems = matchingAnswers.map((a) => {
      const post = params.subtypePostById.get(a.ID.toLowerCase());
      if (post?.AuthorUserID && UUIDsEqual(post.AuthorUserID, params.user.ID)) {
        params.authoredPostIds.add(post.ID.toLowerCase());
      }
      return {
        id: a.ID,
        questionPostId: a.QuestionPostID ?? null,
        forumId: post?.ForumID ?? null,
        title: post?.Title ?? a.Title ?? 'Community Answer',
        bodyMarkdown: post?.BodyMarkdown ?? '',
        epistemicStatus: a.AIEpistemicStatus,
        confidenceScore: a.AIConfidenceScore,
        isAccepted: a.IsAcceptedByAuthor,
        reactionScore: post?.ReactionScore ?? 0,
        replyCount: post?.ReplyCount ?? 0,
        promotedToSpaceId: post?.PromotedToSpaceID ?? null,
      };
    });
  } else if (!params.answersResult.success && !hubLoadError) {
    hubLoadError = params.answersResult.errorMessage || 'Failed to load Q&A Canon items.';
  }

  let ideationLoadFailed = false;
  let ideationErrorMessage: string | null = null;
  let ideationItems: CommunityHubIdeaItem[] = [];
  let allUserAllocations: IdeaAllocationAggregateRow[] = [];
  if (!params.ideasResult.success) {
    ideationLoadFailed = true;
    ideationErrorMessage = params.ideasResult.errorMessage || 'Failed to load campaign ideation items — voting is disabled.';
  } else if (params.ideasResult.rows.length > 0) {
    const ideaPostsOk = params.scopedSpaceId ? true : params.subtypePostsRes.success;
    if (!ideaPostsOk || !params.myAllocsRes.success) {
      ideationLoadFailed = true;
      ideationErrorMessage =
        (!ideaPostsOk ? params.subtypePostsRes.errorMessage : null) ||
        params.myAllocsRes.errorMessage ||
        'Failed to load campaign ideation metadata or user allocations — voting is disabled.';
    } else {
      allUserAllocations = params.myAllocsRes.rows;
      const myAllocByIdeaId = new Map(allUserAllocations.map((a) => [a.IdeaPostID.toLowerCase(), a]));
      ideationItems = params.ideasResult.rows
        .filter((i) => params.subtypePostById.has(i.ID.toLowerCase()))
        .map((i) => {
          const postMeta = params.subtypePostById.get(i.ID.toLowerCase())!;
          if (postMeta.AuthorUserID && UUIDsEqual(postMeta.AuthorUserID, params.user.ID)) {
            params.authoredPostIds.add(postMeta.ID.toLowerCase());
          }
          const mine = myAllocByIdeaId.get(i.ID.toLowerCase());
          return {
            id: i.ID,
            campaignId: postMeta.ForumID,
            title: postMeta.Title ?? 'Idea Proposal',
            summary: postMeta.BodyMarkdown ?? '',
            totalPointsAllocated: i.TotalPointsAllocated,
            effectiveQuadraticVotes: i.EffectiveQuadraticVotes,
            myPointsAllocated: mine?.PointsAllocated ?? 0,
            myEffectiveVotes: mine?.QuadraticVotes ?? 0,
            promotedToSpaceId: postMeta.PromotedToSpaceID ?? null,
          };
        });
    }
  }

  let livingDocItems: CommunityHubLivingDocItem[] = [];
  if (params.livingDocIdsWithType.length > 0) {
    const visibleDocs = params.scopedSpaceId
      ? params.livingDocIdsWithType.filter((r) => params.subtypePostById.has(r.id.toLowerCase()))
      : params.livingDocIdsWithType;
    livingDocItems = visibleDocs.map((r) => {
      const post = params.subtypePostById.get(r.id.toLowerCase());
      if (post?.AuthorUserID && UUIDsEqual(post.AuthorUserID, params.user.ID)) {
        params.authoredPostIds.add(post.ID.toLowerCase());
      }
      return {
        id: r.id,
        forumId: post?.ForumID ?? null,
        title: post?.Title ?? 'Untitled',
        bodyMarkdown: post?.BodyMarkdown ?? '',
        postTypeCode: r.postTypeCode,
        experienceKind: r.experienceKind ?? null,
        artifactId: r.artifactId ?? null,
        pinnedArtifactVersionId: r.pinnedArtifactVersionId ?? null,
        artifactModality: r.artifactModality ?? null,
        collaborationMode: r.collaborationMode ?? null,
        isArtifactPost: Boolean(r.isArtifactPost),
        reactionScore: post?.ReactionScore ?? 0,
        replyCount: post?.ReplyCount ?? 0,
        promotedToSpaceId: post?.PromotedToSpaceID ?? null,
      };
    });
  }

  return {
    qaCanonItems,
    ideationItems,
    allUserAllocations,
    ideationLoadFailed,
    ideationErrorMessage,
    livingDocItems,
    hubLoadError,
  };
}

export function applyAttachmentMapsAndArtifactMeta(params: {
  livingDocItems: CommunityHubLivingDocItem[];
  repliesByRootPostId: Map<string, CommunityCommonsReply[]>;
  attachmentsByPostId: ReadonlyMap<string, CommunityAttachmentItem[]>;
  batchedArtifactMeta: BatchedArtifactsLoadResult | null;
}): CommunityHubLivingDocItem[] {
  if (params.attachmentsByPostId.size > 0) {
    for (const [rootKey, replyList] of params.repliesByRootPostId.entries()) {
      params.repliesByRootPostId.set(
        rootKey,
        replyList.map((r) => ({ ...r, attachments: params.attachmentsByPostId.get(r.id.toLowerCase()) ?? r.attachments })),
      );
    }
  }
  if (!params.batchedArtifactMeta) {
    return params.livingDocItems;
  }
  return params.livingDocItems.map((doc) => {
    if (!doc.artifactId) return doc;
    const resolvedMeta = ExtractResolvedMetadataFromBatch({
      postTitle: doc.title,
      artifactId: doc.artifactId,
      pinnedArtifactVersionId: doc.pinnedArtifactVersionId,
      fallbackSummaryMarkdown: doc.bodyMarkdown,
      batch: params.batchedArtifactMeta!,
    });
    return {
      ...doc,
      pinnedVersionNumber: resolvedMeta?.pinnedVersionNumber ?? doc.pinnedVersionNumber ?? null,
      artifactMetadata: resolvedMeta,
    };
  });
}
