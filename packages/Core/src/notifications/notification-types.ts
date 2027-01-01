import type { CommunityJsonObject } from '../json-types.ts';

/** Canonical `MJ: Applications` primary key for BizApps Community (`metadata/applications/.applications.json`). */
export const COMMUNITY_APPLICATION_ID = 'C8A17000-4E12-4B8F-9A10-100000000001' as const;

/** Exact custom card driver key registered in `MJ: User Notification Types.CardDriverClass`. */
export const COMMUNITY_MODERATION_CARD_DRIVER_KEY = 'CommunityModerationCard' as const;

/**
 * Canonical `MJ: User Notification Types` primary keys matching
 * `metadata/notification-types/.community-notification-types.json`.
 */
export const COMMUNITY_NOTIFICATION_TYPE_IDS = {
  ModerationEscalation: '6A9F4D21-3C8B-4E15-9A72-1F4E8C2B5D01',
  PostReplyAndAnswer: '7B2E5C32-4D9A-4F26-AB83-2E5F9D3C6E02',
  Mention: '8C3F6D43-5EAB-4037-8C94-3F6A0E4D7F03',
  PersonalizedDigest: '9D4A7E54-6FBC-4148-9DA5-4A7B1F5E8A04',
} as const;

export type CommunityNotificationTypeKey = keyof typeof COMMUNITY_NOTIFICATION_TYPE_IDS;

/**
 * Exact `MJ: User Notification Types.Name` values matching
 * `metadata/notification-types/.community-notification-types.json`.
 */
export const COMMUNITY_NOTIFICATION_TYPE_NAMES: Record<CommunityNotificationTypeKey, string> = {
  ModerationEscalation: 'Community: Moderation Escalation',
  PostReplyAndAnswer: 'Community: Post Reply & Answer',
  Mention: 'Community: Mention',
  PersonalizedDigest: 'Community: Personalized Digest',
};

export type CommunityNotificationPriority = 'Low' | 'Normal' | 'High';

export interface CommunityNotificationTypeMetadata {
  readonly id: string;
  readonly name: string;
  readonly defaultPriority: CommunityNotificationPriority;
  readonly legacyPriority: number;
  readonly defaultNeedsAction: boolean;
  readonly defaultInApp: boolean;
  readonly defaultEmail: boolean;
  readonly defaultSms: boolean;
  readonly icon: string;
  readonly color: string;
  readonly cardDriverClass: string | null;
  readonly wrapInBrandKit: boolean;
}

export const COMMUNITY_NOTIFICATION_TYPES: Record<CommunityNotificationTypeKey, CommunityNotificationTypeMetadata> = {
  ModerationEscalation: {
    id: COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation,
    name: COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation,
    defaultPriority: 'High',
    legacyPriority: 5,
    defaultNeedsAction: true,
    defaultInApp: true,
    defaultEmail: true,
    defaultSms: false,
    icon: 'fa-flag',
    color: '#C62828',
    cardDriverClass: COMMUNITY_MODERATION_CARD_DRIVER_KEY,
    wrapInBrandKit: true,
  },
  PostReplyAndAnswer: {
    id: COMMUNITY_NOTIFICATION_TYPE_IDS.PostReplyAndAnswer,
    name: COMMUNITY_NOTIFICATION_TYPE_NAMES.PostReplyAndAnswer,
    defaultPriority: 'Normal',
    legacyPriority: 10,
    defaultNeedsAction: false,
    defaultInApp: true,
    defaultEmail: false,
    defaultSms: false,
    icon: 'fa-comment-dots',
    color: '#264FAF',
    cardDriverClass: null,
    wrapInBrandKit: true,
  },
  Mention: {
    id: COMMUNITY_NOTIFICATION_TYPE_IDS.Mention,
    name: COMMUNITY_NOTIFICATION_TYPE_NAMES.Mention,
    defaultPriority: 'Normal',
    legacyPriority: 10,
    defaultNeedsAction: true,
    defaultInApp: true,
    defaultEmail: false,
    defaultSms: false,
    icon: 'fa-at',
    color: '#264FAF',
    cardDriverClass: null,
    wrapInBrandKit: true,
  },
  PersonalizedDigest: {
    id: COMMUNITY_NOTIFICATION_TYPE_IDS.PersonalizedDigest,
    name: COMMUNITY_NOTIFICATION_TYPE_NAMES.PersonalizedDigest,
    defaultPriority: 'Low',
    legacyPriority: 20,
    defaultNeedsAction: false,
    defaultInApp: true,
    defaultEmail: true,
    defaultSms: false,
    icon: 'fa-newspaper',
    color: '#00897B',
    cardDriverClass: null,
    wrapInBrandKit: true,
  },
};

export interface CommunityModerationCardConfig {
  cardKind?: string;
  flagId?: string | null;
  postId?: string | null;
  forumId?: string | null;
  forumName?: string | null;
  postTitle?: string | null;
  postExcerpt?: string | null;
  reasonCategory?: string | null;
  reasonDetails?: string | null;
  severity?: 'low' | 'medium' | 'high' | 'critical' | null;
  recommendedAction?: 'dismiss' | 'needs_review' | 'escalate' | 'recommend_redaction' | null;
  reporterName?: string | null;
  authorName?: string | null;
  openFlagCount?: number | null;
  status?: 'Open' | 'Dismissed' | 'ActionTaken' | null;
  resolutionOutcome?: string | null;
  escalated?: boolean;
  escalatedBy?: string | null;
}

const MAX_MENTIONS_PER_POST = 25;
const FENCED_CODE_BLOCK_RE = /```[\s\S]*?```/g;
const INLINE_CODE_SPAN_RE = /`[^`\n]+`/g;
// Preceded by start-of-string, whitespace, or common markdown/punctuation delimiters so bare
// email addresses like `alice@example.com` are never misparsed as `@example.com` mentions.
const MENTION_TOKEN_RE = /(?:^|[\s([>*_,;:])@([A-Za-z0-9][A-Za-z0-9._-]{1,63}(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?)/g;

/**
 * Extracts normalized, deduplicated `@mention` handles (lowercased, without leading `@`)
 * from Markdown body text. Ignores fenced code blocks, inline code spans, and embedded
 * email domains (e.g. `user@example.com`), and bounds output to 25 unique handles.
 */
export function ExtractCommunityMentions(bodyMarkdown: string | null | undefined): string[] {
  if (!bodyMarkdown || !bodyMarkdown.includes('@')) {
    return [];
  }

  const withoutCode = bodyMarkdown
    .replace(FENCED_CODE_BLOCK_RE, ' ')
    .replace(INLINE_CODE_SPAN_RE, ' ');

  const seen = new Set<string>();
  const handles: string[] = [];

  for (const match of withoutCode.matchAll(MENTION_TOKEN_RE)) {
    const raw = match[1];
    if (!raw) continue;
    const cleaned = raw.replace(/[.,:;!?)]+$/g, '').trim().toLowerCase();
    if (cleaned.length < 2) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    handles.push(cleaned);
    if (handles.length >= MAX_MENTIONS_PER_POST) {
      break;
    }
  }

  return handles;
}

export interface PartitionReplyAndMentionInput {
  replyRecipientIds: ReadonlyArray<string>;
  mentionRecipientIds: ReadonlyArray<string>;
  actorUserId?: string | null;
}

export interface PartitionReplyAndMentionResult {
  /** Users who should receive `Community: Mention` (takes precedence over reply notification). */
  mentionUserIds: string[];
  /** Users who should receive `Community: Post Reply & Answer` (excludes actor & mentioned users). */
  replyUserIds: string[];
}

/**
 * Deduplicates reply/answer recipients against `@mention` recipients (case-insensitive UUID match),
 * excludes the acting user so actors never self-notify, and promotes users appearing in both sets
 * to `mentionUserIds` so a user is never spammed with two notifications for the same post.
 */
export function PartitionReplyAndMentionRecipients(
  input: PartitionReplyAndMentionInput,
): PartitionReplyAndMentionResult {
  const actorKey = input.actorUserId?.trim().toLowerCase() ?? null;
  const mentionMap = new Map<string, string>();
  const replyMap = new Map<string, string>();

  for (const rawId of input.mentionRecipientIds) {
    const trimmed = rawId.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (actorKey && key === actorKey) continue;
    if (!mentionMap.has(key)) {
      mentionMap.set(key, trimmed);
    }
  }

  for (const rawId of input.replyRecipientIds) {
    const trimmed = rawId.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (actorKey && key === actorKey) continue;
    if (mentionMap.has(key)) continue;
    if (!replyMap.has(key)) {
      replyMap.set(key, trimmed);
    }
  }

  return {
    mentionUserIds: Array.from(mentionMap.values()),
    replyUserIds: Array.from(replyMap.values()),
  };
}

/**
 * Produces a concise plain-text excerpt from Markdown content suitable for notification bodies
 * and custom moderation card previews.
 */
export function BuildModerationPostExcerpt(bodyMarkdown: string | null | undefined, maxChars = 220): string {
  if (!bodyMarkdown) return '';
  const stripped = bodyMarkdown
    .replace(FENCED_CODE_BLOCK_RE, ' [code] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')
    .replace(/[*_~>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped.length <= maxChars) {
    return stripped;
  }
  return `${stripped.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function readOptionalString(obj: CommunityJsonObject, key: string): string | null {
  const val = obj[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

function readOptionalNumber(obj: CommunityJsonObject, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function readOptionalBoolean(obj: CommunityJsonObject, key: string): boolean | undefined {
  const val = obj[key];
  return typeof val === 'boolean' ? val : undefined;
}

function isJsonObject(value: CommunityJsonObject | string | number | boolean | null | Array<CommunityJsonObject | string | number | boolean | null> | undefined): value is CommunityJsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Safely parses `MJ: User Notifications.ResourceConfiguration` JSON into a typed
 * {@link CommunityModerationCardConfig}. Never throws on malformed or partial JSON.
 */
export function ParseCommunityModerationConfig(
  rawConfig: string | CommunityJsonObject | null | undefined,
): CommunityModerationCardConfig {
  if (!rawConfig) return {};

  let obj: CommunityJsonObject | null = null;
  if (typeof rawConfig === 'string') {
    const trimmed = rawConfig.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed) as CommunityJsonObject | null;
      if (isJsonObject(parsed)) {
        obj = parsed;
      }
    } catch {
      return {};
    }
  } else if (isJsonObject(rawConfig)) {
    obj = rawConfig;
  }

  if (!obj) return {};

  const rawSeverity = readOptionalString(obj, 'severity')?.toLowerCase() ?? null;
  const severity =
    rawSeverity === 'low' || rawSeverity === 'medium' || rawSeverity === 'high' || rawSeverity === 'critical'
      ? rawSeverity
      : null;

  const rawRecommended = readOptionalString(obj, 'recommendedAction')?.toLowerCase() ?? null;
  const recommendedAction =
    rawRecommended === 'dismiss' ||
    rawRecommended === 'needs_review' ||
    rawRecommended === 'escalate' ||
    rawRecommended === 'recommend_redaction'
      ? rawRecommended
      : null;

  const rawStatus = readOptionalString(obj, 'status');
  const status =
    rawStatus === 'Open' || rawStatus === 'Dismissed' || rawStatus === 'ActionTaken'
      ? rawStatus
      : null;

  return {
    cardKind: readOptionalString(obj, 'cardKind') ?? undefined,
    flagId: readOptionalString(obj, 'flagId'),
    postId: readOptionalString(obj, 'postId'),
    forumId: readOptionalString(obj, 'forumId'),
    forumName: readOptionalString(obj, 'forumName'),
    postTitle: readOptionalString(obj, 'postTitle'),
    postExcerpt: readOptionalString(obj, 'postExcerpt'),
    reasonCategory: readOptionalString(obj, 'reasonCategory') ?? readOptionalString(obj, 'reason'),
    reasonDetails: readOptionalString(obj, 'reasonDetails'),
    severity,
    recommendedAction,
    reporterName: readOptionalString(obj, 'reporterName'),
    authorName: readOptionalString(obj, 'authorName'),
    openFlagCount: readOptionalNumber(obj, 'openFlagCount'),
    status,
    resolutionOutcome: readOptionalString(obj, 'resolutionOutcome'),
    escalated: readOptionalBoolean(obj, 'escalated'),
    escalatedBy: readOptionalString(obj, 'escalatedBy'),
  };
}

const DISPATCH_DEDUP_WINDOW_MS = 30_000;
const DISPATCH_DEDUP_MAX_ENTRIES = 2_000;
const dispatchDedupLedger = new Map<string, number>();
const activeFlagNotificationSuppressions = new Map<string, number>();

/**
 * Checks whether an in-process dispatch idempotency key is currently active (already sent
 * within the 30s dedup window).
 */
export function HasCommunityNotificationDispatchKey(key: string): boolean {
  const existing = dispatchDedupLedger.get(key);
  return existing !== undefined && existing > Date.now();
}

/**
 * Records an in-process idempotency key for 30s after a successful notification send so
 * overlapping entity + action or IsA parent + child hooks never emit duplicate Unified Inbox
 * notifications for the same event, while failed sends remain retryable.
 */
export function ClaimCommunityNotificationDispatchKey(key: string): boolean {
  const nowMs = Date.now();
  const existing = dispatchDedupLedger.get(key);
  if (existing !== undefined && existing > nowMs) {
    return false;
  }
  if (dispatchDedupLedger.size >= DISPATCH_DEDUP_MAX_ENTRIES) {
    for (const [k, exp] of dispatchDedupLedger.entries()) {
      if (exp <= nowMs) {
        dispatchDedupLedger.delete(k);
      }
    }
    if (dispatchDedupLedger.size >= DISPATCH_DEDUP_MAX_ENTRIES) {
      const oldest = dispatchDedupLedger.keys().next().value;
      if (oldest) {
        dispatchDedupLedger.delete(oldest);
      }
    }
  }
  dispatchDedupLedger.set(key, nowMs + DISPATCH_DEDUP_WINDOW_MS);
  return true;
}

/** Releases a previously claimed dispatch key (e.g. when a send fails and should stay retryable). */
export function ReleaseCommunityNotificationDispatchKey(key: string): void {
  dispatchDedupLedger.delete(key);
}

/** Resets the in-process dispatch dedup ledger (for isolated unit tests). */
export function ClearCommunityNotificationDispatchLedger(): void {
  dispatchDedupLedger.clear();
  activeFlagNotificationSuppressions.clear();
}

/**
 * Temporarily suppresses bare `ForumPostFlagServerEntity` creation notifications for `postId`
 * while `ModerationEscalationAction` saves the flag and dispatches its enriched escalation alert.
 */
export function RunWithFlagNotificationSuppressed<T>(postId: string, fn: () => Promise<T>): Promise<T> {
  const key = postId.trim().toLowerCase();
  activeFlagNotificationSuppressions.set(key, (activeFlagNotificationSuppressions.get(key) ?? 0) + 1);
  return fn().finally(() => {
    const remaining = (activeFlagNotificationSuppressions.get(key) ?? 1) - 1;
    if (remaining <= 0) {
      activeFlagNotificationSuppressions.delete(key);
    } else {
      activeFlagNotificationSuppressions.set(key, remaining);
    }
  });
}

/** Returns true when `ModerationEscalationAction` is actively saving a flag for `postId`. */
export function IsFlagNotificationSuppressed(postId: string): boolean {
  return (activeFlagNotificationSuppressions.get(postId.trim().toLowerCase()) ?? 0) > 0;
}
