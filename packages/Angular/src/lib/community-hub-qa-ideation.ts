import { CompositeKey, Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { AssertValidUUID, type IdeationAllocationMode } from '@mj-biz-apps/community-core';
import { CommunityEngineBase } from '@mj-biz-apps/community-engine-base';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumAnswerPostEntity,
  type mjBizAppsCommunityForumPostEntity,
  type mjBizAppsCommunityForumQuestionPostEntity,
} from '@mj-biz-apps/community-entities';
import {
  FilterForumsForAskShareEntryType,
  IsForumCompatibleWithAskShareEntryType,
  ResolveAuthorizedForumTarget,
  type AskShareEntryType,
  type AuthorizedForumOption,
  type CommunitySpaceFilterId,
} from './community-hub-commons.ts';
import type { IdeaAllocationAggregateRow } from './community-hub-ideation.ts';
import type {
  CommunityHubCampaign,
  CommunityHubIdeaItem,
  CommunityHubLivingDocItem,
  CommunityHubQACanonItem,
} from './community-hub-models.ts';
import {
  CreateForumQuestionPostGraphQLAdapter,
  ResolveCommunityGraphQLExecutor,
} from './community-hub-mutations.ts';
import { ComputeQuadraticEffectiveVotes } from './community-hub-workbench.ts';

export async function ensurePostTypesLoaded(
  postTypeIdByCode: Map<string, string>,
  user: UserInfo,
): Promise<void> {
  if (postTypeIdByCode.size > 0) return;
  const provider = Metadata.Provider;
  if (CommunityEngineBase.Instance.PostTypes.length === 0 && provider) {
    await CommunityEngineBase.Instance.Config(false, user, provider).catch(() => undefined);
  }
  if (CommunityEngineBase.Instance.PostTypes.length > 0) {
    for (const pt of CommunityEngineBase.Instance.PostTypes) {
      if (pt.Code) postTypeIdByCode.set(pt.Code.trim().toLowerCase(), pt.ID);
    }
    if (postTypeIdByCode.size > 0) return;
  }
  const rv = provider ? RunView.FromMetadataProvider(provider) : new RunView();
  const res = await rv.RunView<{ ID: string; Code: string }>(
    { EntityName: COMMUNITY_ENTITY_NAMES.PostTypes, Fields: ['ID', 'Code'], ResultType: 'simple', MaxRows: 50 },
    user,
  );
  for (const pt of res?.Success ? res.Results ?? [] : []) {
    if (pt.Code) postTypeIdByCode.set(pt.Code.trim().toLowerCase(), pt.ID);
  }
}

export function resolveTargetForumId(params: {
  preferredForumId?: string | null;
  entryType?: AskShareEntryType;
  allowedForumIDs: ReadonlyArray<string>;
  authorizedForums: ReadonlyArray<AuthorizedForumOption>;
  activeSpaceFilter: CommunitySpaceFilterId;
}): string | null {
  const explicit = ResolveAuthorizedForumTarget(params.preferredForumId, params.allowedForumIDs);
  if (explicit) {
    if (!params.entryType) return explicit;
    const explicitForum = params.authorizedForums.find((f) => UUIDsEqual(f.id, explicit));
    if (!explicitForum || IsForumCompatibleWithAskShareEntryType(explicitForum, params.entryType)) {
      return explicit;
    }
  }
  if (params.entryType) {
    const compatible = FilterForumsForAskShareEntryType(
      params.authorizedForums,
      params.entryType,
      params.activeSpaceFilter,
    );
    if (compatible.length > 0) {
      return ResolveAuthorizedForumTarget(compatible[0].id, params.allowedForumIDs);
    }
  }
  if (params.activeSpaceFilter !== 'all') {
    const spaceForum = params.authorizedForums.find((f) => f.spaceId === params.activeSpaceFilter);
    const spaceMatch = ResolveAuthorizedForumTarget(spaceForum?.id, params.allowedForumIDs);
    if (spaceMatch) return spaceMatch;
  }
  const defaultForumId = params.authorizedForums[0]?.id ?? params.allowedForumIDs[0];
  return ResolveAuthorizedForumTarget(defaultForumId, params.allowedForumIDs);
}

export async function createQuestionViaProvider(params: {
  title: string;
  body: string;
  targetForumId: string | null;
  postTypeIdByCode: Map<string, string>;
}): Promise<{ item: CommunityHubQACanonItem | null; message: string }> {
  const generatedId = crypto.randomUUID();
  const created: CommunityHubQACanonItem = {
    id: generatedId,
    questionPostId: generatedId,
    forumId: params.targetForumId,
    title: params.title,
    bodyMarkdown: params.body,
    epistemicStatus: 'Novel Insight',
    confidenceScore: null,
    isAccepted: false,
  };

  const provider = Metadata.Provider;
  const user: UserInfo | undefined = provider?.CurrentUser;
  if (provider && user) {
    if (!params.targetForumId) {
      return { item: null, message: 'No authorized forum is available to post a question.' };
    }
    try {
      await ensurePostTypesLoaded(params.postTypeIdByCode, user);
      const postTypeId = params.postTypeIdByCode.get('question') ?? null;
      if (!postTypeId) {
        return { item: null, message: 'PostType "question" is not configured — cannot create question.' };
      }
      const md = new Metadata();
      const post = await md.GetEntityObject<mjBizAppsCommunityForumPostEntity>(COMMUNITY_ENTITY_NAMES.ForumPosts, user);
      const gqlExecutor = ResolveCommunityGraphQLExecutor(provider);
      const qPost = gqlExecutor
        ? CreateForumQuestionPostGraphQLAdapter(gqlExecutor)
        : await md.GetEntityObject<mjBizAppsCommunityForumQuestionPostEntity>(
            COMMUNITY_ENTITY_NAMES.ForumQuestionPosts,
            user,
          );
      if (!post || !qPost) {
        return { item: null, message: 'Could not instantiate Question entities.' };
      }
      post.ForumID = params.targetForumId;
      post.AuthorUserID = user.ID;
      post.PostTypeID = postTypeId;
      post.Title = params.title;
      post.BodyMarkdown = params.body;
      post.Status = 'Published';
      const postSaved = await post.Save();
      if (!postSaved) {
        const reason = post.LatestResult?.CompleteMessage?.trim() || post.LatestResult?.Message?.trim();
        return {
          item: null,
          message: reason ? `Failed to save question: ${reason}` : 'Failed to save Forum Post for question.',
        };
      }
      qPost.ID = post.ID;
      const qSaved = await qPost.Save();
      if (!qSaved) {
        const qReason = qPost.LatestResult?.CompleteMessage?.trim() || qPost.LatestResult?.Message?.trim();
        await post.Delete().catch(() => false);
        return {
          item: null,
          message: qReason
            ? `Failed to save Question subtype: ${qReason} — rolled back base post.`
            : 'Failed to save Forum Question Post subtype — rolled back base post.',
        };
      }
      created.id = post.ID;
      created.questionPostId = post.ID;
    } catch (err) {
      return { item: null, message: err instanceof Error ? err.message : 'Failed to post question.' };
    }
  }

  return {
    item: created,
    message: `Posted question "${created.title}". Submit an answer below for Epistemic grading.`,
  };
}

export async function submitAnswerViaProvider(params: {
  target: CommunityHubQACanonItem;
  body: string;
  targetForumId: string | null;
  postTypeIdByCode: Map<string, string>;
}): Promise<{ item: CommunityHubQACanonItem | null; message: string }> {
  const targetQuestionId = params.target.questionPostId ?? params.target.id;
  const generatedId = crypto.randomUUID();
  const newAnswer: CommunityHubQACanonItem = {
    id: generatedId,
    questionPostId: targetQuestionId,
    forumId: params.targetForumId,
    title: `Re: ${params.target.title}`,
    bodyMarkdown: params.body,
    epistemicStatus: 'Novel Insight',
    confidenceScore: null,
    isAccepted: false,
  };

  const provider = Metadata.Provider;
  const user: UserInfo | undefined = provider?.CurrentUser;
  if (provider && user) {
    if (!params.targetForumId) {
      return { item: null, message: 'No authorized forum is available to submit an answer.' };
    }
    try {
      await ensurePostTypesLoaded(params.postTypeIdByCode, user);
      const postTypeId = params.postTypeIdByCode.get('answer') ?? null;
      if (!postTypeId) {
        return { item: null, message: 'PostType "answer" is not configured — cannot save answer.' };
      }
      const md = new Metadata();
      const post = await md.GetEntityObject<mjBizAppsCommunityForumPostEntity>(COMMUNITY_ENTITY_NAMES.ForumPosts, user);
      const aPost = await md.GetEntityObject<mjBizAppsCommunityForumAnswerPostEntity>(
        COMMUNITY_ENTITY_NAMES.ForumAnswerPosts,
        user,
      );
      if (!post || !aPost) {
        return { item: null, message: 'Could not instantiate Answer entities.' };
      }
      post.ForumID = params.targetForumId;
      post.AuthorUserID = user.ID;
      post.PostTypeID = postTypeId;
      post.RootPostID = targetQuestionId;
      post.ParentPostID = targetQuestionId;
      post.Title = newAnswer.title;
      post.BodyMarkdown = params.body;
      post.Status = 'Published';
      const postSaved = await post.Save();
      if (!postSaved) {
        return { item: null, message: 'Failed to save Forum Post for answer.' };
      }
      aPost.ID = post.ID;
      aPost.QuestionPostID = targetQuestionId;
      aPost.AIEpistemicStatus = 'Novel Insight';
      aPost.IsAcceptedByAuthor = false;
      const aSaved = await aPost.Save();
      if (!aSaved) {
        await post.Delete().catch(() => false);
        return { item: null, message: 'Failed to save Forum Answer Post subtype — rolled back base post.' };
      }
      newAnswer.id = post.ID;
    } catch (err) {
      return { item: null, message: err instanceof Error ? err.message : 'Failed to submit answer.' };
    }
  }

  return { item: newAnswer, message: 'Answer submitted for Epistemic grading.' };
}

export async function saveCoAuthoringDocumentViaProvider(
  doc: CommunityHubLivingDocItem,
  markdownToSave: string,
): Promise<{ success: boolean; message: string }> {
  const provider = Metadata.Provider;
  const user: UserInfo | undefined = provider?.CurrentUser;
  if (provider && user) {
    try {
      const post = await new Metadata().GetEntityObject<mjBizAppsCommunityForumPostEntity>(
        COMMUNITY_ENTITY_NAMES.ForumPosts,
        CompositeKey.FromID(AssertValidUUID(doc.id, 'livingDocId')),
        user,
      );
      if (!post) {
        return { success: false, message: `Could not find document "${doc.title}" to save revision.` };
      }
      post.BodyMarkdown = markdownToSave;
      if (!(await post.Save())) {
        return { success: false, message: `Failed saving co-authored revision for "${doc.title}".` };
      }
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Failed saving co-authored revision.' };
    }
  }
  return { success: true, message: `Saved co-authored revision for "${doc.title}".` };
}

export function computeIdeaNextVoteDeltaCost(
  idea: CommunityHubIdeaItem,
  mode: IdeationAllocationMode,
): number {
  if (mode === 'Quadratic') {
    const currentVotes = Math.floor(Math.sqrt(Math.max(0, idea.myPointsAllocated)));
    const nextPoints = (currentVotes + 1) * (currentVotes + 1);
    return Math.max(1, nextPoints - idea.myPointsAllocated);
  }
  return 5;
}

export function canStepIdeaVote(params: {
  idea: CommunityHubIdeaItem;
  deltaVotes: 1 | -1;
  ideationLoadFailed: boolean;
  remainingWalletPoints: number;
  activeCampaign: CommunityHubCampaign;
}): boolean {
  if (params.ideationLoadFailed) return false;
  if (params.deltaVotes < 0) return params.idea.myPointsAllocated > 0;
  const deltaCost = computeIdeaNextVoteDeltaCost(params.idea, params.activeCampaign.allocationMode);
  const nextPoints = params.idea.myPointsAllocated + deltaCost;
  if (deltaCost > params.remainingWalletPoints) return false;
  if (params.activeCampaign.maxPointsPerIdea != null && nextPoints > params.activeCampaign.maxPointsPerIdea) {
    return false;
  }
  return nextPoints <= params.activeCampaign.budgetPoints;
}

export function computeSteppedIdeaAllocation(params: {
  idea: CommunityHubIdeaItem;
  deltaVotes: 1 | -1;
  remainingWalletPoints: number;
  activeCampaign: CommunityHubCampaign;
}): { clampedPoints: number; effectiveVotes: number } {
  let nextPoints: number;
  if (params.activeCampaign.allocationMode === 'Quadratic') {
    const currentVotes =
      params.deltaVotes > 0
        ? Math.floor(Math.sqrt(Math.max(0, params.idea.myPointsAllocated)))
        : Math.ceil(Math.sqrt(Math.max(0, params.idea.myPointsAllocated)));
    const nextVotes = Math.max(0, currentVotes + params.deltaVotes);
    nextPoints = nextVotes * nextVotes;
  } else {
    nextPoints = Math.max(0, params.idea.myPointsAllocated + params.deltaVotes * 5);
  }

  const maxAllowed = Math.min(
    params.idea.myPointsAllocated + params.remainingWalletPoints,
    params.activeCampaign.maxPointsPerIdea ?? params.activeCampaign.budgetPoints,
    params.activeCampaign.budgetPoints,
  );
  const clampedPoints = Math.max(0, Math.min(nextPoints, maxAllowed));
  const effectiveVotes = ComputeQuadraticEffectiveVotes(clampedPoints, params.activeCampaign.allocationMode);
  return { clampedPoints, effectiveVotes };
}

export function upsertLocalUserAllocation(
  allocations: IdeaAllocationAggregateRow[],
  ideaId: string,
  pointsAllocated: number,
  quadraticVotes: number,
): void {
  const idx = allocations.findIndex((a) => UUIDsEqual(a.IdeaPostID, ideaId));
  if (idx >= 0) {
    allocations[idx] = { ...allocations[idx], PointsAllocated: pointsAllocated, QuadraticVotes: quadraticVotes };
  } else {
    allocations.push({ ID: `local-${ideaId}`, IdeaPostID: ideaId, PointsAllocated: pointsAllocated, QuadraticVotes: quadraticVotes });
  }
}
