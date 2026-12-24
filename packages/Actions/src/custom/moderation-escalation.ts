import type { mjBizAppsCommunityForumPostFlagEntity } from '@mj-biz-apps/community-entities';

export type ModerationReasonCategory = mjBizAppsCommunityForumPostFlagEntity['ReasonCategory'];
export type ModerationSeverity = 'low' | 'medium' | 'high' | 'critical';
export type ModerationRecommendedAction =
  | 'dismiss'
  | 'needs_review'
  | 'escalate'
  | 'recommend_redaction';

export interface ModerationEscalationInput {
  reasonCategory: ModerationReasonCategory;
  reasonDetails: string | null;
  postTitle: string | null;
  postBodyMarkdown: string;
  openFlagCount: number;
  postStatus: string | null;
}

export interface ModerationEscalationDecision {
  severity: ModerationSeverity;
  recommendedAction: ModerationRecommendedAction;
  requiresHumanModeratorReview: boolean;
  rationaleMarkdown: string;
}

const VALID_REASON_CATEGORIES: ReadonlySet<ModerationReasonCategory> = new Set([
  'Harassment',
  'Needs Redaction',
  'Off Topic',
  'Other',
  'Outdated Advice',
  'Spam',
]);

const REDACTION_KEYWORDS = /\b(ssn|social security|credit card|password|api[ _-]?key|secret[ _-]?key|private[ _-]?key|bearer token|dob|pii)\b/i;
const SEVERE_ABUSE_KEYWORDS = /\b(threat|doxx|doxing|violence|slur|harass|extortion)\b/i;

/** Normalizes a caller-supplied reason category string into a valid ForumPostFlag ReasonCategory. */
export function NormalizeModerationReasonCategory(raw: string | null): ModerationReasonCategory | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  for (const valid of VALID_REASON_CATEGORIES) {
    if (valid.toLowerCase() === trimmed.toLowerCase()) {
      return valid;
    }
  }
  return null;
}

/**
 * Deterministic, least-privilege moderation escalation rubric.
 * Never auto-deletes or auto-redacts content; always routes high-impact actions
 * to a human moderator for final decision.
 */
export function EvaluateModerationEscalation(
  input: ModerationEscalationInput,
): ModerationEscalationDecision {
  const combinedText = `${input.postTitle ?? ''}\n${input.postBodyMarkdown}\n${input.reasonDetails ?? ''}`;
  const hasRedactionSignal = REDACTION_KEYWORDS.test(combinedText);
  const hasSevereAbuseSignal = SEVERE_ABUSE_KEYWORDS.test(combinedText);
  const repeatedFlags = input.openFlagCount >= 3;

  let severity: ModerationSeverity = 'low';
  let recommendedAction: ModerationRecommendedAction = 'needs_review';
  const reasons: string[] = [];

  if (input.reasonCategory === 'Needs Redaction' || hasRedactionSignal) {
    severity = 'critical';
    recommendedAction = 'recommend_redaction';
    reasons.push(
      hasRedactionSignal
        ? 'Potential sensitive data or credential pattern detected; recommend moderator redaction review.'
        : 'Flag explicitly categorized as Needs Redaction.',
    );
  } else if (input.reasonCategory === 'Harassment' || hasSevereAbuseSignal) {
    severity = hasSevereAbuseSignal || repeatedFlags ? 'critical' : 'high';
    recommendedAction = 'escalate';
    reasons.push(
      hasSevereAbuseSignal
        ? 'Potential severe harassment or safety signal detected; immediate moderator escalation required.'
        : 'Flag categorized as Harassment; escalate to human moderator queue.',
    );
  } else if (input.reasonCategory === 'Spam') {
    severity = repeatedFlags ? 'high' : 'medium';
    recommendedAction = repeatedFlags ? 'escalate' : 'needs_review';
    reasons.push(
      repeatedFlags
        ? `Spam report reinforced by ${input.openFlagCount} open flags.`
        : 'Spam report queued for moderator confirmation.',
    );
  } else if (input.reasonCategory === 'Outdated Advice') {
    severity = 'medium';
    recommendedAction = 'needs_review';
    reasons.push('Content may conflict with current canon guidance; recommend expert verification or update.');
  } else {
    severity = repeatedFlags ? 'medium' : 'low';
    recommendedAction = repeatedFlags ? 'escalate' : 'needs_review';
    reasons.push(`Flag categorized as ${input.reasonCategory} and routed for standard moderator triage.`);
  }

  if (input.openFlagCount > 1) {
    reasons.push(`${input.openFlagCount} open moderation flag(s) exist for this post.`);
  }
  if (input.postStatus === 'PendingModeration') {
    reasons.push('Post is currently awaiting moderation approval.');
  }

  const requiresHumanModeratorReview = true;
  const rationaleLines = [
    `**Severity:** ${severity.toUpperCase()}`,
    `**Recommended Action:** \`${recommendedAction}\``,
    `**Human Review Required:** Yes (automated moderation never silently deletes or redacts content)`,
    '',
    '### Signals',
    ...reasons.map((r) => `- ${r}`),
  ];

  return {
    severity,
    recommendedAction,
    requiresHumanModeratorReview,
    rationaleMarkdown: rationaleLines.join('\n'),
  };
}
