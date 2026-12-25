import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import {
  AssertValidUUID,
  AssertValidUUIDList,
  type CommunityAttachmentItem,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import { LoadBatchedArtifactsMetadata } from './community-artifact-viewer.ts';
import { loadPostSupplementaryMetadata } from './community-hub-attachments-loader.ts';
import { loadWave1DirectoryState } from './community-hub-directory-loader.ts';
import {
  applyAttachmentMapsAndArtifactMeta,
  mapLoadedSubtypes,
  type LivingDocTypeRef,
  type SubtypePostMetaRow,
} from './community-hub-state-mapper.ts';
import {
  buildUuidInClause,
  loadScopedSpacePosts,
  loadWave2SubtypesAndFeed,
  type AnswerWithTitleRow,
  type ScopedPostRow,
} from './community-hub-wave2-loader.ts';
import type {
  AuthorizedForumOption,
  CommunityCommonsReply,
  CommunitySpaceDirectoryItem,
  LiveForumTopicTagRow,
} from './community-hub-commons.ts';
import {
  LoadAllPaginatedBatches,
  type IdeaAllocationAggregateRow,
  type PaginatedBatchQuerySpec,
  type PaginatedLoadResult,
} from './community-hub-ideation.ts';
import type {
  CommunityHubCampaign,
  CommunityHubFeedPost,
  CommunityHubIdeaItem,
  CommunityHubLivingDocItem,
  CommunityHubQACanonItem,
  IdeaPostRow,
} from './community-hub-models.ts';

type Wave3Row = SubtypePostMetaRow | IdeaAllocationAggregateRow;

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
  scopeForumId?: string | null;
  fallbackSpaceName: string;
  authoredPostIds: Set<string>;
  repliesByRootPostId: Map<string, CommunityCommonsReply[]>;
  upvotedPostIds: Set<string>;
  tagNamesByPostId: Map<string, string[]>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  isStale: () => boolean;
  onDirectoryLoaded?: (baseResult: LiveHubLoadResult) => void;
}): Promise<LiveHubLoadResult> {
  const { provider, user } = params;
  const rv = RunView.FromMetadataProvider(provider!);
  const rawScopeId = params.scopeSpaceId?.trim() ?? '';
  const scopedSpaceId = rawScopeId ? AssertValidUUID(rawScopeId, 'ScopeSpaceId') : null;
  const rawForumScopeId = params.scopeForumId?.trim() ?? '';
  const scopedForumId = rawForumScopeId ? AssertValidUUID(rawForumScopeId, 'ScopeForumId') : null;

  const wave1 = await loadWave1DirectoryState({
    rv,
    provider,
    user,
    scopedSpaceId,
    scopedForumId,
    fallbackSpaceName: params.fallbackSpaceName,
    isStale: params.isStale,
  });
  if (wave1.stale || !wave1.snapshot || params.isStale()) {
    return makeEmptyResult(true);
  }

  const baseResult: LiveHubLoadResult = {
    stale: false,
    hubLoadError: null,
    ...wave1.snapshot,
    feedPosts: [],
    qaCanonItems: [],
    campaigns: [],
    ideationItems: [],
    allUserAllocations: [],
    ideationLoadFailed: false,
    ideationErrorMessage: null,
    livingDocItems: [],
  };

  // Commit wave-1 directory and forum state before any subsequent await that may fail.
  params.onDirectoryLoaded?.(baseResult);

  if (!wave1.forumsSucceeded) {
    return {
      ...baseResult,
      forumError: wave1.forumsErrorMessage || 'Failed to load Community Forums.',
    };
  }
  if ((scopedSpaceId || scopedForumId) && baseResult.allowedForumIDs.length === 0) {
    return baseResult;
  }

  const scopedForumInList = (scopedSpaceId || scopedForumId)
    ? buildUuidInClause(baseResult.allowedForumIDs, 'forumId')
    : null;
  const scopedPosts = await loadScopedSpacePosts({
    rv,
    user,
    scopedForumInList,
    isStale: params.isStale,
  });
  if (scopedPosts.stale || params.isStale()) {
    return makeEmptyResult(true);
  }

  const wave2 = await loadWave2SubtypesAndFeed({
    rv,
    user,
    scopedSpaceId,
    scopedForumInList,
    spacePostById: scopedPosts.spacePostById,
    spacePostInList: scopedPosts.spacePostInList,
    forumNameById: wave1.forumNameById,
    authoredPostIds: params.authoredPostIds,
    isStale: params.isStale,
  });
  if (wave2.stale || params.isStale()) {
    return makeEmptyResult(true);
  }

  const wave3 = await loadWave3DetailsAndMetadata({
    rv,
    user,
    scopedSpaceId,
    spacePostById: scopedPosts.spacePostById,
    loadedTopicTags: baseResult.loadedTopicTags,
    feedPosts: wave2.feedPosts,
    answersResult: wave2.answersResult,
    ideasResult: wave2.ideasResult,
    livingDocIdsWithType: wave2.livingDocIdsWithType,
    initialHubLoadError: wave2.hubLoadError,
    authoredPostIds: params.authoredPostIds,
    repliesByRootPostId: params.repliesByRootPostId,
    upvotedPostIds: params.upvotedPostIds,
    tagNamesByPostId: params.tagNamesByPostId,
    attachmentsByPostId: params.attachmentsByPostId,
    isStale: params.isStale,
  });
  if (wave3.stale || params.isStale()) {
    return makeEmptyResult(true);
  }

  return {
    ...baseResult,
    hubLoadError: wave3.hubLoadError,
    feedPosts: wave3.feedPosts,
    qaCanonItems: wave3.qaCanonItems,
    campaigns: wave2.campaigns,
    ideationItems: wave3.ideationItems,
    allUserAllocations: wave3.allUserAllocations,
    ideationLoadFailed: wave3.ideationLoadFailed,
    ideationErrorMessage: wave3.ideationErrorMessage,
    livingDocItems: wave3.livingDocItems,
  };
}

async function loadWave3DetailsAndMetadata(params: {
  rv: RunView;
  user: UserInfo;
  scopedSpaceId: string | null;
  spacePostById: ReadonlyMap<string, ScopedPostRow>;
  loadedTopicTags: LiveForumTopicTagRow[];
  feedPosts: CommunityHubFeedPost[];
  answersResult: PaginatedLoadResult<AnswerWithTitleRow>;
  ideasResult: PaginatedLoadResult<IdeaPostRow>;
  livingDocIdsWithType: LivingDocTypeRef[];
  initialHubLoadError: string | null;
  authoredPostIds: Set<string>;
  repliesByRootPostId: Map<string, CommunityCommonsReply[]>;
  upvotedPostIds: Set<string>;
  tagNamesByPostId: Map<string, string[]>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  isStale: () => boolean;
}): Promise<{
  stale: boolean;
  hubLoadError: string | null;
  feedPosts: CommunityHubFeedPost[];
  qaCanonItems: CommunityHubQACanonItem[];
  ideationItems: CommunityHubIdeaItem[];
  allUserAllocations: IdeaAllocationAggregateRow[];
  ideationLoadFailed: boolean;
  ideationErrorMessage: string | null;
  livingDocItems: CommunityHubLivingDocItem[];
}> {
  const { rv, user, scopedSpaceId, answersResult, ideasResult, livingDocIdsWithType } = params;
  const validAnswerIds =
    answersResult.success && answersResult.rows.length > 0
      ? answersResult.rows.map((a) => AssertValidUUID(a.ID, 'answerId'))
      : [];
  const validIdeaIds =
    ideasResult.success && ideasResult.rows.length > 0
      ? ideasResult.rows.map((i) => AssertValidUUID(i.ID, 'ideaPostId'))
      : [];
  const validLivingDocIds =
    livingDocIdsWithType.length > 0
      ? AssertValidUUIDList(livingDocIdsWithType.map((r) => r.id).join(','), 'livingDocIds')
      : [];
  const unscopedSubtypePostIds = scopedSpaceId
    ? []
    : Array.from(new Set([...validAnswerIds, ...validIdeaIds, ...validLivingDocIds]));

  const wave3Queries: PaginatedBatchQuerySpec[] = [];
  const subtypePostsIdx = unscopedSubtypePostIds.length > 0 ? wave3Queries.length : -1;
  if (unscopedSubtypePostIds.length > 0) {
    wave3Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
      extraFilter: `ID IN (${unscopedSubtypePostIds.map((id) => `'${id}'`).join(',')})`,
      fields: [
        'ID', 'ForumID', 'Title', 'BodyMarkdown', 'AuthorUserID',
        'ReplyCount', 'ReactionScore', 'PromotedToSpaceID',
      ],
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

  const wave3Results =
    wave3Queries.length > 0
      ? await LoadAllPaginatedBatches<Wave3Row>({ runView: rv, queries: wave3Queries, user })
      : [];
  if (params.isStale()) {
    return makeEmptyWave3Result(true);
  }

  const subtypePostsRes: PaginatedLoadResult<SubtypePostMetaRow> =
    subtypePostsIdx >= 0
      ? (wave3Results[subtypePostsIdx] as PaginatedLoadResult<SubtypePostMetaRow>)
      : { success: true, rows: [] };
  const myAllocsRes: PaginatedLoadResult<IdeaAllocationAggregateRow> =
    myAllocsIdx >= 0
      ? (wave3Results[myAllocsIdx] as PaginatedLoadResult<IdeaAllocationAggregateRow>)
      : { success: true, rows: [] };

  const subtypePostById: Map<string, SubtypePostMetaRow> = scopedSpaceId
    ? new Map<string, SubtypePostMetaRow>(params.spacePostById)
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
    hubLoadError: params.initialHubLoadError,
  });

  let feedPosts = params.feedPosts;
  let qaCanonItems = mapped.qaCanonItems;
  let ideationItems = mapped.ideationItems;
  let livingDocItems = mapped.livingDocItems;

  const allRootIds = Array.from(
    new Set([
      ...feedPosts.map((p) => p.id),
      ...qaCanonItems.map((q) => q.id),
      ...ideationItems.map((i) => i.id),
      ...livingDocItems.map((d) => d.id),
    ]),
  );
  const livingDocArtifactIds = livingDocItems
    .map((d) => d.artifactId)
    .filter((id): id is string => Boolean(id));
  const livingDocPinnedVersionIds = livingDocItems
    .map((d) => d.pinnedArtifactVersionId)
    .filter((id): id is string => Boolean(id));

  const [, batchedArtifactMeta] = await Promise.all([
    allRootIds.length > 0
      ? loadPostSupplementaryMetadata({
          rv,
          user,
          rootPostIds: allRootIds,
          loadedTopicTags: params.loadedTopicTags,
          authoredPostIds: params.authoredPostIds,
          repliesByRootPostId: params.repliesByRootPostId,
          upvotedPostIds: params.upvotedPostIds,
          tagNamesByPostId: params.tagNamesByPostId,
          attachmentsByPostId: params.attachmentsByPostId,
          isStale: params.isStale,
        })
      : Promise.resolve(),
    livingDocArtifactIds.length > 0
      ? LoadBatchedArtifactsMetadata({
          runView: rv,
          artifactIds: livingDocArtifactIds,
          pinnedVersionIds: livingDocPinnedVersionIds,
          user,
        })
      : Promise.resolve(null),
  ]);
  if (params.isStale()) {
    return makeEmptyWave3Result(true);
  }

  if (params.attachmentsByPostId.size > 0) {
    feedPosts = feedPosts.map((p) => ({
      ...p,
      attachments: params.attachmentsByPostId.get(p.id.toLowerCase()) ?? p.attachments,
    }));
    qaCanonItems = qaCanonItems.map((q) => ({
      ...q,
      attachments: params.attachmentsByPostId.get(q.id.toLowerCase()) ?? q.attachments,
    }));
    ideationItems = ideationItems.map((i) => ({
      ...i,
      attachments: params.attachmentsByPostId.get(i.id.toLowerCase()) ?? i.attachments,
    }));
    livingDocItems = livingDocItems.map((d) => ({
      ...d,
      attachments: params.attachmentsByPostId.get(d.id.toLowerCase()) ?? d.attachments,
    }));
  }

  livingDocItems = applyAttachmentMapsAndArtifactMeta({
    livingDocItems,
    repliesByRootPostId: params.repliesByRootPostId,
    attachmentsByPostId: params.attachmentsByPostId,
    batchedArtifactMeta,
  });

  return {
    stale: false,
    hubLoadError: mapped.hubLoadError,
    feedPosts,
    qaCanonItems,
    ideationItems,
    allUserAllocations: mapped.allUserAllocations,
    ideationLoadFailed: mapped.ideationLoadFailed,
    ideationErrorMessage: mapped.ideationErrorMessage,
    livingDocItems,
  };
}

function makeEmptyWave3Result(stale: boolean) {
  return {
    stale,
    hubLoadError: null,
    feedPosts: [] as CommunityHubFeedPost[],
    qaCanonItems: [] as CommunityHubQACanonItem[],
    ideationItems: [] as CommunityHubIdeaItem[],
    allUserAllocations: [] as IdeaAllocationAggregateRow[],
    ideationLoadFailed: false,
    ideationErrorMessage: null,
    livingDocItems: [] as CommunityHubLivingDocItem[],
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
