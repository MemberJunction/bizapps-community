import {
  RunView,
  type IMetadataProvider,
  type RunViewParams,
  type RunViewResult,
  type UserInfo,
} from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { AssertValidUUID } from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityCommunityMemberProfileEntity,
  type mjBizAppsCommunityCommunitySpaceEntity,
  type mjBizAppsCommunityForumAnswerPostEntity,
  type mjBizAppsCommunityForumArtifactPostEntity,
  type mjBizAppsCommunityForumEntity,
  type mjBizAppsCommunityForumIdeaAllocationEntity,
  type mjBizAppsCommunityForumIdeaCampaignEntity,
  type mjBizAppsCommunityForumIdeaPostEntity,
  type mjBizAppsCommunityForumInteractivePostEntity,
  type mjBizAppsCommunityForumPostEntity,
  type mjBizAppsCommunityForumPostFlagEntity,
  type mjBizAppsCommunityForumQuestionPostEntity,
} from '@mj-biz-apps/community-entities';
import type { CommunityCommonsItem } from '../community-hub-commons.ts';
import {
  ComputeIdeationWalletSummary,
  ComputeQaCanonStats,
  NormalizeCampaignBudget,
  type IdeationIdeaInput,
  type IdeationWalletSummary,
  type LivingDocItemInput,
  type QaCanonItemInput,
  type QaCanonStats,
} from '../community-hub-workbench.ts';
import { StripMarkdownToPlainText } from '../community-markdown.ts';

export const DEFAULT_WIDGET_MAX_ITEMS = 8;

type ForumRow = Pick<mjBizAppsCommunityForumEntity, 'ID' | 'SpaceID' | 'Name' | 'Status'>;
type PostRow = Pick<
  mjBizAppsCommunityForumPostEntity,
  | 'ID'
  | 'ForumID'
  | 'Title'
  | 'BodyMarkdown'
  | 'SummaryMarkdown'
  | 'Status'
  | 'ReplyCount'
  | 'ReactionScore'
  | 'ViewCount'
  | 'IsPinned'
  | 'IsFeatured'
  | 'LastActivityAt'
  | 'RootPostID'
>;
type QuestionRow = Pick<mjBizAppsCommunityForumQuestionPostEntity, 'ID' | 'AcceptedAnswerPostID'>;
type AnswerRow = Pick<
  mjBizAppsCommunityForumAnswerPostEntity,
  'ID' | 'QuestionPostID' | 'IsAcceptedByAuthor' | 'IsVerifiedByModerator' | 'AIEpistemicStatus' | 'AIConfidenceScore'
>;
type IdeaCampaignRow = Pick<
  mjBizAppsCommunityForumIdeaCampaignEntity,
  'ID' | 'DefaultBudgetPoints' | 'AllocationMode' | 'MaxPointsPerIdea'
>;
type IdeaPostRow = Pick<
  mjBizAppsCommunityForumIdeaPostEntity,
  'ID' | 'IdeaStatus' | 'TotalPointsAllocated' | 'EffectiveQuadraticVotes' | 'UniqueBackerCount'
>;
type IdeaAllocationRow = Pick<
  mjBizAppsCommunityForumIdeaAllocationEntity,
  'ID' | 'IdeaPostID' | 'PointsAllocated' | 'QuadraticVotes'
>;
type ArtifactPostRow = Pick<
  mjBizAppsCommunityForumArtifactPostEntity,
  'ID' | 'ArtifactID' | 'PinnedArtifactVersionID' | 'ArtifactModality' | 'CollaborationMode'
>;
type InteractivePostRow = Pick<
  mjBizAppsCommunityForumInteractivePostEntity,
  'ID' | 'ComponentArtifactID' | 'PinnedArtifactVersionID' | 'ExperienceKind' | 'PlayCount'
>;
type SpaceRow = Pick<
  mjBizAppsCommunityCommunitySpaceEntity,
  'ID' | 'Slug' | 'DefaultDigestCadence' | 'AskFirstEnabled'
>;
type MemberProfileRow = Pick<mjBizAppsCommunityCommunityMemberProfileEntity, 'ID' | 'SpaceID' | 'DigestCadence'>;
type FlagRow = Pick<
  mjBizAppsCommunityForumPostFlagEntity,
  'ID' | 'PostID' | 'ReasonCategory' | 'ReasonDetails' | 'Status' | '__mj_CreatedAt'
>;

export interface CommunityWidgetLoadOptions {
  spaceId?: string | null;
  forumId?: string | null;
  campaignId?: string | null;
  maxItems?: number | null;
}

export interface AskFirstWidgetData {
  allowedForumIDs: string[];
  candidateItems: CommunityCommonsItem[];
}

export interface KnowledgeStreamWidgetItem {
  id: string;
  forumId: string;
  forumName: string;
  title: string;
  excerpt: string;
  replyCount: number;
  reactionScore: number;
  viewCount: number;
  isPinned: boolean;
  isFeatured: boolean;
  lastActivityLabel: string;
}

export interface KnowledgeStreamWidgetData {
  items: KnowledgeStreamWidgetItem[];
  totalAccessibleForums: number;
}

export interface QaCanonWidgetData {
  items: QaCanonItemInput[];
  stats: QaCanonStats;
}

export interface IdeationCampaignOption {
  id: string;
  name: string;
  budgetPoints: number;
  allocationMode: IdeaCampaignRow['AllocationMode'];
}

export interface IdeationWalletWidgetData {
  campaigns: IdeationCampaignOption[];
  activeCampaign: IdeationCampaignOption | null;
  ideas: IdeationIdeaInput[];
  summary: IdeationWalletSummary;
}

export interface LivingDocsWidgetItem extends LivingDocItemInput {
  playCount: number | null;
  excerpt: string;
}

export interface LivingDocsWidgetData {
  items: LivingDocsWidgetItem[];
}

export interface DigestHighlightItem {
  id: string;
  title: string;
  forumName: string;
  reactionScore: number;
  replyCount: number;
  isFeatured: boolean;
}

export interface CommunityDigestWidgetData {
  spaceName: string;
  allowedForumIDs: string[];
  digestCadence: string;
  highlights: DigestHighlightItem[];
}

export interface CommunityPulseWidgetData {
  activeForumCount: number;
  publishedPostCount: number;
  unansweredQuestionCount: number;
  activeCampaignCount: number;
  openFlagCount: number | null;
}

export interface ModerationQueueItem {
  flagId: string;
  postId: string;
  postTitle: string;
  reasonCategory: FlagRow['ReasonCategory'];
  reasonDetails: string | null;
  createdLabel: string;
}

export interface ModerationQueueWidgetData {
  canModerate: boolean;
  items: ModerationQueueItem[];
}

/** Checks `EntityInfo.GetUserPermisions(user)?.CanRead` before querying optional/restricted entities. */
export function CanReadCommunityEntity(
  provider: IMetadataProvider,
  entityName: string,
  user: UserInfo,
): boolean {
  if (typeof provider.EntityByName !== 'function') {
    return true;
  }
  const info = provider.EntityByName(entityName);
  if (!info) {
    return false;
  }
  if (typeof info.GetUserPermisions !== 'function') {
    return true;
  }
  return info.GetUserPermisions(user)?.CanRead === true;
}

/** Validates every UUID before interpolating into an `ID IN (...)` SQL filter. */
export function BuildValidatedUuidInClause(ids: ReadonlyArray<string>, label: string): string {
  const unique = Array.from(new Set(ids.map((id) => AssertValidUUID(id, label))));
  return unique.map((id) => `'${id}'`).join(',');
}

/** Produces a concise plain-text excerpt with Markdown formatting stripped. */
export function BuildWidgetExcerpt(markdown: string | null | undefined, maxLength = 140): string {
  const plain = StripMarkdownToPlainText(markdown);
  if (!plain) {
    return '';
  }
  return plain.length > maxLength ? `${plain.slice(0, maxLength).trimEnd()}...` : plain;
}

/** Formats a date or ISO timestamp as a short readable label. */
export function FormatWidgetDate(value: Date | string | null | undefined): string {
  if (!value) {
    return '';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function clampMaxItems(value: number | null | undefined, fallback = DEFAULT_WIDGET_MAX_ITEMS): number {
  if (typeof value === 'number' && Number.isFinite(value) && Math.trunc(value) >= 1) {
    return Math.min(Math.trunc(value), 50);
  }
  return fallback;
}

function getRunView(provider: IMetadataProvider): RunView {
  return RunView.FromMetadataProvider(provider);
}

function requireUser(provider: IMetadataProvider, user?: UserInfo): UserInfo {
  const resolved = user ?? provider.CurrentUser;
  if (!resolved?.ID) {
    throw new Error('Sign in to load this widget.');
  }
  AssertValidUUID(resolved.ID, 'user.ID');
  return resolved;
}

function buildForumFilter(options: CommunityWidgetLoadOptions): string {
  const clauses = ["Status = 'Active'"];
  if (options.forumId) {
    clauses.push(`ID = '${AssertValidUUID(options.forumId, 'forumId')}'`);
  } else if (options.spaceId) {
    clauses.push(`SpaceID = '${AssertValidUUID(options.spaceId, 'spaceId')}'`);
  }
  return clauses.join(' AND ');
}

function assertBatchSuccess<TRow extends object>(
  results: RunViewResult<TRow>[],
  index: number,
  label: string,
): TRow[] {
  const res = results[index];
  if (!res?.Success) {
    throw new Error(res?.ErrorMessage || `Could not load ${label}.`);
  }
  return res.Results ?? [];
}

async function runSimpleBatch<TRow extends object>(
  provider: IMetadataProvider,
  user: UserInfo,
  queries: RunViewParams[],
): Promise<RunViewResult<TRow>[]> {
  return getRunView(provider).RunViews<TRow>(
    queries.map((q) => ({ ...q, ResultType: 'simple' })),
    user,
  );
}

async function loadAccessibleForums(
  provider: IMetadataProvider,
  user: UserInfo,
  options: CommunityWidgetLoadOptions,
): Promise<ForumRow[]> {
  const res = await runSimpleBatch<ForumRow>(provider, user, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.Forums,
      ExtraFilter: buildForumFilter(options),
      Fields: ['ID', 'SpaceID', 'Name', 'Status'],
      OrderBy: 'Sequence ASC, Name ASC',
      MaxRows: 200,
    },
  ]);
  return assertBatchSuccess(res, 0, 'forums');
}

function buildForumMap(forums: ReadonlyArray<ForumRow>): Map<string, ForumRow> {
  return new Map(forums.map((f) => [f.ID.toLowerCase(), f]));
}

/** Loads candidate verified Q&A items + scoped forum IDs for `AskFirstDeflectionDashboardWidgetComponent`. */
export async function LoadAskFirstWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<AskFirstWidgetData> {
  const activeUser = requireUser(provider, user);
  const forums = await loadAccessibleForums(provider, activeUser, options);
  if (forums.length === 0) {
    return { allowedForumIDs: [], candidateItems: [] };
  }
  const forumMap = buildForumMap(forums);
  const forumIn = BuildValidatedUuidInClause(forums.map((f) => f.ID), 'forumId');

  const postRes = await runSimpleBatch<PostRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `Status IN ('Published', 'Answered', 'Resolved') AND RootPostID IS NULL AND ForumID IN (${forumIn})`,
      Fields: [
        'ID',
        'ForumID',
        'Title',
        'BodyMarkdown',
        'SummaryMarkdown',
        'Status',
        'ReplyCount',
        'ReactionScore',
        'ViewCount',
        'IsPinned',
        'IsFeatured',
        'LastActivityAt',
        'RootPostID',
      ],
      OrderBy: 'ReactionScore DESC, LastActivityAt DESC',
      MaxRows: 50,
    },
  ]);
  const posts = assertBatchSuccess(postRes, 0, 'community posts');
  if (posts.length === 0) {
    return { allowedForumIDs: forums.map((f) => f.ID), candidateItems: [] };
  }

  const candidateItems: CommunityCommonsItem[] = posts.map((post) => {
    const forum = forumMap.get(post.ForumID.toLowerCase());
    const body = post.SummaryMarkdown || post.BodyMarkdown || '';
    return {
      id: post.ID,
      title: post.Title?.trim() || 'Community Post',
      excerpt: BuildWidgetExcerpt(body),
      bodyMarkdown: body,
      spaceId: forum?.SpaceID ?? 'all',
      spaceLabel: forum?.Name ?? 'Community',
      streamType: 'verified-qa',
      entryTypeLabel: 'Community Post',
      statusBadge: post.Status,
      statusTone: post.Status === 'Answered' || post.Status === 'Resolved' ? 'success' : 'brand',
      epistemicStatus: null,
      confidenceScore: null,
      authorName: '',
      authorRole: '',
      authorInitials: '',
      timestampLabel: FormatWidgetDate(post.LastActivityAt),
      tags: [],
      upvoteCount: post.ReactionScore ?? 0,
      upvotedByMe: false,
      replyCount: post.ReplyCount ?? 0,
      replies: [],
      graduatedToDeliverable: false,
      deliverableTitle: null,
      sourceTab: 'knowledge-stream',
      sourcePostId: post.ID,
      forumId: post.ForumID,
    };
  });

  return {
    allowedForumIDs: forums.map((f) => f.ID),
    candidateItems,
  };
}

/** Loads recent published root posts across accessible forums for `KnowledgeStreamDashboardWidgetComponent`. */
export async function LoadKnowledgeStreamWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<KnowledgeStreamWidgetData> {
  const activeUser = requireUser(provider, user);
  const maxItems = clampMaxItems(options.maxItems, 10);
  const forums = await loadAccessibleForums(provider, activeUser, options);
  if (forums.length === 0) {
    return { items: [], totalAccessibleForums: 0 };
  }
  const forumMap = buildForumMap(forums);
  const forumIn = BuildValidatedUuidInClause(forums.map((f) => f.ID), 'forumId');

  const res = await runSimpleBatch<PostRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `Status IN ('Published', 'Answered', 'Resolved') AND RootPostID IS NULL AND ForumID IN (${forumIn})`,
      Fields: [
        'ID',
        'ForumID',
        'Title',
        'BodyMarkdown',
        'SummaryMarkdown',
        'Status',
        'ReplyCount',
        'ReactionScore',
        'ViewCount',
        'IsPinned',
        'IsFeatured',
        'LastActivityAt',
        'RootPostID',
      ],
      OrderBy: 'IsPinned DESC, LastActivityAt DESC',
      MaxRows: maxItems,
    },
  ]);
  const posts = assertBatchSuccess(res, 0, 'knowledge stream posts');
  const items: KnowledgeStreamWidgetItem[] = posts.map((post) => ({
    id: post.ID,
    forumId: post.ForumID,
    forumName: forumMap.get(post.ForumID.toLowerCase())?.Name ?? 'Community',
    title: post.Title?.trim() || 'Untitled Discussion',
    excerpt: BuildWidgetExcerpt(post.SummaryMarkdown || post.BodyMarkdown, 140),
    replyCount: post.ReplyCount ?? 0,
    reactionScore: post.ReactionScore ?? 0,
    viewCount: post.ViewCount ?? 0,
    isPinned: Boolean(post.IsPinned),
    isFeatured: Boolean(post.IsFeatured),
    lastActivityLabel: FormatWidgetDate(post.LastActivityAt),
  }));

  return { items, totalAccessibleForums: forums.length };
}

/** Loads Q&A Canon answers and epistemic metrics for `QaCanonDashboardWidgetComponent`. */
export async function LoadQaCanonWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<QaCanonWidgetData> {
  const activeUser = requireUser(provider, user);
  const maxItems = clampMaxItems(options.maxItems, 12);
  const forums = await loadAccessibleForums(provider, activeUser, options);
  if (forums.length === 0) {
    return { items: [], stats: ComputeQaCanonStats([]) };
  }
  const forumIn = BuildValidatedUuidInClause(forums.map((f) => f.ID), 'forumId');

  // Step 1 (RLS-safe): fetch accessible published posts first, then narrow ForumAnswerPosts by ID IN (...)
  const postRes = await runSimpleBatch<PostRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `Status IN ('Published', 'Answered', 'Resolved') AND ForumID IN (${forumIn})`,
      Fields: ['ID', 'ForumID', 'Title', 'BodyMarkdown', 'SummaryMarkdown', 'Status'],
      MaxRows: 200,
    },
  ]);
  const posts = assertBatchSuccess(postRes, 0, 'Q&A posts');
  if (posts.length === 0) {
    return { items: [], stats: ComputeQaCanonStats([]) };
  }
  const postById = new Map(posts.map((p) => [p.ID.toLowerCase(), p]));
  const postIn = BuildValidatedUuidInClause(posts.map((p) => p.ID), 'postId');

  const answerRes = await runSimpleBatch<AnswerRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumAnswerPosts,
      ExtraFilter: `ID IN (${postIn})`,
      Fields: [
        'ID',
        'QuestionPostID',
        'IsAcceptedByAuthor',
        'IsVerifiedByModerator',
        'AIEpistemicStatus',
        'AIConfidenceScore',
      ],
      MaxRows: maxItems,
    },
  ]);
  const answers = assertBatchSuccess(answerRes, 0, 'Q&A canon answers');

  const items: QaCanonItemInput[] = answers.map((ans) => {
    const answerPost = postById.get(ans.ID.toLowerCase());
    const questionPost = ans.QuestionPostID ? postById.get(ans.QuestionPostID.toLowerCase()) : undefined;
    return {
      id: ans.ID,
      questionPostId: ans.QuestionPostID ?? null,
      title: questionPost?.Title?.trim() || answerPost?.Title?.trim() || 'Community Answer',
      bodyMarkdown: answerPost?.BodyMarkdown ?? '',
      epistemicStatus: ans.AIEpistemicStatus ?? null,
      confidenceScore: ans.AIConfidenceScore ?? null,
      isAccepted: Boolean(ans.IsAcceptedByAuthor || ans.IsVerifiedByModerator),
    };
  });

  return { items, stats: ComputeQaCanonStats(items) };
}

/** Loads ideation campaigns, personal wallet budget, and top ideas for `IdeationWalletDashboardWidgetComponent`. */
export async function LoadIdeationWalletWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<IdeationWalletWidgetData> {
  const activeUser = requireUser(provider, user);
  const maxItems = clampMaxItems(options.maxItems, 6);
  const forums = await loadAccessibleForums(provider, activeUser, options);
  if (forums.length === 0) {
    return {
      campaigns: [],
      activeCampaign: null,
      ideas: [],
      summary: ComputeIdeationWalletSummary([], NormalizeCampaignBudget(null)),
    };
  }
  const forumById = buildForumMap(forums);
  const forumIn = BuildValidatedUuidInClause(forums.map((f) => f.ID), 'forumId');

  const campaignRes = await runSimpleBatch<IdeaCampaignRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns,
      ExtraFilter: `ID IN (${forumIn})`,
      Fields: ['ID', 'DefaultBudgetPoints', 'AllocationMode', 'MaxPointsPerIdea'],
      MaxRows: 50,
    },
  ]);
  const campaignRows = assertBatchSuccess(campaignRes, 0, 'idea campaigns');
  if (campaignRows.length === 0) {
    return {
      campaigns: [],
      activeCampaign: null,
      ideas: [],
      summary: ComputeIdeationWalletSummary([], NormalizeCampaignBudget(null)),
    };
  }

  const campaigns: IdeationCampaignOption[] = campaignRows.map((c) => ({
    id: c.ID,
    name: forumById.get(c.ID.toLowerCase())?.Name ?? 'Idea Campaign',
    budgetPoints: NormalizeCampaignBudget(c.DefaultBudgetPoints),
    allocationMode: c.AllocationMode,
  }));

  const requestedId = options.campaignId ? AssertValidUUID(options.campaignId, 'campaignId') : null;
  const activeCampaign =
    (requestedId ? campaigns.find((c) => UUIDsEqual(c.id, requestedId)) : undefined) ?? campaigns[0];

  const postRes = await runSimpleBatch<PostRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `ForumID = '${AssertValidUUID(activeCampaign.id, 'campaignId')}' AND Status = 'Published' AND RootPostID IS NULL`,
      Fields: ['ID', 'ForumID', 'Title', 'BodyMarkdown', 'SummaryMarkdown'],
      MaxRows: 200,
    },
  ]);
  const posts = assertBatchSuccess(postRes, 0, 'campaign idea posts');
  if (posts.length === 0) {
    return {
      campaigns,
      activeCampaign,
      ideas: [],
      summary: ComputeIdeationWalletSummary([], activeCampaign.budgetPoints),
    };
  }

  const postById = new Map(posts.map((p) => [p.ID.toLowerCase(), p]));
  const postIn = BuildValidatedUuidInClause(posts.map((p) => p.ID), 'ideaPostId');

  const wave2 = await runSimpleBatch<IdeaPostRow | IdeaAllocationRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumIdeaPosts,
      ExtraFilter: `ID IN (${postIn})`,
      Fields: ['ID', 'IdeaStatus', 'TotalPointsAllocated', 'EffectiveQuadraticVotes', 'UniqueBackerCount'],
      OrderBy: 'EffectiveQuadraticVotes DESC, TotalPointsAllocated DESC',
      MaxRows: maxItems,
    },
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
      ExtraFilter: `UserID = '${AssertValidUUID(activeUser.ID, 'user.ID')}' AND IdeaPostID IN (${postIn})`,
      Fields: ['ID', 'IdeaPostID', 'PointsAllocated', 'QuadraticVotes'],
      MaxRows: 200,
    },
  ]);

  const ideaRows = assertBatchSuccess(wave2, 0, 'idea posts') as IdeaPostRow[];
  const allocRows = assertBatchSuccess(wave2, 1, 'idea allocations') as IdeaAllocationRow[];
  const allocByIdeaId = new Map(allocRows.map((a) => [a.IdeaPostID.toLowerCase(), a]));

  const ideas: IdeationIdeaInput[] = ideaRows.map((idea) => {
    const post = postById.get(idea.ID.toLowerCase());
    const mine = allocByIdeaId.get(idea.ID.toLowerCase());
    return {
      id: idea.ID,
      campaignId: activeCampaign.id,
      title: post?.Title?.trim() || 'Idea Proposal',
      summary: BuildWidgetExcerpt(post?.SummaryMarkdown || post?.BodyMarkdown, 120),
      totalPointsAllocated: idea.TotalPointsAllocated ?? 0,
      effectiveQuadraticVotes: idea.EffectiveQuadraticVotes ?? 0,
      myPointsAllocated: mine?.PointsAllocated ?? 0,
      myEffectiveVotes: mine?.QuadraticVotes ?? 0,
    };
  });

  const allCampaignIdeasForSummary: IdeationIdeaInput[] = posts.map((post) => {
    const mine = allocByIdeaId.get(post.ID.toLowerCase());
    return {
      id: post.ID,
      campaignId: activeCampaign.id,
      title: post.Title?.trim() || 'Idea Proposal',
      summary: '',
      totalPointsAllocated: 0,
      effectiveQuadraticVotes: 0,
      myPointsAllocated: mine?.PointsAllocated ?? 0,
      myEffectiveVotes: mine?.QuadraticVotes ?? 0,
    };
  });

  return {
    campaigns,
    activeCampaign,
    ideas,
    summary: ComputeIdeationWalletSummary(allCampaignIdeasForSummary, activeCampaign.budgetPoints),
  };
}

/** Loads living artifacts and interactive mini-apps for `LivingDocsDashboardWidgetComponent`. */
export async function LoadLivingDocsWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<LivingDocsWidgetData> {
  const activeUser = requireUser(provider, user);
  const maxItems = clampMaxItems(options.maxItems, 8);
  const forums = await loadAccessibleForums(provider, activeUser, options);
  if (forums.length === 0) {
    return { items: [] };
  }
  const forumIn = BuildValidatedUuidInClause(forums.map((f) => f.ID), 'forumId');

  const postRes = await runSimpleBatch<PostRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `Status = 'Published' AND ForumID IN (${forumIn})`,
      Fields: ['ID', 'Title', 'BodyMarkdown', 'SummaryMarkdown'],
      MaxRows: 200,
    },
  ]);
  const posts = assertBatchSuccess(postRes, 0, 'living doc posts');
  if (posts.length === 0) {
    return { items: [] };
  }
  const postById = new Map(posts.map((p) => [p.ID.toLowerCase(), p]));
  const postIn = BuildValidatedUuidInClause(posts.map((p) => p.ID), 'postId');

  const wave2 = await runSimpleBatch<ArtifactPostRow | InteractivePostRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumArtifactPosts,
      ExtraFilter: `ID IN (${postIn})`,
      Fields: ['ID', 'ArtifactID', 'PinnedArtifactVersionID', 'ArtifactModality', 'CollaborationMode'],
      MaxRows: maxItems,
    },
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumInteractivePosts,
      ExtraFilter: `ID IN (${postIn})`,
      Fields: ['ID', 'ComponentArtifactID', 'PinnedArtifactVersionID', 'ExperienceKind', 'PlayCount'],
      MaxRows: maxItems,
    },
  ]);

  const artifactRows = assertBatchSuccess(wave2, 0, 'artifact posts') as ArtifactPostRow[];
  const interactiveRows = assertBatchSuccess(wave2, 1, 'interactive posts') as InteractivePostRow[];

  const mapModality = (
    modality: ArtifactPostRow['ArtifactModality'],
  ): LivingDocItemInput['postTypeCode'] => {
    if (modality === 'Spreadsheet') return 'collaborative-sheet';
    if (modality === 'Presentation') return 'collaborative-deck';
    return 'collaborative-doc';
  };

  const items: LivingDocsWidgetItem[] = [
    ...artifactRows.map((row) => {
      const post = postById.get(row.ID.toLowerCase());
      const body = post?.SummaryMarkdown || post?.BodyMarkdown || '';
      return {
        id: row.ID,
        title: post?.Title?.trim() || 'Collaborative Artifact',
        bodyMarkdown: body,
        excerpt: BuildWidgetExcerpt(body, 110),
        postTypeCode: mapModality(row.ArtifactModality),
        artifactId: row.ArtifactID ?? null,
        pinnedArtifactVersionId: row.PinnedArtifactVersionID ?? null,
        artifactModality: row.ArtifactModality,
        collaborationMode: row.CollaborationMode,
        isArtifactPost: Boolean(row.ArtifactID),
        playCount: null,
      };
    }),
    ...interactiveRows.map((row) => {
      const post = postById.get(row.ID.toLowerCase());
      const body = post?.SummaryMarkdown || post?.BodyMarkdown || '';
      return {
        id: row.ID,
        title: post?.Title?.trim() || 'Interactive Mini-App',
        bodyMarkdown: body,
        excerpt: BuildWidgetExcerpt(body, 110),
        postTypeCode: 'interactive-experience' as const,
        experienceKind: row.ExperienceKind,
        artifactId: row.ComponentArtifactID ?? null,
        pinnedArtifactVersionId: row.PinnedArtifactVersionID ?? null,
        isArtifactPost: Boolean(row.ComponentArtifactID),
        playCount: row.PlayCount ?? 0,
      };
    }),
  ].slice(0, maxItems);

  return { items };
}

/** Loads digest highlights, cadence, and PDF export scope for `CommunityDigestDashboardWidgetComponent`. */
export async function LoadCommunityDigestWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<CommunityDigestWidgetData> {
  const activeUser = requireUser(provider, user);
  const maxItems = clampMaxItems(options.maxItems, 5);
  const forums = await loadAccessibleForums(provider, activeUser, options);
  if (forums.length === 0) {
    return {
      spaceName: 'Community',
      allowedForumIDs: [],
      digestCadence: 'Weekly Digest',
      highlights: [],
    };
  }
  const forumMap = buildForumMap(forums);
  const forumIn = BuildValidatedUuidInClause(forums.map((f) => f.ID), 'forumId');
  const primarySpaceId = AssertValidUUID(options.spaceId ?? forums[0].SpaceID, 'spaceId');

  const queries: RunViewParams[] = [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `Status IN ('Published', 'Answered', 'Resolved') AND RootPostID IS NULL AND ForumID IN (${forumIn})`,
      Fields: ['ID', 'ForumID', 'Title', 'ReplyCount', 'ReactionScore', 'IsFeatured', 'LastActivityAt'],
      OrderBy: 'IsFeatured DESC, ReactionScore DESC, LastActivityAt DESC',
      MaxRows: maxItems,
    },
    {
      EntityName: COMMUNITY_ENTITY_NAMES.CommunitySpaces,
      ExtraFilter: `ID = '${primarySpaceId}'`,
      Fields: ['ID', 'Slug', 'DefaultDigestCadence', 'AskFirstEnabled'],
      MaxRows: 1,
    },
  ];
  const canReadProfiles = CanReadCommunityEntity(
    provider,
    COMMUNITY_ENTITY_NAMES.CommunityMemberProfiles,
    activeUser,
  );
  if (canReadProfiles) {
    queries.push({
      EntityName: COMMUNITY_ENTITY_NAMES.CommunityMemberProfiles,
      ExtraFilter: `UserID = '${AssertValidUUID(activeUser.ID, 'user.ID')}' AND SpaceID = '${primarySpaceId}'`,
      Fields: ['ID', 'SpaceID', 'DigestCadence'],
      MaxRows: 1,
    });
  }

  const batch = await runSimpleBatch<PostRow | SpaceRow | MemberProfileRow>(provider, activeUser, queries);
  const posts = assertBatchSuccess(batch, 0, 'digest highlights') as PostRow[];
  const spaces = assertBatchSuccess(batch, 1, 'community space') as SpaceRow[];
  const profiles = canReadProfiles ? (batch[2]?.Success ? (batch[2].Results as MemberProfileRow[]) : []) : [];

  const spaceName = spaces[0]?.Slug || forums[0].Name || 'Community';
  const digestCadence = profiles[0]?.DigestCadence || spaces[0]?.DefaultDigestCadence || 'Weekly Digest';

  return {
    spaceName,
    allowedForumIDs: forums.map((f) => f.ID),
    digestCadence,
    highlights: posts.map((post) => ({
      id: post.ID,
      title: post.Title?.trim() || 'Community Highlight',
      forumName: forumMap.get(post.ForumID.toLowerCase())?.Name ?? 'Community',
      reactionScore: post.ReactionScore ?? 0,
      replyCount: post.ReplyCount ?? 0,
      isFeatured: Boolean(post.IsFeatured),
    })),
  };
}

/** Loads compact KPI counts for `CommunityPulseDashboardWidgetComponent`. */
export async function LoadCommunityPulseWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<CommunityPulseWidgetData> {
  const activeUser = requireUser(provider, user);
  const forums = await loadAccessibleForums(provider, activeUser, options);
  if (forums.length === 0) {
    return {
      activeForumCount: 0,
      publishedPostCount: 0,
      unansweredQuestionCount: 0,
      activeCampaignCount: 0,
      openFlagCount: CanReadCommunityEntity(provider, COMMUNITY_ENTITY_NAMES.ForumPostFlags, activeUser) ? 0 : null,
    };
  }
  const forumIn = BuildValidatedUuidInClause(forums.map((f) => f.ID), 'forumId');
  const canReadFlags = CanReadCommunityEntity(provider, COMMUNITY_ENTITY_NAMES.ForumPostFlags, activeUser);

  const wave1 = await runSimpleBatch<PostRow | IdeaCampaignRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `Status IN ('Published', 'Answered', 'Resolved') AND RootPostID IS NULL AND ForumID IN (${forumIn})`,
      Fields: ['ID'],
      MaxRows: 500,
    },
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns,
      ExtraFilter: `ID IN (${forumIn})`,
      Fields: ['ID'],
      MaxRows: 100,
    },
  ]);

  const posts = assertBatchSuccess(wave1, 0, 'community posts') as PostRow[];
  const campaigns = assertBatchSuccess(wave1, 1, 'idea campaigns') as IdeaCampaignRow[];

  let unansweredQuestionCount = 0;
  let openFlagCount: number | null = canReadFlags ? 0 : null;

  if (posts.length > 0) {
    const postIn = BuildValidatedUuidInClause(posts.map((p) => p.ID), 'postId');
    const wave2Queries: RunViewParams[] = [
      {
        EntityName: COMMUNITY_ENTITY_NAMES.ForumQuestionPosts,
        ExtraFilter: `ID IN (${postIn}) AND AcceptedAnswerPostID IS NULL`,
        Fields: ['ID', 'AcceptedAnswerPostID'],
        MaxRows: 500,
      },
    ];
    if (canReadFlags) {
      wave2Queries.push({
        EntityName: COMMUNITY_ENTITY_NAMES.ForumPostFlags,
        ExtraFilter: `Status = 'Open' AND PostID IN (${postIn})`,
        Fields: ['ID'],
        MaxRows: 500,
      });
    }
    const wave2 = await runSimpleBatch<QuestionRow | FlagRow>(provider, activeUser, wave2Queries);
    const questions = assertBatchSuccess(wave2, 0, 'unanswered questions') as QuestionRow[];
    unansweredQuestionCount = questions.length;
    if (canReadFlags && wave2[1]?.Success) {
      openFlagCount = (wave2[1].Results ?? []).length;
    }
  }

  return {
    activeForumCount: forums.length,
    publishedPostCount: posts.length,
    unansweredQuestionCount,
    activeCampaignCount: campaigns.length,
    openFlagCount,
  };
}

/** Loads open moderation flags for `ModerationQueueDashboardWidgetComponent` (permission-gated). */
export async function LoadModerationQueueWidgetData(
  provider: IMetadataProvider,
  user?: UserInfo,
  options: CommunityWidgetLoadOptions = {},
): Promise<ModerationQueueWidgetData> {
  const activeUser = requireUser(provider, user);
  const canModerate = CanReadCommunityEntity(provider, COMMUNITY_ENTITY_NAMES.ForumPostFlags, activeUser);
  if (!canModerate) {
    return { canModerate: false, items: [] };
  }

  const maxItems = clampMaxItems(options.maxItems, 8);
  const flagRes = await runSimpleBatch<FlagRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPostFlags,
      ExtraFilter: "Status = 'Open'",
      Fields: ['ID', 'PostID', 'ReasonCategory', 'ReasonDetails', 'Status', '__mj_CreatedAt'],
      OrderBy: '__mj_CreatedAt DESC',
      MaxRows: maxItems,
    },
  ]);
  const flags = assertBatchSuccess(flagRes, 0, 'moderation flags');
  if (flags.length === 0) {
    return { canModerate: true, items: [] };
  }

  const postIn = BuildValidatedUuidInClause(flags.map((f) => f.PostID), 'postId');
  const postRes = await runSimpleBatch<PostRow>(provider, activeUser, [
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      ExtraFilter: `ID IN (${postIn})`,
      Fields: ['ID', 'Title'],
      MaxRows: maxItems,
    },
  ]);
  const posts = assertBatchSuccess(postRes, 0, 'flagged posts');
  const titleById = new Map(posts.map((p) => [p.ID.toLowerCase(), p.Title?.trim() || 'Flagged Post']));

  return {
    canModerate: true,
    items: flags.map((flag) => ({
      flagId: flag.ID,
      postId: flag.PostID,
      postTitle: titleById.get(flag.PostID.toLowerCase()) ?? 'Community Post',
      reasonCategory: flag.ReasonCategory,
      reasonDetails: flag.ReasonDetails ?? null,
      createdLabel: FormatWidgetDate(flag.__mj_CreatedAt),
    })),
  };
}
