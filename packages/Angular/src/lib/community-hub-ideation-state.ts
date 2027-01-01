import { Metadata, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
  ComputeCampaignWalletSpentOnOthers,
  IDEA_POST_TYPE_CODE,
  PersistProposedIdea,
  type IdeaAllocationAggregateRow,
} from './community-hub-ideation.ts';
import {
  DEFAULT_CAMPAIGN,
  NO_ACTIVE_CAMPAIGN,
  type CommunityHubCampaign,
  type CommunityHubIdeaItem,
} from './community-hub-models.ts';
import { ensurePostTypesLoaded } from './community-hub-qa-ideation.ts';
import {
  ComputeIdeationWalletSummary,
  ComputeIdeaPointPresets,
  DEFAULT_CAMPAIGN_BUDGET_POINTS,
  NormalizeCampaignBudget,
  type IdeationWalletSummary,
} from './community-hub-workbench.ts';

export function resolveActiveCampaign(params: {
  campaigns: ReadonlyArray<CommunityHubCampaign>;
  selectedCampaignId: string | null;
  isOfflineDemoMode: boolean;
}): CommunityHubCampaign {
  if (params.campaigns.length === 0) {
    return params.isOfflineDemoMode ? DEFAULT_CAMPAIGN : NO_ACTIVE_CAMPAIGN;
  }
  const selected =
    params.campaigns.find(
      (c) => params.selectedCampaignId && UUIDsEqual(c.id, params.selectedCampaignId),
    ) ?? params.campaigns[0];
  const normalizedBudget = NormalizeCampaignBudget(
    selected.budgetPoints,
    DEFAULT_CAMPAIGN_BUDGET_POINTS,
  );
  return normalizedBudget === selected.budgetPoints
    ? selected
    : { ...selected, budgetPoints: normalizedBudget };
}

export function filterVisibleIdeationItems(
  ideationItems: ReadonlyArray<CommunityHubIdeaItem>,
  activeCampaignId: string,
): CommunityHubIdeaItem[] {
  if (!activeCampaignId) {
    return [];
  }
  return ideationItems.filter((item) => UUIDsEqual(item.campaignId, activeCampaignId));
}

export function computeCampaignWalletSummary(params: {
  hasActiveCampaign: boolean;
  isOfflineDemoMode: boolean;
  visibleItems: ReadonlyArray<CommunityHubIdeaItem>;
  budgetPoints: number;
}): IdeationWalletSummary {
  if (!params.hasActiveCampaign && !params.isOfflineDemoMode) {
    return {
      budgetPoints: 0,
      spentPoints: 0,
      remainingPoints: 0,
      utilizationPct: 0,
      backedIdeasCount: 0,
    };
  }
  return ComputeIdeationWalletSummary([...params.visibleItems], params.budgetPoints);
}

export function computeSelectedIdeaPointPresets(params: {
  selectedIdea: CommunityHubIdeaItem | null;
  activeCampaign: CommunityHubCampaign;
  currentPoints: number;
  remainingBudget: number;
}): number[] {
  if (!params.selectedIdea) {
    return [];
  }
  return ComputeIdeaPointPresets({
    mode: params.activeCampaign.allocationMode,
    currentPoints: params.currentPoints,
    remainingBudget: params.remainingBudget,
    maxPointsPerIdea: params.activeCampaign.maxPointsPerIdea,
    budgetPoints: params.activeCampaign.budgetPoints,
  });
}

export function computePointsSpentOnOtherIdeas(params: {
  ideationItems: ReadonlyArray<CommunityHubIdeaItem>;
  activeCampaignId: string;
  allUserAllocations: ReadonlyArray<IdeaAllocationAggregateRow>;
  selectedIdeaId: string | null;
}): number {
  const campaignIdeas = params.ideationItems.filter((i) =>
    UUIDsEqual(i.campaignId, params.activeCampaignId),
  );
  const campaignIdeaIds = new Set(campaignIdeas.map((i) => i.id));
  if (params.allUserAllocations.length > 0 && campaignIdeaIds.size > 0) {
    return ComputeCampaignWalletSpentOnOthers({
      campaignIdeaIds,
      userAllocations: params.allUserAllocations,
      excludeIdeaId: params.selectedIdeaId,
    });
  }
  return campaignIdeas
    .filter((i) => i.id !== params.selectedIdeaId)
    .reduce((sum, i) => sum + i.myPointsAllocated, 0);
}

export async function proposeIdeaViaProvider(params: {
  title: string;
  summary: string;
  activeCampaign: CommunityHubCampaign;
  hasActiveCampaign: boolean;
  postTypeIdByCode: Map<string, string>;
}): Promise<{
  item: CommunityHubIdeaItem | null;
  ideationError: string | null;
  persistenceError: string | null;
}> {
  const title = params.title.trim();
  if (!title) {
    return { item: null, ideationError: null, persistenceError: null };
  }
  const summary = params.summary.trim() || 'Community member proposal.';
  const created: CommunityHubIdeaItem = {
    id: crypto.randomUUID(),
    campaignId: params.activeCampaign.id,
    title,
    summary,
    totalPointsAllocated: 0,
    effectiveQuadraticVotes: 0,
    myPointsAllocated: 0,
    myEffectiveVotes: 0,
  };
  const provider = Metadata.Provider;
  const user: UserInfo | undefined = provider?.CurrentUser;
  if (provider && !user?.ID) {
    return {
      item: null,
      ideationError: null,
      persistenceError: 'Unable to propose idea: no authenticated user in active session.',
    };
  }
  if (provider && user) {
    if (!params.hasActiveCampaign) {
      return {
        item: null,
        ideationError:
          'No ideation campaign is configured for this community space — cannot propose idea.',
        persistenceError: null,
      };
    }
    try {
      await ensurePostTypesLoaded(params.postTypeIdByCode, user);
      const resolvePostTypeId = (code: string): string | null =>
        params.postTypeIdByCode.get(code.trim().toLowerCase()) ?? null;
      const postTypeId = resolvePostTypeId(IDEA_POST_TYPE_CODE);
      const persisted = await PersistProposedIdea({
        forumId: params.activeCampaign.id,
        postTypeId,
        title,
        summary,
        user,
      });
      if (!persisted.success || !persisted.postId) {
        return {
          item: null,
          ideationError: persisted.errorMessage ?? 'Failed to save proposed idea.',
          persistenceError: null,
        };
      }
      created.id = persisted.postId;
    } catch (err) {
      return {
        item: null,
        ideationError: err instanceof Error ? err.message : 'Failed to save proposed idea.',
        persistenceError: null,
      };
    }
  }
  return { item: created, ideationError: null, persistenceError: null };
}
