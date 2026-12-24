import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
  AssertValidUUID,
  AssertValidUUIDList,
  type CommunityAttachmentItem,
} from '@mj-biz-apps/community-core';
import { CommunityEngineBase } from '@mj-biz-apps/community-engine-base';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  LoadBatchedArtifactsMetadata,
  MapArtifactModalityToPostTypeCode,
} from './community-artifact-viewer.ts';
import { loadPostSupplementaryMetadata } from './community-hub-attachments-loader.ts';
import {
  applyAttachmentMapsAndArtifactMeta,
  mapLoadedSubtypes,
  type LivingDocTypeRef,
  type SubtypePostMetaRow,
} from './community-hub-state-mapper.ts';
import {
  BuildDynamicSpaceDirectory,
  BuildDynamicTopicTags,
  MapForumNameToSpaceId,
  MergeCommunitySpaceProjections,
  type AuthorizedForumOption,
  type CommunityCommonsReply,
  type CommunitySpaceDirectoryItem,
  type CommunitySpaceRowProjection,
  type LiveForumDirectoryRow,
  type LiveForumTopicTagRow,
  type LiveSpaceDirectoryRow,
} from './community-hub-commons.ts';
import {
  LoadAllPaginatedBatches,
  LoadAllPaginatedRows,
  type IdeaAllocationAggregateRow,
  type PaginatedBatchQuerySpec,
  type PaginatedLoadResult,
} from './community-hub-ideation.ts';
import {
  resolveEntityProjectionFields,
  type AnswerPostRow,
  type ArtifactSubtypeRow,
  type CommunityHubCampaign,
  type CommunityHubFeedPost,
  type CommunityHubIdeaItem,
  type CommunityHubLivingDocItem,
  type CommunityHubQACanonItem,
  type ForumPostRow,
  type ForumRow,
  type IdeaCampaignRow,
  type IdeaPostRow,
  type InteractiveSubtypeRow,
  type SubtypeIdRow,
} from './community-hub-models.ts';
import {
  DEFAULT_CAMPAIGN_BUDGET_POINTS,
  NormalizeCampaignBudget,
} from './community-hub-workbench.ts';

function buildUuidInClause(ids: ReadonlyArray<string>, label: string): string {
  return ids.map((id) => `'${AssertValidUUID(id, label)}'`).join(',');
}

export interface LiveHubLoadResult {
  stale: boolean;
  emptySessionError?: string | null;
  forumError?: string | null;
  hubLoadError: string | null;
  spaceName: string;
  activeHeaderSpace: CommunitySpaceDirectoryItem | null;
  loadedTopicTags: LiveForumTopicTagRow[];
  streamSpaces: CommunitySpaceDirectoryItem[];
  streamTopics: string[];
  authorizedForums: AuthorizedForumOption[];
  allowedForumIDs: string[];
  postTypeIdEntries: Array<[string, string]>;
  spaceNameEntries: Array<[string, string]>;
  forumSpaceIdEntries: Array<[string, string]>;
  feedPosts: CommunityHubFeedPost[];
  qaCanonItems: CommunityHubQACanonItem[];
  campaigns: CommunityHubCampaign[];
  ideationItems: CommunityHubIdeaItem[];
  allUserAllocations: IdeaAllocationAggregateRow[];
  ideationLoadFailed: boolean;
  ideationErrorMessage: string | null;
  livingDocItems: CommunityHubLivingDocItem[];
}

export async function loadLiveHubState(params: {
  provider: typeof Metadata.Provider;
  user: UserInfo;
  scopeSpaceId: string | null;
  fallbackSpaceName: string;
  authoredPostIds: Set<string>;
  repliesByRootPostId: Map<string, CommunityCommonsReply[]>;
  upvotedPostIds: Set<string>;
  tagNamesByPostId: Map<string, string[]>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  isStale: () => boolean;
}): Promise<LiveHubLoadResult> {
  const { provider, user } = params;
  const rv = RunView.FromMetadataProvider(provider!);
  const rawScopeId = params.scopeSpaceId?.trim() ?? '';
  const scopedSpaceId = rawScopeId ? AssertValidUUID(rawScopeId, 'ScopeSpaceId') : null;

  await CommunityEngineBase.Instance.Config(false, user, provider!).catch(() => undefined);
  if (params.isStale()) return makeEmptyResult(true);

  const engineForumTypes = CommunityEngineBase.Instance.ForumTypes;
  const enginePostTypes = CommunityEngineBase.Instance.PostTypes;
  const needForumTypesFallback = engineForumTypes.length === 0;
  const needPostTypesFallback = enginePostTypes.length === 0;

  const knownEntities = provider?.Entities;
  const collabSpaceFields = resolveEntityProjectionFields(
    'MJ_BizApps_Collaboration: Spaces',
    ['ID', 'Name'],
    ['Description', 'IconClass', 'Color', 'ImageURL'],
    knownEntities,
  );
  const communitySpaceFields = resolveEntityProjectionFields(
    COMMUNITY_ENTITY_NAMES.CommunitySpaces,
    ['ID', 'Slug', 'CommunityKind'],
    ['Name', 'Description', 'IconClass', 'Color', 'ImageURL', 'BannerImageURL'],
    knownEntities,
  );

  type TypeCodeRow = { ID: string; Code: string };
  type Wave1Row = ForumRow | CommunitySpaceRowProjection | LiveForumTopicTagRow | TypeCodeRow;
  const wave1Queries: PaginatedBatchQuerySpec[] = [
    {
      entityName: COMMUNITY_ENTITY_NAMES.Forums,
      extraFilter: scopedSpaceId ? `SpaceID = '${scopedSpaceId}'` : '1=1',
      fields: ['ID', 'Name', 'SpaceID', 'ForumTypeID', 'Status', 'PostingPolicy', 'Description'],
    },
    {
      entityName: 'MJ_BizApps_Collaboration: Spaces',
      extraFilter: scopedSpaceId ? `ID = '${scopedSpaceId}'` : '1=1',
      fields: collabSpaceFields,
    },
    {
      entityName: COMMUNITY_ENTITY_NAMES.CommunitySpaces,
      extraFilter: scopedSpaceId ? `ID = '${scopedSpaceId}'` : '1=1',
      fields: communitySpaceFields,
    },
    {
      entityName: COMMUNITY_ENTITY_NAMES.ForumTopicTags,
      extraFilter: scopedSpaceId ? `SpaceID = '${scopedSpaceId}'` : '1=1',
      fields: ['ID', 'SpaceID', 'Slug', 'Name', 'PostCount'],
    },
  ];
  const forumTypesIdx = needForumTypesFallback ? wave1Queries.length : -1;
  if (needForumTypesFallback) {
    wave1Queries.push({ entityName: COMMUNITY_ENTITY_NAMES.ForumTypes, extraFilter: '1=1', fields: ['ID', 'Code'] });
  }
  const postTypesIdx = needPostTypesFallback ? wave1Queries.length : -1;
  if (needPostTypesFallback) {
    wave1Queries.push({ entityName: COMMUNITY_ENTITY_NAMES.PostTypes, extraFilter: '1=1', fields: ['ID', 'Code'] });
  }

  const wave1Results = await LoadAllPaginatedBatches<Wave1Row>({ runView: rv, queries: wave1Queries, user });
  if (params.isStale()) return makeEmptyResult(true);

  const forumsResult = wave1Results[0] as PaginatedLoadResult<ForumRow>;
  const collabSpacesResult = wave1Results[1] as PaginatedLoadResult<CommunitySpaceRowProjection>;
  const communitySpacesResult = wave1Results[2] as PaginatedLoadResult<CommunitySpaceRowProjection>;
  const topicTagsResult = wave1Results[3] as PaginatedLoadResult<LiveForumTopicTagRow>;
  const forumTypesRows: ReadonlyArray<TypeCodeRow> = needForumTypesFallback
    ? ((wave1Results[forumTypesIdx] as PaginatedLoadResult<TypeCodeRow> | undefined)?.success
        ? ((wave1Results[forumTypesIdx] as PaginatedLoadResult<TypeCodeRow>).rows ?? [])
        : [])
    : engineForumTypes;
  const postTypesRows: ReadonlyArray<TypeCodeRow> = needPostTypesFallback
    ? ((wave1Results[postTypesIdx] as PaginatedLoadResult<TypeCodeRow> | undefined)?.success
        ? ((wave1Results[postTypesIdx] as PaginatedLoadResult<TypeCodeRow>).rows ?? [])
        : [])
    : enginePostTypes;

  const forumTypeCodeById = new Map<string, string>();
  for (const ft of forumTypesRows) {
    if (ft.Code) forumTypeCodeById.set(ft.ID.toLowerCase(), ft.Code.trim().toLowerCase());
  }
  const postTypeIdEntries: Array<[string, string]> = [];
  for (const pt of postTypesRows) {
    if (pt.Code) postTypeIdEntries.push([pt.Code.trim().toLowerCase(), pt.ID]);
  }

  const forumRows = forumsResult.success ? forumsResult.rows : [];
  const collabSpaces = collabSpacesResult.success ? collabSpacesResult.rows : [];
  const collabNameById = new Map(
    collabSpaces
      .filter((s) => typeof s.Name === 'string' && s.Name.trim().length > 0)
      .map((s) => [s.ID.toLowerCase(), s.Name!.trim()]),
  );
  const communitySpaces = communitySpacesResult.success ? communitySpacesResult.rows : [];

  const liveSpaceRows: LiveSpaceDirectoryRow[] = MergeCommunitySpaceProjections({ collabSpaces, communitySpaces });
  const liveForumRows: LiveForumDirectoryRow[] = forumRows.map((f) => ({
    ID: f.ID,
    Name: f.Name,
    SpaceID: f.SpaceID ?? null,
    Description: f.Description ?? null,
  }));

  const loadedTopicTags = topicTagsResult.success ? topicTagsResult.rows : [];
  const streamSpaces = BuildDynamicSpaceDirectory({ isOfflineDemoMode: false, spaces: liveSpaceRows, forums: liveForumRows });
  const streamTopics = BuildDynamicTopicTags({ isOfflineDemoMode: false, topicTags: loadedTopicTags });

  const spaceNameEntries: Array<[string, string]> = [];
  for (const spaceItem of streamSpaces) {
    if (spaceItem.id !== 'all') spaceNameEntries.push([spaceItem.id.toLowerCase(), spaceItem.name]);
  }
  const forumSpaceIdEntries: Array<[string, string]> = forumRows.map((f) => [
    f.ID.toLowerCase(),
    f.SpaceID?.trim() || f.ID,
  ]);

  const forumNameById = new Map(forumRows.map((f) => [f.ID.toLowerCase(), f.Name]));
  const authorizedForums: AuthorizedForumOption[] = forumRows.map((f) => ({
    id: f.ID,
    name: f.Name,
    spaceId: f.SpaceID?.trim() || MapForumNameToSpaceId(f.Name),
    dbSpaceId: f.SpaceID ?? null,
    forumTypeCode: f.ForumTypeID ? (forumTypeCodeById.get(f.ForumTypeID.toLowerCase()) ?? null) : null,
    status: f.Status ?? null,
    postingPolicy: f.PostingPolicy ?? null,
  }));
  const allowedForumIDs = authorizedForums.map((f) => f.id);

  let spaceName = params.fallbackSpaceName;
  let activeHeaderSpace: CommunitySpaceDirectoryItem | null = null;
  if (scopedSpaceId) {
    spaceName = collabNameById.get(scopedSpaceId.toLowerCase()) ?? spaceName;
    activeHeaderSpace = streamSpaces.find((s) => s.id.toLowerCase() === scopedSpaceId.toLowerCase()) ?? null;
  } else {
    const preferredSpace =
      liveSpaceRows.find((s) => /\b(commons|hub|community)\b/i.test(s.Name ?? '')) ??
      collabSpaces.find((s) => /\b(commons|hub|community)\b/i.test(s.Name ?? '')) ??
      (liveSpaceRows.length === 1 ? liveSpaceRows[0] : null);
    spaceName = preferredSpace?.Name ?? 'Community';
    activeHeaderSpace = preferredSpace
      ? (streamSpaces.find((s) => s.id.toLowerCase() === preferredSpace.ID.toLowerCase()) ?? null)
      : null;
  }

  const baseResult: LiveHubLoadResult = {
    stale: false,
    hubLoadError: null,
    spaceName,
    activeHeaderSpace,
    loadedTopicTags,
    streamSpaces,
    streamTopics,
    authorizedForums,
    allowedForumIDs,
    postTypeIdEntries,
    spaceNameEntries,
    forumSpaceIdEntries,
    feedPosts: [],
    qaCanonItems: [],
    campaigns: [],
    ideationItems: [],
    allUserAllocations: [],
    ideationLoadFailed: false,
    ideationErrorMessage: null,
    livingDocItems: [],
  };

  if (!forumsResult.success) {
    return { ...baseResult, forumError: forumsResult.errorMessage || 'Failed to load Community Forums.' };
  }
  if (scopedSpaceId && allowedForumIDs.length === 0) {
    return baseResult;
  }

  const scopedForumInList = scopedSpaceId ? buildUuidInClause(allowedForumIDs, 'forumId') : null;
  type ScopedPostRow = ForumPostRow & { RootPostID?: string | null };
  let spacePostById = new Map<string, ScopedPostRow>();
  let spacePostInList: string | null = null;
  if (scopedForumInList) {
    const spacePostsRes = await LoadAllPaginatedRows<ScopedPostRow>({
      runView: rv,
      entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      extraFilter: `Status = 'Published' AND ForumID IN (${scopedForumInList})`,
      fields: ['ID', 'ForumID', 'RootPostID', 'Title', 'BodyMarkdown', 'Status', 'AuthorUserID', 'ReplyCount', 'ReactionScore', 'PromotedToSpaceID'],
      user,
    });
    if (params.isStale()) return makeEmptyResult(true);
    if (!spacePostsRes.success) {
      throw new Error(spacePostsRes.errorMessage || 'Could not load forum discussions.');
    }
    spacePostById = new Map(spacePostsRes.rows.map((p) => [p.ID.toLowerCase(), p]));
    if (spacePostsRes.rows.length > 0) {
      spacePostInList = buildUuidInClause(spacePostsRes.rows.map((p) => p.ID), 'spacePostId');
    }
  }

  const subtypeScopeFilter = scopedSpaceId && spacePostInList ? `ID IN (${spacePostInList})` : '1=1';
  const loadSubtypes = !(scopedSpaceId && !spacePostInList);

  type AnswerWithTitleRow = AnswerPostRow & { Title: string | null };
  type Wave2Row =
    | AnswerWithTitleRow
    | IdeaPostRow
    | ForumPostRow
    | IdeaCampaignRow
    | SubtypeIdRow
    | ArtifactSubtypeRow
    | InteractiveSubtypeRow;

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
      extraFilter: `RootPostID IS NULL AND Status = 'Published'`,
      fields: ['ID', 'ForumID', 'Title', 'BodyMarkdown', 'Status', 'AuthorUserID', 'ReplyCount', 'ReactionScore', 'PromotedToSpaceID'],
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
  if (params.isStale()) return makeEmptyResult(true);

  const answersResult: PaginatedLoadResult<AnswerWithTitleRow> =
    answersIdx >= 0 ? (wave2Results[answersIdx] as PaginatedLoadResult<AnswerWithTitleRow>) : { success: true, rows: [] };
  const ideasResult: PaginatedLoadResult<IdeaPostRow> =
    ideasIdx >= 0 ? (wave2Results[ideasIdx] as PaginatedLoadResult<IdeaPostRow>) : { success: true, rows: [] };
  const feedResult: PaginatedLoadResult<ForumPostRow> = scopedSpaceId
    ? { success: true, rows: Array.from(spacePostById.values()).filter((p) => p.RootPostID == null) }
    : (wave2Results[feedIdx] as PaginatedLoadResult<ForumPostRow>);
  const campaignsResult = wave2Results[campaignsIdx] as PaginatedLoadResult<IdeaCampaignRow>;
  const artifactSubtypesResult: PaginatedLoadResult<ArtifactSubtypeRow> =
    artifactIdx >= 0 ? (wave2Results[artifactIdx] as PaginatedLoadResult<ArtifactSubtypeRow>) : { success: true, rows: [] };
  const formSubtypesResult: PaginatedLoadResult<SubtypeIdRow> =
    formIdx >= 0 ? (wave2Results[formIdx] as PaginatedLoadResult<SubtypeIdRow>) : { success: true, rows: [] };
  const interactiveSubtypesResult: PaginatedLoadResult<InteractiveSubtypeRow> =
    interactiveIdx >= 0 ? (wave2Results[interactiveIdx] as PaginatedLoadResult<InteractiveSubtypeRow>) : { success: true, rows: [] };

  let hubLoadError: string | null = !feedResult.success ? feedResult.errorMessage || 'Failed to load Community Hub feed posts.' : null;

  let feedPosts: CommunityHubFeedPost[] =
    feedResult.success && feedResult.rows.length > 0
      ? feedResult.rows.map((p) => {
          if (p.AuthorUserID && UUIDsEqual(p.AuthorUserID, user.ID)) params.authoredPostIds.add(p.ID.toLowerCase());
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
          name: forumNameById.get(c.ID.toLowerCase()) ?? `Campaign ${c.ID.slice(0, 6)}`,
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

  type Wave3Row = SubtypePostMetaRow | IdeaAllocationAggregateRow;
  const validAnswerIds = answersResult.success && answersResult.rows.length > 0 ? answersResult.rows.map((a) => AssertValidUUID(a.ID, 'answerId')) : [];
  const validIdeaIds = ideasResult.success && ideasResult.rows.length > 0 ? ideasResult.rows.map((i) => AssertValidUUID(i.ID, 'ideaPostId')) : [];
  const validLivingDocIds = livingDocIdsWithType.length > 0 ? AssertValidUUIDList(livingDocIdsWithType.map((r) => r.id).join(','), 'livingDocIds') : [];
  const unscopedSubtypePostIds = scopedSpaceId ? [] : Array.from(new Set([...validAnswerIds, ...validIdeaIds, ...validLivingDocIds]));

  const wave3Queries: PaginatedBatchQuerySpec[] = [];
  const subtypePostsIdx = unscopedSubtypePostIds.length > 0 ? wave3Queries.length : -1;
  if (unscopedSubtypePostIds.length > 0) {
    wave3Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      extraFilter: `ID IN (${unscopedSubtypePostIds.map((id) => `'${id}'`).join(',')})`,
      fields: ['ID', 'ForumID', 'Title', 'BodyMarkdown', 'AuthorUserID', 'ReplyCount', 'ReactionScore', 'PromotedToSpaceID'],
    });
  }
  const myAllocsIdx = validIdeaIds.length > 0 ? wave3Queries.length : -1;
  if (validIdeaIds.length > 0) {
    AssertValidUUID(user.ID, 'user.ID');
    wave3Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
      extraFilter: `UserID = '${user.ID}'`,
      fields: ['ID', 'IdeaPostID', 'PointsAllocated', 'QuadraticVotes'],
    });
  }

  const wave3Results = wave3Queries.length > 0 ? await LoadAllPaginatedBatches<Wave3Row>({ runView: rv, queries: wave3Queries, user }) : [];
  if (params.isStale()) return makeEmptyResult(true);

  const subtypePostsRes: PaginatedLoadResult<SubtypePostMetaRow> =
    subtypePostsIdx >= 0 ? (wave3Results[subtypePostsIdx] as PaginatedLoadResult<SubtypePostMetaRow>) : { success: true, rows: [] };
  const myAllocsRes: PaginatedLoadResult<IdeaAllocationAggregateRow> =
    myAllocsIdx >= 0 ? (wave3Results[myAllocsIdx] as PaginatedLoadResult<IdeaAllocationAggregateRow>) : { success: true, rows: [] };

  const subtypePostById: Map<string, SubtypePostMetaRow> = scopedSpaceId
    ? new Map<string, SubtypePostMetaRow>(spacePostById)
    : new Map((subtypePostsRes.success ? subtypePostsRes.rows : []).map((p) => [p.ID.toLowerCase(), p]));

  const mapped = mapLoadedSubtypes({
    user,
    scopedSpaceId,
    answersResult,
    ideasResult,
    subtypePostsRes,
    myAllocsRes,
    subtypePostById,
    livingDocIdsWithType,
    authoredPostIds: params.authoredPostIds,
    hubLoadError,
  });
  hubLoadError = mapped.hubLoadError;
  let qaCanonItems = mapped.qaCanonItems;
  let ideationItems = mapped.ideationItems;
  let livingDocItems = mapped.livingDocItems;

  const allRootIds = Array.from(
    new Set([...feedPosts.map((p) => p.id), ...qaCanonItems.map((q) => q.id), ...ideationItems.map((i) => i.id), ...livingDocItems.map((d) => d.id)]),
  );
  const livingDocArtifactIds = livingDocItems.map((d) => d.artifactId).filter((id): id is string => Boolean(id));
  const livingDocPinnedVersionIds = livingDocItems.map((d) => d.pinnedArtifactVersionId).filter((id): id is string => Boolean(id));

  const [, batchedArtifactMeta] = await Promise.all([
    allRootIds.length > 0
      ? loadPostSupplementaryMetadata({
          rv,
          user,
          rootPostIds: allRootIds,
          loadedTopicTags,
          authoredPostIds: params.authoredPostIds,
          repliesByRootPostId: params.repliesByRootPostId,
          upvotedPostIds: params.upvotedPostIds,
          tagNamesByPostId: params.tagNamesByPostId,
          attachmentsByPostId: params.attachmentsByPostId,
          isStale: params.isStale,
        })
      : Promise.resolve(),
    livingDocArtifactIds.length > 0
      ? LoadBatchedArtifactsMetadata({ runView: rv, artifactIds: livingDocArtifactIds, pinnedVersionIds: livingDocPinnedVersionIds, user })
      : Promise.resolve(null),
  ]);
  if (params.isStale()) return makeEmptyResult(true);

  if (params.attachmentsByPostId.size > 0) {
    feedPosts = feedPosts.map((p) => ({ ...p, attachments: params.attachmentsByPostId.get(p.id.toLowerCase()) ?? p.attachments }));
    qaCanonItems = qaCanonItems.map((q) => ({ ...q, attachments: params.attachmentsByPostId.get(q.id.toLowerCase()) ?? q.attachments }));
    ideationItems = ideationItems.map((i) => ({ ...i, attachments: params.attachmentsByPostId.get(i.id.toLowerCase()) ?? i.attachments }));
    livingDocItems = livingDocItems.map((d) => ({ ...d, attachments: params.attachmentsByPostId.get(d.id.toLowerCase()) ?? d.attachments }));
  }

  livingDocItems = applyAttachmentMapsAndArtifactMeta({
    livingDocItems,
    repliesByRootPostId: params.repliesByRootPostId,
    attachmentsByPostId: params.attachmentsByPostId,
    batchedArtifactMeta,
  });

  return {
    ...baseResult,
    hubLoadError,
    feedPosts,
    qaCanonItems,
    campaigns,
    ideationItems,
    allUserAllocations: mapped.allUserAllocations,
    ideationLoadFailed: mapped.ideationLoadFailed,
    ideationErrorMessage: mapped.ideationErrorMessage,
    livingDocItems,
  };
}

function makeEmptyResult(stale: boolean): LiveHubLoadResult {
  return {
    stale,
    hubLoadError: null,
    spaceName: 'Community',
    activeHeaderSpace: null,
    loadedTopicTags: [],
    streamSpaces: [],
    streamTopics: [],
    authorizedForums: [],
    allowedForumIDs: [],
    postTypeIdEntries: [],
    spaceNameEntries: [],
    forumSpaceIdEntries: [],
    feedPosts: [],
    qaCanonItems: [],
    campaigns: [],
    ideationItems: [],
    allUserAllocations: [],
    ideationLoadFailed: false,
    ideationErrorMessage: null,
    livingDocItems: [],
  };
}
