import {
  DEMO_ACCESSIBLE_ARTIFACTS,
  type AccessibleArtifactCatalogItem,
} from './community-attachment-picker.ts';
import {
  BuildDynamicSpaceDirectory,
  BuildDynamicTopicTags,
  SEEDED_COMMUNITY_SESSIONS,
  type CommunitySessionItem,
  type CommunitySpaceDirectoryItem,
} from './community-hub-commons.ts';
import {
  DEFAULT_CAMPAIGN,
  SEEDED_FEED_POSTS_FALLBACK,
  SEEDED_IDEATION_FALLBACK,
  SEEDED_LIVING_DOCS_FALLBACK,
  SEEDED_QA_CANON_FALLBACK,
  type CommunityHubCampaign,
  type CommunityHubFeedPost,
  type CommunityHubIdeaItem,
  type CommunityHubLivingDocItem,
  type CommunityHubQACanonItem,
} from './community-hub-models.ts';

export interface SeededHubFallbackState {
  currentUserId: string;
  accessibleArtifacts: AccessibleArtifactCatalogItem[];
  streamSpaces: CommunitySpaceDirectoryItem[];
  streamTopics: string[];
  sessions: CommunitySessionItem[];
  campaigns: CommunityHubCampaign[];
  selectedCampaignId: string;
  feedPosts: CommunityHubFeedPost[];
  selectedFeedPostId: string | null;
  qaCanonItems: CommunityHubQACanonItem[];
  selectedQaId: string | null;
  ideationItems: CommunityHubIdeaItem[];
  livingDocItems: CommunityHubLivingDocItem[];
}

export function buildSeededHubFallbackState(): SeededHubFallbackState {
  const feedPosts = SEEDED_FEED_POSTS_FALLBACK.map((p) => ({ ...p }));
  const qaCanonItems = SEEDED_QA_CANON_FALLBACK.map((q) => ({ ...q }));
  return {
    currentUserId: 'demo-member',
    accessibleArtifacts: [...DEMO_ACCESSIBLE_ARTIFACTS],
    streamSpaces: BuildDynamicSpaceDirectory({ isOfflineDemoMode: true }),
    streamTopics: BuildDynamicTopicTags({ isOfflineDemoMode: true }),
    sessions: SEEDED_COMMUNITY_SESSIONS.map((s) => ({ ...s })),
    campaigns: [{ ...DEFAULT_CAMPAIGN }],
    selectedCampaignId: DEFAULT_CAMPAIGN.id,
    feedPosts,
    selectedFeedPostId: feedPosts[0]?.id ?? null,
    qaCanonItems,
    selectedQaId: qaCanonItems[0]?.id ?? null,
    ideationItems: SEEDED_IDEATION_FALLBACK.map((i) => ({ ...i })),
    livingDocItems: SEEDED_LIVING_DOCS_FALLBACK.map((d) => ({ ...d })),
  };
}
