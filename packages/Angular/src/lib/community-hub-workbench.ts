import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import type {
  mjBizAppsCommunityForumArtifactPostEntity,
} from '@mj-biz-apps/community-entities';
import type { ResolvedCommunityArtifactMetadata } from './community-artifact-viewer.ts';
import type {
  IdeationIdeaDisplayInput,
  LivingDocDisplayInput,
  QaCanonDisplayInput,
} from '@mj-biz-apps/community-ng-widgets/pure';

/**
 * Backward-compatible promotion bridge re-exporting pure, Explorer-free Community display,
 * badge, metric, and filter helpers from `@mj-biz-apps/community-ng-widgets` (`L1/L2` layer).
 */
export {
  CalculateSlaCapacitySpec,
  ComputeIdeaPointPresets,
  ComputeIdeationWalletSummary,
  ComputeQaCanonStats,
  ComputeQuadraticEffectiveVotes,
  DEFAULT_CAMPAIGN_BUDGET_POINTS,
  FilterLivingDocItems,
  FilterQaCanonItems,
  GetEpistemicBadgeTone,
  GetLivingDocTypeMeta,
  IsCanonVerifiedQa,
  MatchesQaCanonFilter,
  NormalizeCampaignBudget,
  ResolveVisibleLivingDoc,
  ResolveVisibleQaItem,
  SyncLivingDocSelection,
  SyncQaSelection,
  type IdeationWalletSummary,
  type LivingDocFilterKey,
  type LivingDocTypeMeta,
  type QaCanonFilterKey,
  type QaCanonStats,
  type SavedCapacityPreset,
  type SlaCapacityInput,
  type SlaCapacityResult,
} from '@mj-biz-apps/community-ng-widgets/pure';

export interface QaCanonItemInput extends QaCanonDisplayInput {
  attachments?: CommunityAttachmentItem[];
}

export interface IdeationIdeaInput extends IdeationIdeaDisplayInput {
  attachments?: CommunityAttachmentItem[];
}

export interface LivingDocItemInput extends LivingDocDisplayInput {
  artifactId?: string | null;
  pinnedArtifactVersionId?: string | null;
  pinnedVersionNumber?: number | null;
  artifactModality?: mjBizAppsCommunityForumArtifactPostEntity['ArtifactModality'] | null;
  collaborationMode?: mjBizAppsCommunityForumArtifactPostEntity['CollaborationMode'] | null;
  artifactMetadata?: ResolvedCommunityArtifactMetadata | null;
  isArtifactPost?: boolean;
  attachments?: CommunityAttachmentItem[];
}
