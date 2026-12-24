import {
  CompositeKey,
  Metadata,
  RunView,
  type RunViewParams,
  type RunViewResult,
  type TransactionGroupBase,
  type UserInfo,
} from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { AssertValidUUID } from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumIdeaAllocationEntity,
  type mjBizAppsCommunityForumIdeaPostEntity,
  type mjBizAppsCommunityForumPostEntity,
} from '@mj-biz-apps/community-entities';

/** Canonical `PostType.Code` from `metadata/post-types/.post-types.json` for proposed ideation items. */
export const IDEA_POST_TYPE_CODE = 'idea-proposal' as const;

export interface IdeaAllocationAggregateRow {
  ID: string;
  IdeaPostID: string;
  PointsAllocated: number;
  QuadraticVotes: number;
}

export interface ComputedIdeaAggregate {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  totalPointsAllocated: number;
  effectiveQuadraticVotes: number;
  uniqueBackerCount: number;
}

export interface PaginatedLoadResult<TRow> {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  success: boolean;
  rows: TRow[];
  errorMessage?: string;
}

export interface AtomicAllocationResult {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  success: boolean;
  rolledBack: boolean;
  aggregate?: ComputedIdeaAggregate;
  errorMessage?: string;
}

const DEFAULT_PAGE_SIZE = 500;
const inFlightIdeaSaves = new Map<string, Promise<AtomicAllocationResult>>();

/** Computes exact idea totals from a full set of allocation rows, excluding withdrawn (`<= 0`) rows from backer count. */
export function ComputeIdeaAggregateFromAllocations(
  allocations: ReadonlyArray<Pick<IdeaAllocationAggregateRow, 'PointsAllocated' | 'QuadraticVotes'>>,
): ComputedIdeaAggregate {
  const backing = allocations.filter((a) => a.PointsAllocated > 0);
  return {
    totalPointsAllocated: backing.reduce((sum, a) => sum + a.PointsAllocated, 0),
    effectiveQuadraticVotes: backing.reduce((sum, a) => sum + a.QuadraticVotes, 0),
    uniqueBackerCount: backing.length,
  };
}

/** Computes a member's total spent points across all OTHER ideas belonging to the SAME campaign
 * (never summing allocations from unrelated campaigns and never bounded by UI page limits). */
export function ComputeCampaignWalletSpentOnOthers(params: {
  campaignIdeaIds: ReadonlySet<string>;
  userAllocations: ReadonlyArray<Pick<IdeaAllocationAggregateRow, 'IdeaPostID' | 'PointsAllocated'>>;
  excludeIdeaId: string | null;
}): number {
  let total = 0;
  for (const alloc of params.userAllocations) {
    if (params.excludeIdeaId && UUIDsEqual(alloc.IdeaPostID, params.excludeIdeaId)) {
      continue;
    }
    const inCampaign = Array.from(params.campaignIdeaIds).some((cid) => UUIDsEqual(cid, alloc.IdeaPostID));
    if (inCampaign && alloc.PointsAllocated > 0) {
      total += alloc.PointsAllocated;
    }
  }
  return total;
}

/** Paginates `RunView` in chunks of `pageSize` (default 500) so large ideas/wallets never silently truncate
 * at `MaxRows: 1000`. Fails CLOSED (`success: false`) on any failed page rather than returning partial `[]`. */
export async function LoadAllPaginatedRows<TRow>(params: {
  runView: RunView;
  entityName: string;
  extraFilter: string;
  fields?: string[];
  user: UserInfo;
  pageSize?: number;
}): Promise<PaginatedLoadResult<TRow>> {
  const pageSize = params.pageSize ?? DEFAULT_PAGE_SIZE;
  const rows: TRow[] = [];
  let startRow = 0;

  while (true) {
    const res = await params.runView.RunView<TRow>(
      {
        EntityName: params.entityName,
        ExtraFilter: params.extraFilter,
        ...(params.fields && params.fields.length > 0 ? { Fields: params.fields } : {}),
        ResultType: 'simple',
        StartRow: startRow,
        MaxRows: pageSize,
      },
      params.user,
    );
    if (!res?.Success) {
      return {
        success: false,
        rows: [],
        errorMessage: res?.ErrorMessage || `Failed loading ${params.entityName} (StartRow=${startRow}).`,
      };
    }
    const batch = res.Results ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    startRow += batch.length;
  }

  return { success: true, rows };
}

export interface PaginatedBatchQuerySpec {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  entityName: string;
  extraFilter: string;
  fields?: string[];
  orderBy?: string;
  pageSize?: number;
}

/**
 * Executes multiple independent paginated `RunView` queries in batched `rv.RunViews([...])`
 * round-trips (one `RunViews` call per page wave rather than N parallel `RunView` calls).
 * Fails CLOSED per query (`success: false`) if any page fails.
 */
export async function LoadAllPaginatedBatches<TRow extends object>(params: {
  runView: RunView;
  queries: ReadonlyArray<PaginatedBatchQuerySpec>;
  user: UserInfo;
}): Promise<Array<PaginatedLoadResult<TRow>>> {
  const count = params.queries.length;
  if (count === 0) {
    return [];
  }

  const states = params.queries.map((q) => ({
    query: q,
    pageSize: q.pageSize ?? DEFAULT_PAGE_SIZE,
    startRow: 0,
    rows: [] as TRow[],
    done: false,
    failed: false,
    errorMessage: undefined as string | undefined,
  }));

  while (true) {
    const activeIndices: number[] = [];
    const batchParams: RunViewParams[] = [];

    for (let i = 0; i < states.length; i += 1) {
      const s = states[i];
      if (s.done) continue;
      activeIndices.push(i);
      batchParams.push({
        EntityName: s.query.entityName,
        ExtraFilter: s.query.extraFilter,
        ...(s.query.fields && s.query.fields.length > 0 ? { Fields: s.query.fields } : {}),
        ...(s.query.orderBy ? { OrderBy: s.query.orderBy } : {}),
        ResultType: 'simple',
        StartRow: s.startRow,
        MaxRows: s.pageSize,
      });
    }

    if (activeIndices.length === 0) {
      break;
    }

    const results: RunViewResult<TRow>[] = await params.runView.RunViews<TRow>(batchParams, params.user);

    for (let b = 0; b < activeIndices.length; b += 1) {
      const idx = activeIndices[b];
      const s = states[idx];
      const res = results?.[b];
      if (!res?.Success) {
        s.done = true;
        s.failed = true;
        s.rows = [];
        s.errorMessage = res?.ErrorMessage || `Failed loading ${s.query.entityName} (StartRow=${s.startRow}).`;
        continue;
      }
      const batch = res.Results ?? [];
      s.rows.push(...batch);
      if (batch.length < s.pageSize) {
        s.done = true;
      } else {
        s.startRow += batch.length;
      }
    }
  }

  return states.map((s) =>
    s.failed
      ? { success: false, rows: [], errorMessage: s.errorMessage }
      : { success: true, rows: s.rows },
  );
}

/** Serializes, fails closed on aggregate read errors, and rolls back the allocation row if either
 * loading authoritative allocations or persisting the `ForumIdeaPost` aggregate fails (`CR-21`). */
export function PersistIdeaAllocationAtomic(params: {
  ideaPostId: string;
  user: UserInfo;
  pointsAllocated: number;
  effectiveVotes: number;
}): Promise<AtomicAllocationResult> {
  const lockKey = `${params.ideaPostId.trim().toLowerCase()}:${params.user.ID.trim().toLowerCase()}`;
  const prior = inFlightIdeaSaves.get(lockKey);
  const next = (prior ? prior.catch(() => undefined) : Promise.resolve()).then(() =>
    executePersistIdeaAllocationAtomic(params),
  );
  inFlightIdeaSaves.set(lockKey, next);
  return next.finally(() => {
    if (inFlightIdeaSaves.get(lockKey) === next) {
      inFlightIdeaSaves.delete(lockKey);
    }
  });
}

async function tryCreateTransactionGroup(md: Metadata): Promise<TransactionGroupBase | null> {
  if (typeof md.CreateTransactionGroup !== 'function') {
    return null;
  }
  const provider = Metadata.Provider;
  if (!provider || typeof provider.CreateTransactionGroup !== 'function') {
    return null;
  }
  try {
    return await md.CreateTransactionGroup();
  } catch {
    return null;
  }
}

async function executePersistIdeaAllocationAtomic(params: {
  ideaPostId: string;
  user: UserInfo;
  pointsAllocated: number;
  effectiveVotes: number;
}): Promise<AtomicAllocationResult> {
  AssertValidUUID(params.ideaPostId, 'ideaPostId');
  AssertValidUUID(params.user.ID, 'user.ID');

  const md = new Metadata();
  const rv = Metadata.Provider ? RunView.FromMetadataProvider(Metadata.Provider) : new RunView();

  // 1. Read existing user allocation so we know exact prior values for rollback if needed
  const existingResult = await rv.RunView<IdeaAllocationAggregateRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
      ExtraFilter: `IdeaPostID = '${params.ideaPostId}' AND UserID = '${params.user.ID}'`,
      Fields: ['ID', 'IdeaPostID', 'PointsAllocated', 'QuadraticVotes'],
      ResultType: 'simple',
      MaxRows: 1,
    },
    params.user,
  );
  if (!existingResult?.Success) {
    return {
      success: false,
      rolledBack: false,
      errorMessage: existingResult?.ErrorMessage || 'Could not inspect existing allocation before saving.',
    };
  }

  const existingRow = existingResult.Results?.[0] ?? null;
  const isWithdrawal = params.pointsAllocated <= 0;

  if (isWithdrawal && !existingRow) {
    const otherRowsResult = await LoadAllPaginatedRows<IdeaAllocationAggregateRow>({
      runView: rv,
      entityName: COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
      extraFilter: `IdeaPostID = '${params.ideaPostId}'`,
      fields: ['ID', 'IdeaPostID', 'PointsAllocated', 'QuadraticVotes'],
      user: params.user,
    });
    if (!otherRowsResult.success) {
      return { success: false, rolledBack: false, errorMessage: otherRowsResult.errorMessage };
    }
    return {
      success: true,
      rolledBack: false,
      aggregate: ComputeIdeaAggregateFromAllocations(otherRowsResult.rows),
    };
  }

  const allocation = existingRow
    ? await md.GetEntityObject<mjBizAppsCommunityForumIdeaAllocationEntity>(
        COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
        CompositeKey.FromID(existingRow.ID),
        params.user,
      )
    : await md.GetEntityObject<mjBizAppsCommunityForumIdeaAllocationEntity>(
        COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
        params.user,
      );
  if (!allocation) {
    return {
      success: false,
      rolledBack: false,
      errorMessage: `Could not load Forum Idea Allocation entity for idea ${params.ideaPostId}.`,
    };
  }

  if (!isWithdrawal) {
    if (!existingRow) {
      allocation.IdeaPostID = params.ideaPostId;
      allocation.UserID = params.user.ID;
    }
    allocation.PointsAllocated = params.pointsAllocated;
    allocation.QuadraticVotes = params.effectiveVotes;
  }

  const txGroup = await tryCreateTransactionGroup(md);
  if (txGroup) {
    const otherRowsResult = await LoadAllPaginatedRows<IdeaAllocationAggregateRow>({
      runView: rv,
      entityName: COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
      extraFilter: `IdeaPostID = '${params.ideaPostId}'`,
      fields: ['ID', 'IdeaPostID', 'PointsAllocated', 'QuadraticVotes'],
      user: params.user,
    });
    if (!otherRowsResult.success) {
      return { success: false, rolledBack: false, errorMessage: otherRowsResult.errorMessage };
    }

    const mergedRows = otherRowsResult.rows.filter((r) => !UUIDsEqual(r.ID, allocation.ID));
    if (!isWithdrawal) {
      mergedRows.push({
        ID: allocation.ID,
        IdeaPostID: params.ideaPostId,
        PointsAllocated: params.pointsAllocated,
        QuadraticVotes: params.effectiveVotes,
      });
    }
    const aggregate = ComputeIdeaAggregateFromAllocations(mergedRows);

    const ideaPost = await md.GetEntityObject<mjBizAppsCommunityForumIdeaPostEntity>(
      COMMUNITY_ENTITY_NAMES.ForumIdeaPosts,
      CompositeKey.FromID(params.ideaPostId),
      params.user,
    );
    if (!ideaPost) {
      return {
        success: false,
        rolledBack: false,
        errorMessage: `Forum Idea Post ${params.ideaPostId} not found.`,
      };
    }
    ideaPost.TotalPointsAllocated = aggregate.totalPointsAllocated;
    ideaPost.EffectiveQuadraticVotes = aggregate.effectiveQuadraticVotes;
    ideaPost.UniqueBackerCount = aggregate.uniqueBackerCount;

    allocation.TransactionGroup = txGroup;
    ideaPost.TransactionGroup = txGroup;
    const allocQueued = isWithdrawal ? await allocation.Delete() : await allocation.Save();
    const postQueued = allocQueued ? await ideaPost.Save() : false;
    const committed = allocQueued && postQueued ? await txGroup.Submit() : false;
    if (!committed) {
      return {
        success: false,
        rolledBack: true,
        errorMessage: 'Transactional allocation + aggregate commit failed.',
      };
    }
    return { success: true, rolledBack: false, aggregate };
  }

  // Non-transactional fallback: mutate or delete allocation, compute fail-closed paginated
  // aggregate, and explicitly revert/re-create on any subsequent failure (never saving PointsAllocated = 0).
  const allocMutated = isWithdrawal ? await allocation.Delete() : await allocation.Save();
  if (!allocMutated) {
    return {
      success: false,
      rolledBack: false,
      errorMessage: isWithdrawal ? 'Failed deleting withdrawn Forum Idea Allocation.' : 'Failed saving Forum Idea Allocation.',
    };
  }

  const revertAllocation = async (): Promise<void> => {
    try {
      if (isWithdrawal && existingRow) {
        const restored = await md.GetEntityObject<mjBizAppsCommunityForumIdeaAllocationEntity>(
          COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
          params.user,
        );
        if (restored) {
          restored.ID = existingRow.ID;
          restored.IdeaPostID = params.ideaPostId;
          restored.UserID = params.user.ID;
          restored.PointsAllocated = existingRow.PointsAllocated;
          restored.QuadraticVotes = existingRow.QuadraticVotes;
          await restored.Save();
        }
      } else if (existingRow) {
        allocation.PointsAllocated = existingRow.PointsAllocated;
        allocation.QuadraticVotes = existingRow.QuadraticVotes;
        await allocation.Save();
      } else if (typeof allocation.Delete === 'function') {
        await allocation.Delete();
      }
    } catch {
      // Best-effort rollback when provider has no TransactionGroup
    }
  };

  const allRowsResult = await LoadAllPaginatedRows<IdeaAllocationAggregateRow>({
    runView: rv,
    entityName: COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations,
    extraFilter: `IdeaPostID = '${params.ideaPostId}'`,
    fields: ['ID', 'IdeaPostID', 'PointsAllocated', 'QuadraticVotes'],
    user: params.user,
  });
  if (!allRowsResult.success) {
    await revertAllocation();
    return {
      success: false,
      rolledBack: true,
      errorMessage: allRowsResult.errorMessage ?? 'Aggregate read failed — allocation reverted.',
    };
  }

  const aggregate = ComputeIdeaAggregateFromAllocations(allRowsResult.rows);
  const ideaPost = await md.GetEntityObject<mjBizAppsCommunityForumIdeaPostEntity>(
    COMMUNITY_ENTITY_NAMES.ForumIdeaPosts,
    CompositeKey.FromID(params.ideaPostId),
    params.user,
  );
  if (!ideaPost) {
    await revertAllocation();
    return {
      success: false,
      rolledBack: true,
      errorMessage: `Forum Idea Post ${params.ideaPostId} not found — allocation reverted.`,
    };
  }
  ideaPost.TotalPointsAllocated = aggregate.totalPointsAllocated;
  ideaPost.EffectiveQuadraticVotes = aggregate.effectiveQuadraticVotes;
  ideaPost.UniqueBackerCount = aggregate.uniqueBackerCount;

  const postSaved = await ideaPost.Save();
  if (!postSaved) {
    await revertAllocation();
    return {
      success: false,
      rolledBack: true,
      errorMessage: 'Failed saving Forum Idea Post aggregate — allocation reverted.',
    };
  }

  return { success: true, rolledBack: false, aggregate };
}

export interface ProposeIdeaPersistenceResult {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  success: boolean;
  postId?: string;
  errorMessage?: string;
}

/**
 * Persists a newly proposed idea (`ForumPost` + `ForumIdeaPost` extension row) using the
 * authoritative `idea-proposal` PostType, rolling back the base `ForumPost` if creating the
 * `ForumIdeaPost` subtype fails.
 */
export async function PersistProposedIdea(params: {
  forumId: string;
  postTypeId: string | null;
  title: string;
  summary: string;
  user: UserInfo;
}): Promise<ProposeIdeaPersistenceResult> {
  if (!params.postTypeId) {
    return {
      success: false,
      errorMessage: `PostType "${IDEA_POST_TYPE_CODE}" is not configured — cannot propose idea.`,
    };
  }

  const md = new Metadata();
  const post = await md.GetEntityObject<mjBizAppsCommunityForumPostEntity>(
    COMMUNITY_ENTITY_NAMES.ForumPosts,
    params.user,
  );
  const ideaPost = await md.GetEntityObject<mjBizAppsCommunityForumIdeaPostEntity>(
    COMMUNITY_ENTITY_NAMES.ForumIdeaPosts,
    params.user,
  );
  if (!post || !ideaPost) {
    return { success: false, errorMessage: 'Could not instantiate Idea entities.' };
  }

  post.ForumID = params.forumId;
  post.AuthorUserID = params.user.ID;
  post.PostTypeID = params.postTypeId;
  post.Title = params.title;
  post.BodyMarkdown = params.summary;
  post.Status = 'Published';
  const postSaved = await post.Save();
  if (!postSaved) {
    return {
      success: false,
      errorMessage: post.LatestResult?.CompleteMessage || 'Failed to save Forum Post for proposed idea.',
    };
  }

  ideaPost.ID = post.ID;
  ideaPost.IdeaStatus = 'Under Consideration';
  ideaPost.TotalPointsAllocated = 0;
  ideaPost.EffectiveQuadraticVotes = 0;
  ideaPost.UniqueBackerCount = 0;
  const ideaSaved = await ideaPost.Save();
  if (!ideaSaved) {
    await post.Delete().catch(() => false);
    return {
      success: false,
      errorMessage:
        ideaPost.LatestResult?.CompleteMessage ||
        'Failed to save Forum Idea Post subtype — rolled back base post.',
    };
  }

  return { success: true, postId: post.ID };
}
