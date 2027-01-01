import type {
  CommunityAttachmentItem,
  IdeationAllocationMode,
} from '@mj-biz-apps/community-core';
import type {
  mjBizAppsCommunityForumAnswerPostEntity,
  mjBizAppsCommunityForumArtifactPostEntity,
  mjBizAppsCommunityForumInteractivePostEntity,
  mjBizAppsCommunityForumPostEntity,
} from '@mj-biz-apps/community-entities';
import type { ResolvedCommunityArtifactMetadata } from './community-artifact-viewer.ts';
import { DEMO_SEED_ATTACHMENTS } from './community-attachment-demo.ts';
import type { CommunityCommonsReply } from './community-hub-commons.types.ts';
import type { CommunityHubTabKey } from './community-hub-preferences.ts';

export interface CommunityHubTabDefinition {
  key: CommunityHubTabKey;
  label: string;
  icon: string;
}

/** The 5 Community Hub tabs, in display order. */
export const COMMUNITY_HUB_TABS: ReadonlyArray<CommunityHubTabDefinition> = [
  { key: 'knowledge-stream', label: 'Feed', icon: 'fa-solid fa-house' },
  { key: 'qa-canon-workbench', label: 'Q&A', icon: 'fa-solid fa-circle-question' },
  { key: 'quadratic-ideation-wallet', label: 'Ideas', icon: 'fa-solid fa-lightbulb' },
  {
    key: 'living-co-authoring',
    label: 'Playbooks',
    icon: 'fa-solid fa-book-open',
  },
  {
    key: 'media-library',
    label: 'Library',
    icon: 'fa-solid fa-photo-film',
  },
];

export interface CommunityHubQACanonItem {
  id: string;
  questionPostId: string | null;
  forumId?: string | null;
  title: string;
  bodyMarkdown: string;
  epistemicStatus: mjBizAppsCommunityForumAnswerPostEntity['AIEpistemicStatus'];
  confidenceScore: number | null;
  isAccepted: boolean;
  reactionScore?: number | null;
  replyCount?: number | null;
  promotedToSpaceId?: string | null;
  attachments?: CommunityAttachmentItem[];
}

export interface CommunityHubIdeaItem {
  id: string;
  campaignId: string;
  title: string;
  summary: string;
  totalPointsAllocated: number;
  effectiveQuadraticVotes: number;
  /** The CURRENT user's own prior allocation on this idea (0 if they have not backed it yet). */
  myPointsAllocated: number;
  myEffectiveVotes: number;
  promotedToSpaceId?: string | null;
  attachments?: CommunityAttachmentItem[];
}

export interface CommunityHubLivingDocItem {
  id: string;
  forumId?: string | null;
  title: string;
  bodyMarkdown: string;
  postTypeCode: 'collaborative-doc' | 'collaborative-sheet' | 'collaborative-deck' | 'interactive-experience';
  experienceKind?: mjBizAppsCommunityForumInteractivePostEntity['ExperienceKind'] | null;
  artifactId?: string | null;
  pinnedArtifactVersionId?: string | null;
  pinnedVersionNumber?: number | null;
  artifactModality?: mjBizAppsCommunityForumArtifactPostEntity['ArtifactModality'] | null;
  collaborationMode?: mjBizAppsCommunityForumArtifactPostEntity['CollaborationMode'] | null;
  artifactMetadata?: ResolvedCommunityArtifactMetadata | null;
  isArtifactPost?: boolean;
  reactionScore?: number | null;
  replyCount?: number | null;
  promotedToSpaceId?: string | null;
  attachments?: CommunityAttachmentItem[];
}

export interface CommunityHubFeedPost {
  id: string;
  forumId?: string | null;
  title: string;
  bodyMarkdown: string;
  status: mjBizAppsCommunityForumPostEntity['Status'];
  authorName?: string | null;
  authorRole?: string | null;
  replyCount?: number | null;
  reactionScore?: number | null;
  promotedToSpaceId?: string | null;
  attachments?: CommunityAttachmentItem[];
}

/** An Ideation Campaign's wallet rules (`ForumIdeaCampaign` IS-A `Forum`), bound onto the
 * Quadratic Voting slider per selected campaign so cross-campaign wallets never bleed together. */
export interface CommunityHubCampaign {
  id: string;
  name: string;
  allocationMode: IdeationAllocationMode;
  budgetPoints: number;
  maxPointsPerIdea: number | null;
}

export interface ForumRow {
  ID: string;
  Name: string;
  SpaceID?: string | null;
  ForumTypeID?: string | null;
  Status?: string | null;
  PostingPolicy?: string | null;
  Description?: string | null;
}

export interface ForumPostRow {
  ID: string;
  ForumID: string;
  Title: string | null;
  BodyMarkdown: string;
  Status: mjBizAppsCommunityForumPostEntity['Status'];
  AuthorUserID?: string | null;
  ReplyCount?: number | null;
  ReactionScore?: number | null;
  PromotedToSpaceID?: string | null;
}

export interface ForumReplyRow {
  ID: string;
  RootPostID: string | null;
  ParentPostID: string | null;
  AuthorUserID?: string | null;
  BodyMarkdown: string;
  Status: mjBizAppsCommunityForumPostEntity['Status'];
  ReactionScore?: number | null;
}

export interface ForumPostTagRow {
  ID: string;
  PostID: string;
  TopicTagID: string;
}

export interface ForumPostReactionRow {
  ID: string;
  PostID: string;
}

export interface AnswerPostRow {
  ID: string;
  QuestionPostID: string;
  AIEpistemicStatus: mjBizAppsCommunityForumAnswerPostEntity['AIEpistemicStatus'];
  AIConfidenceScore: number | null;
  IsAcceptedByAuthor: boolean;
}

export interface IdeaPostRow {
  ID: string;
  TotalPointsAllocated: number;
  EffectiveQuadraticVotes: number;
}

export interface IdeaCampaignRow {
  ID: string;
  AllocationMode: IdeationAllocationMode;
  DefaultBudgetPoints: number;
  MaxPointsPerIdea: number | null;
}

export interface SubtypeIdRow {
  ID: string;
}

export interface ArtifactSubtypeRow {
  ID: string;
  ArtifactID: string;
  PinnedArtifactVersionID: string | null;
  ArtifactModality: mjBizAppsCommunityForumArtifactPostEntity['ArtifactModality'] | null;
  CollaborationMode: mjBizAppsCommunityForumArtifactPostEntity['CollaborationMode'] | null;
}

export interface InteractiveSubtypeRow {
  ID: string;
  ComponentArtifactID: string | null;
  PinnedArtifactVersionID: string | null;
  ExperienceKind: mjBizAppsCommunityForumInteractivePostEntity['ExperienceKind'] | null;
}

export const DEFAULT_CAMPAIGN: CommunityHubCampaign = {
  id: 'seed-campaign-1',
  name: 'Product Roadmap Q1',
  allocationMode: 'Quadratic',
  budgetPoints: 100,
  maxPointsPerIdea: 40,
};

export const NO_ACTIVE_CAMPAIGN: CommunityHubCampaign = {
  id: '',
  name: 'No Active Campaign',
  allocationMode: 'Quadratic',
  budgetPoints: 0,
  maxPointsPerIdea: null,
};

export const SEEDED_FEED_POSTS_FALLBACK: CommunityHubFeedPost[] = [
  {
    id: 'seed-feed-1',
    title: 'Zero-Downtime API Key Rotation & Multi-Region Rollover Guide',
    bodyMarkdown:
      'Provision a secondary client secret, roll worker secrets across active regions, verify lease telemetry, and revoke legacy keys after one lease interval.',
    status: 'Published',
    attachments: DEMO_SEED_ATTACHMENTS.feedRotation,
  },
];

export const SEEDED_QA_CANON_FALLBACK: CommunityHubQACanonItem[] = [
  {
    id: 'seed-answer-1',
    questionPostId: 'seed-question-1',
    title: 'How do I rotate my API key without downtime?',
    bodyMarkdown:
      'Mint a secondary client secret, deploy the dual-key config to workers, then revoke the legacy secret after one lease interval.',
    epistemicStatus: 'Canon Verified',
    confidenceScore: 0.94,
    isAccepted: true,
    attachments: DEMO_SEED_ATTACHMENTS.qaRotation,
  },
];

export const SEEDED_IDEATION_FALLBACK: CommunityHubIdeaItem[] = [
  {
    id: 'seed-idea-1',
    campaignId: DEFAULT_CAMPAIGN.id,
    title: 'Add webhook signing secrets rotation API',
    summary: 'Zero-downtime dual active signing secrets via Admin API and CLI.',
    totalPointsAllocated: 61,
    effectiveQuadraticVotes: 11,
    myPointsAllocated: 0,
    myEffectiveVotes: 0,
    attachments: DEMO_SEED_ATTACHMENTS.ideaSigning,
  },
];

export const SEEDED_LIVING_DOCS_FALLBACK: CommunityHubLivingDocItem[] = [
  {
    id: 'seed-doc-1',
    title: 'OAuth2 Partner Onboarding Playbook',
    bodyMarkdown: 'Configure PKCE callback URLs and enable automated token rotation alerts across partner environments.',
    postTypeCode: 'collaborative-doc',
    artifactId: 'A1000001-0000-4000-8000-000000000001',
    pinnedArtifactVersionId: 'A1000001-0000-4000-8000-000000000101',
    pinnedVersionNumber: 2,
    artifactModality: 'Document',
    collaborationMode: 'Suggest',
    isArtifactPost: true,
    attachments: DEMO_SEED_ATTACHMENTS.livingPlaybook,
  },
  {
    id: 'seed-form-1',
    title: 'Partner Readiness Check-In Form',
    bodyMarkdown: 'Inline member readiness check-in form.',
    postTypeCode: 'collaborative-sheet',
  },
  {
    id: 'seed-interactive-1',
    title: 'Platform Trivia: Test Your Onboarding Knowledge',
    bodyMarkdown: 'Interactive knowledge check running inside an isolated sandbox.',
    postTypeCode: 'interactive-experience',
    experienceKind: 'Trivia',
    artifactId: 'A1000001-0000-4000-8000-000000000002',
    pinnedArtifactVersionId: 'A1000001-0000-4000-8000-000000000201',
    pinnedVersionNumber: 1,
    isArtifactPost: true,
  },
];

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildMiniAppSrcdoc(title: string, kind: string): string {
  const safeTitle = escapeHtml(title);
  const safeKind = escapeHtml(kind);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  body { font-family: system-ui, sans-serif; margin: 16px; background: Canvas; color: CanvasText; }
  .card { border: 1px solid currentColor; border-radius: 8px; padding: 14px; }
  .opts { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; }
  button { padding: 8px 12px; border-radius: 6px; border: 1px solid currentColor; background: ButtonFace; color: ButtonText; cursor: pointer; text-align: left; }
  .score { font-weight: 600; margin-top: 8px; }
</style>
</head>
<body>
  <div class="card">
    <h2 style="margin:0 0 6px 0;font-size:16px;">${safeTitle} (${safeKind})</h2>
    <p style="margin:0 0 8px 0;font-size:13px;">Check your understanding: which security pattern allows zero-downtime key rotation?</p>
    <div class="opts">
      <button type="button" onclick="pick(false)">A) Delete existing key immediately before issuing a replacement</button>
      <button type="button" onclick="pick(true)">B) Dual-active grace window with rolling cutover before revocation</button>
      <button type="button" onclick="pick(false)">C) Disable TLS certificate validation during rollover</button>
    </div>
    <p id="out" class="score" aria-live="polite">Select an option above to score this mini-app.</p>
  </div>
  <script>
    function pick(correct) {
      var out = document.getElementById('out');
      out.textContent = correct ? 'Score: 100% — Correct! Dual-active grace window prevents service interruption.' : 'Not quite — try enabling overlapping active keys before revocation.';
    }
  </script>
</body>
</html>`;
}

export function normalizeEpistemicStatus(
  raw: string,
): mjBizAppsCommunityForumAnswerPostEntity['AIEpistemicStatus'] {
  switch (raw.trim()) {
    case 'Canon Verified':
      return 'Canon Verified';
    case 'Conflicts With Canon':
      return 'Conflicts With Canon';
    case 'Novel Insight':
      return 'Novel Insight';
    case 'Partially Outdated':
      return 'Partially Outdated';
    default:
      return null;
  }
}

export function mapForumReplyRow(
  row: ForumReplyRow,
  currentUserId: string,
  currentUserName: string | null | undefined,
  attachmentsByPostId: ReadonlyMap<string, CommunityAttachmentItem[]>,
): CommunityCommonsReply {
  const isMe = Boolean(row.AuthorUserID && row.AuthorUserID.toLowerCase() === currentUserId.toLowerCase());
  const authorName = isMe ? currentUserName || 'Community Member' : 'Community Member';
  const parts = authorName.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length === 0
      ? 'MJ'
      : parts.length === 1
        ? parts[0].slice(0, 2).toUpperCase()
        : `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return {
    id: row.ID,
    authorName,
    authorRole: 'Member',
    authorInitials: initials,
    timestampLabel: row.Status,
    bodyMarkdown: row.BodyMarkdown ?? '',
    isAccepted: row.Status === 'Answered',
    upvotes: row.ReactionScore ?? 0,
    attachments: attachmentsByPostId.get(row.ID.toLowerCase()),
  };
}

export function resolveEntityProjectionFields(
  entityName: string,
  requiredFields: ReadonlyArray<string>,
  optionalFields: ReadonlyArray<string>,
  knownEntities: ReadonlyArray<{ Name: string; Fields?: ReadonlyArray<{ Name: string }> }> | undefined,
): string[] {
  const fields = [...requiredFields];
  const entity = knownEntities?.find((e) => e.Name === entityName);
  const knownFieldNames = new Set(entity?.Fields?.map((f) => f.Name.toLowerCase()) ?? []);
  for (const optionalField of optionalFields) {
    if (knownFieldNames.size === 0 || knownFieldNames.has(optionalField.toLowerCase())) {
      fields.push(optionalField);
    }
  }
  return fields;
}
