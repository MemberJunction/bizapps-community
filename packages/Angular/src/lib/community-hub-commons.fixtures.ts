import { DEMO_SEED_ATTACHMENTS } from './community-attachment-demo.ts';
import type {
  CommunityCommonsItem,
  CommunitySessionItem,
  CommunitySpaceDirectoryItem,
  CommunitySpaceFilterId,
  CommunityStreamTypeOption,
  EntitySaveResultLike,
} from './community-hub-commons.types.ts';
import { StripMarkdownToPlainText } from './community-markdown.ts';

export const COMMUNITY_SPACES_DIRECTORY: ReadonlyArray<CommunitySpaceDirectoryItem> = [
  {
    id: 'all',
    name: 'All Spaces',
    category: 'Commons',
    description: 'Every architecture circle, operational playbook, verified Q&A canon, and governance RFC.',
    iconClass: 'fa-solid fa-layer-group',
  },
  {
    id: 'architecture-standards',
    name: 'Architecture & Standards',
    category: 'Technical Space',
    description: 'Schema parity, multi-region GraphQL patterns, and MemberJunction platform standards.',
    iconClass: 'fa-solid fa-sitemap',
  },
  {
    id: 'product-ideation',
    name: 'Product Ideation',
    category: 'Ideation Space',
    description: 'Quadratic priority proposals, capability requests, and member roadmap motions.',
    badge: 'Active',
    iconClass: 'fa-solid fa-lightbulb',
  },
  {
    id: 'operations-playbooks',
    name: 'Operations & Playbooks',
    category: 'Runbook Space',
    description: 'Zero-downtime rotation runbooks, OAuth2 onboarding guides, and telemetry checklists.',
    iconClass: 'fa-solid fa-book-open',
  },
  {
    id: 'governance-rfcs',
    name: 'Governance & RFCs',
    category: 'Governance Space',
    description: 'Open community motions, working group deliverables, and standards ratifications.',
    badge: 'Ballot',
    iconClass: 'fa-solid fa-scale-balanced',
  },
];

export const COMMUNITY_TOPIC_TAGS: ReadonlyArray<string> = [
  'API Security',
  'Multi-Region',
  'Schema Parity',
  'Observability',
  'Governance',
  'Working Groups',
];

export const STREAM_TYPE_FILTER_OPTIONS: ReadonlyArray<CommunityStreamTypeOption> = [
  { key: 'all', label: 'All', icon: 'fa-solid fa-layer-group' },
  { key: 'post', label: 'Posts', icon: 'fa-solid fa-comments' },
  { key: 'verified-qa', label: 'Q&A', icon: 'fa-solid fa-circle-question' },
  { key: 'ideation', label: 'Ideas', icon: 'fa-solid fa-lightbulb' },
  { key: 'living-guide', label: 'Playbooks', icon: 'fa-solid fa-book-open' },
];

export const SEEDED_COMMUNITY_SESSIONS: ReadonlyArray<CommunitySessionItem> = [
  {
    id: 'session-rfc-review',
    title: 'Architecture Standards · RFC-2026-08 Parity Review',
    scheduleLabel: 'Thu · 2:00 PM UTC',
    groupLabel: 'Governance & RFCs',
    rsvped: true,
  },
  {
    id: 'session-wg-telemetry',
    title: 'Webhook Retry & Dead-Letter Telemetry Working Group',
    scheduleLabel: 'Fri · 4:00 PM UTC',
    groupLabel: 'Operations & Playbooks',
    rsvped: true,
  },
  {
    id: 'session-canon-calibration',
    title: 'Epistemic Q&A Canon Calibration Sync',
    scheduleLabel: 'Tue · 5:30 PM UTC',
    groupLabel: 'Architecture & Standards',
    rsvped: false,
  },
];

export const SEEDED_SUPPLEMENTAL_COMMONS_ITEMS: ReadonlyArray<CommunityCommonsItem> = [
  {
    id: 'commons-rfc-2026-08',
    title: 'RFC-2026-08: Dual-Dialect SQL Server & PostgreSQL Schema Parity Standard',
    excerpt:
      'Ratifies automated parity verification across all community entity migrations, base views, and stored procedure signatures prior to release.',
    bodyMarkdown:
      'Following 12 weeks of cross-dialect verification across partner deployments, RFC-2026-08 establishes automated SQL Server and PostgreSQL migration parity checks as a mandatory gate.\n\nKey guarantees:\n- Identical table, column, and constraint semantics across dialects\n- Deterministic CodeGen marker spacing and entity registration\n- Zero manual cast workarounds in server entity subclasses.',
    spaceId: 'governance-rfcs',
    spaceLabel: 'Governance & RFCs',
    streamType: 'post',
    entryTypeLabel: 'Governance Motion',
    statusBadge: 'Active Motion · Open',
    statusTone: 'danger',
    epistemicStatus: 'Committee Review',
    confidenceScore: 0.96,
    authorName: 'Claire Vance',
    authorRole: 'Chair, Architecture Governance · MemberJunction',
    authorInitials: 'CV',
    timestampLabel: 'Closes Friday 5:00 PM UTC',
    tags: ['Governance', 'Schema Parity', 'Standards'],
    upvoteCount: 34,
    upvotedByMe: false,
    replyCount: 2,
    replies: [
      {
        id: 'reply-rfc-1',
        authorName: 'Mateo Lindqvist',
        authorRole: 'Staff Platform Engineer',
        authorInitials: 'ML',
        timestampLabel: 'Yesterday',
        bodyMarkdown:
          'Confirmed our multi-tenant PostgreSQL staging cluster passed all 25 entity parity checks with zero manual adjustments.',
        isAccepted: true,
        upvotes: 12,
        attachments: DEMO_SEED_ATTACHMENTS.rfcReply1,
      },
      {
        id: 'reply-rfc-2',
        authorName: 'Soraia Moreau',
        authorRole: 'Database Reliability Lead',
        authorInitials: 'SM',
        timestampLabel: '6 hours ago',
        bodyMarkdown:
          'Endorsing this RFC. Enforcing strict boolean and UUID alignment prevents silent runtime drift.',
        isAccepted: false,
        upvotes: 7,
      },
    ],
    graduatedToDeliverable: false,
    deliverableTitle: null,
    sourceTab: 'knowledge-stream',
    sourcePostId: 'commons-rfc-2026-08',
    attachments: DEMO_SEED_ATTACHMENTS.rfcMotion,
  },
  {
    id: 'commons-wg-webhook-telemetry',
    title: 'Working Group: Webhook Delivery Retry & Dead-Letter Telemetry Blueprint',
    excerpt:
      'Graduated from an Architecture Q&A thread into a cross-team working group delivering standardized Retry-After and dead-letter observability metrics.',
    bodyMarkdown:
      'This working group spun out of community Q&A discussions around outbound 429 rate-limit handling. Five member engineering teams are co-authoring the reference telemetry dashboard and alerting thresholds.\n\nMilestones:\n1. Standardize exponential jitter backoff headers\n2. Publish OpenTelemetry span attributes for dead-letter queues\n3. Submit reference alert pack to Operations & Playbooks.',
    spaceId: 'operations-playbooks',
    spaceLabel: 'Operations & Playbooks',
    streamType: 'living-guide',
    entryTypeLabel: 'Working Group',
    statusBadge: 'Working Group · 2/3 Milestones',
    statusTone: 'success',
    epistemicStatus: 'Active Deliverable',
    confidenceScore: 0.91,
    authorName: 'Aisha Bell',
    authorRole: 'Working Group Lead · Platform Operations',
    authorInitials: 'AB',
    timestampLabel: 'Updated 3 hours ago',
    tags: ['Working Groups', 'Observability', 'API Security'],
    upvoteCount: 24,
    upvotedByMe: false,
    replyCount: 1,
    replies: [
      {
        id: 'reply-wg-1',
        authorName: 'Chidi Okonkwo',
        authorRole: 'Solutions Architect',
        authorInitials: 'CO',
        timestampLabel: '2 hours ago',
        bodyMarkdown:
          'Added our Prometheus alert rule snippets for dead-letter queue growth thresholds to Milestone 2.',
        isAccepted: true,
        upvotes: 9,
        attachments: DEMO_SEED_ATTACHMENTS.wgReply1,
      },
    ],
    graduatedToDeliverable: true,
    deliverableTitle: 'Webhook Telemetry Reference Blueprint v1.0',
    sourceTab: 'living-co-authoring',
    sourcePostId: 'commons-wg-webhook-telemetry',
    attachments: DEMO_SEED_ATTACHMENTS.wgTelemetry,
  },
];

export function toPlainExcerpt(markdown: string | null | undefined, maxLength = 190): string {
  const plain = StripMarkdownToPlainText(markdown);
  return plain.length > maxLength ? `${plain.slice(0, maxLength).trimEnd()}...` : plain;
}

export function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'MJ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getSpaceLabel(spaceId: CommunitySpaceFilterId): string {
  return COMMUNITY_SPACES_DIRECTORY.find((s) => s.id === spaceId)?.name ?? 'Architecture & Standards';
}

export function extractEntitySaveError(entity: { LatestResult?: EntitySaveResultLike | null } | null | undefined): string | null {
  const msg = entity?.LatestResult?.CompleteMessage?.trim() || entity?.LatestResult?.Message?.trim() || '';
  return msg.length > 0 ? msg : null;
}

export async function rollbackCreatedEntities(
  entities: ReadonlyArray<{ label: string; entity: { Delete?: () => Promise<boolean>; LatestResult?: EntitySaveResultLike | null } | null | undefined }>,
): Promise<string[]> {
  const failures: string[] = [];
  for (const entry of entities) {
    if (!entry.entity || typeof entry.entity.Delete !== 'function') continue;
    try {
      const deleted = await entry.entity.Delete();
      if (!deleted) {
        const msg = extractEntitySaveError(entry.entity) ?? 'Delete() returned false';
        failures.push(`${entry.label}: ${msg}`);
      }
    } catch (err) {
      failures.push(`${entry.label}: ${err instanceof Error ? err.message : 'Delete() threw an error'}`);
    }
  }
  return failures;
}
