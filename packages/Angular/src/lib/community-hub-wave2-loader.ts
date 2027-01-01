import { type RunView, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { AssertValidUUID } from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import { MapArtifactModalityToPostTypeCode } from './community-artifact-viewer.ts';
import type { LivingDocTypeRef } from './community-hub-state-mapper.ts';
import {
  LoadAllPaginatedBatches,
  LoadAllPaginatedRows,
  type PaginatedBatchQuerySpec,
  type PaginatedLoadResult,
} from './community-hub-ideation.ts';
import type {
  AnswerPostRow,
  ArtifactSubtypeRow,
  CommunityHubCampaign,
  CommunityHubFeedPost,
  ForumPostRow,
  IdeaCampaignRow,
  IdeaPostRow,
  InteractiveSubtypeRow,
  SubtypeIdRow,
} from './community-hub-models.ts';
import {
  DEFAULT_CAMPAIGN_BUDGET_POINTS,
  NormalizeCampaignBudget,
} from './community-hub-workbench.ts';

export type ScopedPostRow = ForumPostRow & { RootPostID?: string | null };
export type AnswerWithTitleRow = AnswerPostRow & { Title: string | null };
type Wave2Row =
  | AnswerWithTitleRow
  | IdeaPostRow
  | ForumPostRow
  | IdeaCampaignRow
  | SubtypeIdRow
  | ArtifactSubtypeRow
  | InteractiveSubtypeRow;

export function buildUuidInClause(ids: ReadonlyArray<string>, label: string): string {
  return ids.map((id) => `'${AssertValidUUID(id, label)}'`).join(',');
}

export async function loadScopedSpacePosts(params: {
  rv: RunView;
  user: UserInfo;
  scopedForumInList: string | null;
  isStale: () => boolean;
}): Promise<{
  stale: boolean;
  spacePostById: Map<string, ScopedPostRow>;
  spacePostInList: string | null;
}> {
  const spacePostById = new Map<string, ScopedPostRow>();
  if (!params.scopedForumInList) {
    return { stale: false, spacePostById, spacePostInList: null };
  }
  const spacePostsRes = await LoadAllPaginatedRows<ScopedPostRow>({
    runView: params.rv,
    entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
    extraFilter: `Status = 'Published' AND ForumID IN (${params.scopedForumInList})`,
    fields: [
      'ID', 'ForumID', 'RootPostID', 'Title', 'BodyMarkdown',
      'Status', 'AuthorUserID', 'ReplyCount', 'ReactionScore', 'PromotedToSpaceID',
    ],
    user: params.user,
  });
  if (params.isStale()) {
    return { stale: true, spacePostById, spacePostInList: null };
  }
  if (!spacePostsRes.success) {
    throw new Error(spacePostsRes.errorMessage || 'Could not load forum discussions.');
  }
  for (const post of spacePostsRes.rows) {
    spacePostById.set(post.ID.toLowerCase(), post);
  }
  const spacePostInList =
    spacePostsRes.rows.length > 0
      ? buildUuidInClause(spacePostsRes.rows.map((p) => p.ID), 'spacePostId')
      : null;
  return { stale: false, spacePostById, spacePostInList };
}

export async function loadWave2SubtypesAndFeed(params: {
  rv: RunView;
  user: UserInfo;
  scopedSpaceId: string | null;
  scopedForumInList: string | null;
  spacePostById: ReadonlyMap<string, ScopedPostRow>;
  spacePostInList: string | null;
  forumNameById: ReadonlyMap<string, string>;
  authoredPostIds: Set<string>;
  isStale: () => boolean;
}): Promise<{
  stale: boolean;
  hubLoadError: string | null;
  feedPosts: CommunityHubFeedPost[];
  campaigns: CommunityHubCampaign[];
  answersResult: PaginatedLoadResult<AnswerWithTitleRow>;
  ideasResult: PaginatedLoadResult<IdeaPostRow>;
  livingDocIdsWithType: LivingDocTypeRef[];
}> {
  const { rv, user, scopedSpaceId, scopedForumInList, spacePostInList } = params;
  const subtypeScopeFilter = scopedSpaceId && spacePostInList ? `ID IN (${spacePostInList})` : '1=1';
  const loadSubtypes = !(scopedSpaceId && !spacePostInList);

  const wave2Queries: PaginatedBatchQuerySpec[] = [];
  const answersIdx = loadSubtypes ? wave2Queries.length : -1;
  if (loadSubtypes) {
    wave2Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.ForumAnswerPosts,
      extraFilter: subtypeScopeFilter,
      fields: ['ID', 'QuestionPostID', 'Title', 'AIEpistemicStatus', 'AIConfidenceScore', 'IsAcceptedByAuthor'],
    });
  }
  const ideasIdx = loadSubtypes ? wave2Queries.length : -1;
  if (loadSubtypes) {
    wave2Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.ForumIdeaPosts,
      extraFilter: subtypeScopeFilter,
      fields: ['ID', 'TotalPointsAllocated', 'EffectiveQuadraticVotes'],
    });
  }
  const feedIdx = !scopedSpaceId ? wave2Queries.length : -1;
  if (!scopedSpaceId) {
    wave2Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      extraFilter: "RootPostID IS NULL AND Status = 'Published'",
      fields: [
        'ID', 'ForumID', 'Title', 'BodyMarkdown', 'Status',
        'AuthorUserID', 'ReplyCount', 'ReactionScore', 'PromotedToSpaceID',
      ],
    });
  }
  const campaignsIdx = wave2Queries.length;
  wave2Queries.push({
    entityName: COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns,
    extraFilter: scopedForumInList ? `ID IN (${scopedForumInList})` : '1=1',
    fields: ['ID', 'AllocationMode', 'DefaultBudgetPoints', 'MaxPointsPerIdea'],
  });
  const artifactIdx = loadSubtypes ? wave2Queries.length : -1;
  const formIdx = loadSubtypes ? wave2Queries.length + 1 : -1;
  const interactiveIdx = loadSubtypes ? wave2Queries.length + 2 : -1;
  if (loadSubtypes) {
    wave2Queries.push(
      {
        entityName: COMMUNITY_ENTITY_NAMES.ForumArtifactPosts,
        extraFilter: subtypeScopeFilter,
        fields: ['ID', 'ArtifactID', 'PinnedArtifactVersionID', 'ArtifactModality', 'CollaborationMode'],
      },
      {
        entityName: COMMUNITY_ENTITY_NAMES.ForumFormPosts,
        extraFilter: subtypeScopeFilter,
        fields: ['ID'],
      },
      {
        entityName: COMMUNITY_ENTITY_NAMES.ForumInteractivePosts,
        extraFilter: subtypeScopeFilter,
        fields: ['ID', 'ComponentArtifactID', 'PinnedArtifactVersionID', 'ExperienceKind'],
      },
    );
  }

  const wave2Results = await LoadAllPaginatedBatches<Wave2Row>({ runView: rv, queries: wave2Queries, user });
  if (params.isStale()) {
    return {
      stale: true,
      hubLoadError: null,
      feedPosts: [],
      campaigns: [],
      answersResult: { success: true, rows: [] },
      ideasResult: { success: true, rows: [] },
      livingDocIdsWithType: [],
    };
  }

  const answersResult: PaginatedLoadResult<AnswerWithTitleRow> =
    answersIdx >= 0
      ? (wave2Results[answersIdx] as PaginatedLoadResult<AnswerWithTitleRow>)
      : { success: true, rows: [] };
  const ideasResult: PaginatedLoadResult<IdeaPostRow> =
    ideasIdx >= 0
      ? (wave2Results[ideasIdx] as PaginatedLoadResult<IdeaPostRow>)
      : { success: true, rows: [] };
  const feedResult: PaginatedLoadResult<ForumPostRow> = scopedSpaceId
    ? { success: true, rows: Array.from(params.spacePostById.values()).filter((p) => p.RootPostID == null) }
    : (wave2Results[feedIdx] as PaginatedLoadResult<ForumPostRow>);
  const campaignsResult = wave2Results[campaignsIdx] as PaginatedLoadResult<IdeaCampaignRow>;
  const artifactSubtypesResult: PaginatedLoadResult<ArtifactSubtypeRow> =
    artifactIdx >= 0
      ? (wave2Results[artifactIdx] as PaginatedLoadResult<ArtifactSubtypeRow>)
      : { success: true, rows: [] };
  const formSubtypesResult: PaginatedLoadResult<SubtypeIdRow> =
    formIdx >= 0
      ? (wave2Results[formIdx] as PaginatedLoadResult<SubtypeIdRow>)
      : { success: true, rows: [] };
  const interactiveSubtypesResult: PaginatedLoadResult<InteractiveSubtypeRow> =
    interactiveIdx >= 0
      ? (wave2Results[interactiveIdx] as PaginatedLoadResult<InteractiveSubtypeRow>)
      : { success: true, rows: [] };

  const hubLoadError = !feedResult.success
    ? feedResult.errorMessage || 'Failed to load Community Hub feed posts.'
    : null;

  const feedPosts: CommunityHubFeedPost[] =
    feedResult.success && feedResult.rows.length > 0
      ? feedResult.rows.map((p) => {
          if (p.AuthorUserID && UUIDsEqual(p.AuthorUserID, user.ID)) {
            params.authoredPostIds.add(p.ID.toLowerCase());
          }
          return {
            id: p.ID,
            forumId: p.ForumID,
            title: p.Title ?? 'Untitled Thread',
            bodyMarkdown: p.BodyMarkdown ?? '',
            status: p.Status,
            authorName: p.AuthorUserID && UUIDsEqual(p.AuthorUserID, user.ID) ? user.Name : 'Community Member',
            authorRole: 'Member',
            replyCount: p.ReplyCount ?? 0,
            reactionScore: p.ReactionScore ?? 0,
            promotedToSpaceId: p.PromotedToSpaceID ?? null,
          };
        })
      : [];

  const campaigns: CommunityHubCampaign[] =
    campaignsResult.success && campaignsResult.rows.length > 0
      ? campaignsResult.rows.map((c) => ({
          id: c.ID,
          name: params.forumNameById.get(c.ID.toLowerCase()) ?? `Campaign ${c.ID.slice(0, 6)}`,
          allocationMode: c.AllocationMode,
          budgetPoints: NormalizeCampaignBudget(c.DefaultBudgetPoints, DEFAULT_CAMPAIGN_BUDGET_POINTS),
          maxPointsPerIdea: c.MaxPointsPerIdea,
        }))
      : [];

  const livingDocIdsWithType: LivingDocTypeRef[] = [
    ...(artifactSubtypesResult.success ? artifactSubtypesResult.rows : []).map((r) => ({
      id: r.ID,
      postTypeCode: MapArtifactModalityToPostTypeCode(r.ArtifactModality),
      artifactId: r.ArtifactID ?? null,
      pinnedArtifactVersionId: r.PinnedArtifactVersionID ?? null,
      artifactModality: r.ArtifactModality ?? 'Document',
      collaborationMode: r.CollaborationMode ?? 'Suggest',
      isArtifactPost: true,
    })),
    ...(formSubtypesResult.success ? formSubtypesResult.rows : []).map((r) => ({
      id: r.ID,
      postTypeCode: 'collaborative-sheet' as const,
    })),
    ...(interactiveSubtypesResult.success ? interactiveSubtypesResult.rows : []).map((r) => ({
      id: r.ID,
      postTypeCode: 'interactive-experience' as const,
      experienceKind: r.ExperienceKind,
      artifactId: r.ComponentArtifactID ?? null,
      pinnedArtifactVersionId: r.PinnedArtifactVersionID ?? null,
      isArtifactPost: Boolean(r.ComponentArtifactID),
    })),
  ];

  return {
    stale: false,
    hubLoadError,
    feedPosts,
    campaigns,
    answersResult,
    ideasResult,
    livingDocIdsWithType,
  };
}
