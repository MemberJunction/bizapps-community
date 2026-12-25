import { type Metadata, type RunView, type UserInfo } from '@memberjunction/core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import { CommunityEngineBase } from '@mj-biz-apps/community-engine-base';
import {
  BuildDynamicSpaceDirectory,
  BuildDynamicTopicTags,
  MapForumNameToSpaceId,
  MergeCommunitySpaceProjections,
  type AuthorizedForumOption,
  type CommunitySpaceDirectoryItem,
  type CommunitySpaceRowProjection,
  type LiveForumDirectoryRow,
  type LiveForumTopicTagRow,
  type LiveSpaceDirectoryRow,
} from './community-hub-commons.ts';
import {
  LoadAllPaginatedBatches,
  type PaginatedBatchQuerySpec,
  type PaginatedLoadResult,
} from './community-hub-ideation.ts';
import {
  resolveEntityProjectionFields,
  type ForumRow,
} from './community-hub-models.ts';

type TypeCodeRow = { ID: string; Code: string };
type Wave1Row = ForumRow | CommunitySpaceRowProjection | LiveForumTopicTagRow | TypeCodeRow;

export interface Wave1DirectorySnapshot {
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
}

export interface Wave1DirectoryLoadOutcome {
  stale: boolean;
  forumsSucceeded: boolean;
  forumsErrorMessage: string | null;
  forumNameById: Map<string, string>;
  snapshot: Wave1DirectorySnapshot | null;
}

export async function loadWave1DirectoryState(params: {
  rv: RunView;
  provider: typeof Metadata.Provider;
  user: UserInfo;
  scopedSpaceId: string | null;
  scopedForumId?: string | null;
  fallbackSpaceName: string;
  isStale: () => boolean;
}): Promise<Wave1DirectoryLoadOutcome> {
  const { rv, provider, user, scopedSpaceId, scopedForumId = null } = params;

  await CommunityEngineBase.Instance.Config(false, user, provider!).catch(() => undefined);
  if (params.isStale()) {
    return {
      stale: true,
      forumsSucceeded: false,
      forumsErrorMessage: null,
      forumNameById: new Map(),
      snapshot: null,
    };
  }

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

  const forumFilterParts: string[] = [];
  if (scopedSpaceId) {
    forumFilterParts.push(`SpaceID = '${scopedSpaceId}'`);
  }
  if (scopedForumId) {
    forumFilterParts.push(`ID = '${scopedForumId}'`);
  }
  const forumsExtraFilter = forumFilterParts.length > 0 ? forumFilterParts.join(' AND ') : '1=1';

  const wave1Queries: PaginatedBatchQuerySpec[] = [
    {
      entityName: COMMUNITY_ENTITY_NAMES.Forums,
      extraFilter: forumsExtraFilter,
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
    wave1Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.ForumTypes,
      extraFilter: '1=1',
      fields: ['ID', 'Code'],
    });
  }
  const postTypesIdx = needPostTypesFallback ? wave1Queries.length : -1;
  if (needPostTypesFallback) {
    wave1Queries.push({
      entityName: COMMUNITY_ENTITY_NAMES.PostTypes,
      extraFilter: '1=1',
      fields: ['ID', 'Code'],
    });
  }

  const wave1Results = await LoadAllPaginatedBatches<Wave1Row>({
    runView: rv,
    queries: wave1Queries,
    user,
  });
  if (params.isStale()) {
    return {
      stale: true,
      forumsSucceeded: false,
      forumsErrorMessage: null,
      forumNameById: new Map(),
      snapshot: null,
    };
  }

  const forumsResult = wave1Results[0] as PaginatedLoadResult<ForumRow>;
  const collabSpacesResult = wave1Results[1] as PaginatedLoadResult<CommunitySpaceRowProjection>;
  const communitySpacesResult = wave1Results[2] as PaginatedLoadResult<CommunitySpaceRowProjection>;
  const topicTagsResult = wave1Results[3] as PaginatedLoadResult<LiveForumTopicTagRow>;

  const forumTypesRows = resolveTypeRows(needForumTypesFallback, wave1Results, forumTypesIdx, engineForumTypes);
  const postTypesRows = resolveTypeRows(needPostTypesFallback, wave1Results, postTypesIdx, enginePostTypes);

  const forumTypeCodeById = new Map<string, string>();
  for (const ft of forumTypesRows) {
    if (ft.Code) {
      forumTypeCodeById.set(ft.ID.toLowerCase(), ft.Code.trim().toLowerCase());
    }
  }
  const postTypeIdEntries: Array<[string, string]> = [];
  for (const pt of postTypesRows) {
    if (pt.Code) {
      postTypeIdEntries.push([pt.Code.trim().toLowerCase(), pt.ID]);
    }
  }

  const forumRows = forumsResult.success ? forumsResult.rows : [];
  const collabSpaces = collabSpacesResult.success ? collabSpacesResult.rows : [];
  const communitySpaces = communitySpacesResult.success ? communitySpacesResult.rows : [];
  const collabNameById = new Map(
    collabSpaces
      .filter((s) => typeof s.Name === 'string' && s.Name.trim().length > 0)
      .map((s) => [s.ID.toLowerCase(), s.Name!.trim()]),
  );

  const liveSpaceRows: LiveSpaceDirectoryRow[] = MergeCommunitySpaceProjections({
    collabSpaces,
    communitySpaces,
  });
  const liveForumRows: LiveForumDirectoryRow[] = forumRows.map((f) => ({
    ID: f.ID,
    Name: f.Name,
    SpaceID: f.SpaceID ?? null,
    Description: f.Description ?? null,
  }));

  const loadedTopicTags = topicTagsResult.success ? topicTagsResult.rows : [];
  const streamSpaces = BuildDynamicSpaceDirectory({
    isOfflineDemoMode: false,
    spaces: liveSpaceRows,
    forums: liveForumRows,
  });
  const streamTopics = BuildDynamicTopicTags({
    isOfflineDemoMode: false,
    topicTags: loadedTopicTags,
  });

  const spaceNameEntries: Array<[string, string]> = [];
  for (const spaceItem of streamSpaces) {
    if (spaceItem.id !== 'all') {
      spaceNameEntries.push([spaceItem.id.toLowerCase(), spaceItem.name]);
    }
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

  const { spaceName, activeHeaderSpace } = resolveHeaderSpace({
    scopedSpaceId,
    fallbackSpaceName: params.fallbackSpaceName,
    collabNameById,
    collabSpaces,
    liveSpaceRows,
    streamSpaces,
  });

  return {
    stale: false,
    forumsSucceeded: forumsResult.success,
    forumsErrorMessage: forumsResult.errorMessage || null,
    forumNameById,
    snapshot: {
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
    },
  };
}

function resolveTypeRows(
  needsFallback: boolean,
  wave1Results: ReadonlyArray<PaginatedLoadResult<Wave1Row>>,
  index: number,
  engineRows: ReadonlyArray<TypeCodeRow>,
): ReadonlyArray<TypeCodeRow> {
  if (!needsFallback) {
    return engineRows;
  }
  const result = wave1Results[index] as PaginatedLoadResult<TypeCodeRow> | undefined;
  return result?.success ? (result.rows ?? []) : [];
}

function resolveHeaderSpace(params: {
  scopedSpaceId: string | null;
  fallbackSpaceName: string;
  collabNameById: ReadonlyMap<string, string>;
  collabSpaces: ReadonlyArray<CommunitySpaceRowProjection>;
  liveSpaceRows: ReadonlyArray<LiveSpaceDirectoryRow>;
  streamSpaces: ReadonlyArray<CommunitySpaceDirectoryItem>;
}): { spaceName: string; activeHeaderSpace: CommunitySpaceDirectoryItem | null } {
  if (params.scopedSpaceId) {
    const key = params.scopedSpaceId.toLowerCase();
    return {
      spaceName: params.collabNameById.get(key) ?? params.fallbackSpaceName,
      activeHeaderSpace: params.streamSpaces.find((s) => s.id.toLowerCase() === key) ?? null,
    };
  }
  const preferredSpace =
    params.liveSpaceRows.find((s) => /\b(commons|hub|community)\b/i.test(s.Name ?? '')) ??
    params.collabSpaces.find((s) => /\b(commons|hub|community)\b/i.test(s.Name ?? '')) ??
    (params.liveSpaceRows.length === 1 ? params.liveSpaceRows[0] : null);
  return {
    spaceName: preferredSpace?.Name ?? 'Community',
    activeHeaderSpace: preferredSpace
      ? (params.streamSpaces.find((s) => s.id.toLowerCase() === preferredSpace.ID.toLowerCase()) ?? null)
      : null,
  };
}
