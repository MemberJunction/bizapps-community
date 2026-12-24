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

const PRIVATE_KEY_BLOCK_PATTERN = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/;
const SECRET_PREFIX_PATTERN =
  /\b(?:sk[-_](?:live|test|proj|ant|or)[-_][A-Za-z0-9_-]{6,}|sk-[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/i;
const BEARER_TOKEN_PATTERN = /\bbearer\s+([^\s"'`,;)\]]{12,})/gi;

const COMPOUND_CREDENTIAL_KEY_SOURCE =
  '(?:pass(?:word|wd)|api[ _-]?keys?|api[ _-]?tokens?|secret[ _-]?access[ _-]?keys?|secret[ _-]?keys?|access[ _-]?keys?|access[ _-]?tokens?|auth[ _-]?tokens?|refresh[ _-]?tokens?|bearer[ _-]?tokens?|client[ _-]?secrets?|private[ _-]?keys?|api[ _-]?secrets?|signing[ _-]?secrets?|tokens?|secrets?)';

const SIMPLE_CREDENTIAL_KEY_SOURCE = '(?:pass|pwd)';

const FULL_CREDENTIAL_KEY_SOURCE = `(?:[A-Za-z0-9_]*${COMPOUND_CREDENTIAL_KEY_SOURCE}|(?:[A-Za-z0-9]+_)*${SIMPLE_CREDENTIAL_KEY_SOURCE})(?:_[A-Za-z0-9]+)*`;

const CREDENTIAL_ASSIGNMENT_PATTERN = new RegExp(
  `(?:^|[^A-Za-z0-9_])(${FULL_CREDENTIAL_KEY_SOURCE})["'\`*_]{0,3}\\s*[:=](?:\\*{1,3}|_{1,2}|\`)?\\s*(["'\`]?[^\\s"'\`,;)\\]]+["'\`]?)`,
  'gi',
);

const PROSE_CREDENTIAL_NOUN_SOURCE =
  '(?:pass(?:word|wd)?|pwd|api[ _-]?keys?|api[ _-]?tokens?|secret[ _-]?access[ _-]?keys?|secret[ _-]?keys?|access[ _-]?keys?|access[ _-]?tokens?|auth[ _-]?tokens?|refresh[ _-]?tokens?|bearer[ _-]?tokens?|client[ _-]?secrets?|private[ _-]?keys?|api[ _-]?secrets?|signing[ _-]?secrets?|tokens?|secrets?)';

const CREDENTIAL_IS_VALUE_PATTERN = new RegExp(
  `\\b(${PROSE_CREDENTIAL_NOUN_SOURCE})[*_\`]{0,2}\\s+(?:is|was)\\s*:?\\s+(["'\`]?[^\\s"'\`,;)\\]]+["'\`]?)`,
  'gi',
);

const URI_CREDENTIAL_PATTERN =
  /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@"'<>]*:([^\s/@"'<>]+)@[^\s/"'<>]+/gi;

const SSN_PATTERN = /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/;
const CREDIT_CARD_PATTERN =
  /(?<!\d)(?:\d{4}[- ]){3}\d{4}(?!\d)|(?<!\d)(?:4\d{12}(?:\d{3})?|5[1-5]\d{14}|3[47]\d{13}|6(?:011|5\d{2})\d{12})(?!\d)/;

const SENSITIVE_DATA_NOUN_SOURCE =
  '(?:pass(?:words?|wd)|credentials?|api[ _-]?keys?|api[ _-]?tokens?|access[ _-]?keys?|secret[ _-]?access[ _-]?keys?|access[ _-]?tokens?|auth[ _-]?tokens?|refresh[ _-]?tokens?|bearer[ _-]?tokens?|client[ _-]?secrets?|secret[ _-]?keys?|private[ _-]?keys?|tokens?|secrets?|credit cards?(?: numbers?)?|ssns?|social security(?: numbers?)?|pii|dob|date of birth)';

const STRONG_DISCLOSURE_VERB_SOURCE =
  '(?:leaks?|leaked|leaking|expos(?:e|ed|es|ing|ure)|past(?:e|ed|ing)|dump(?:ed|ing)|commit(?:ted|ting)|publish(?:ed|ing)|disclos(?:e|ed|es|ing|ure))';

const INTERVENING_WORD =
  '(?!(?:about|regarding|concerning|bug|bugs|issue|issues|question|questions|guide|guides|doc|docs|tutorial|tutorials|how|why|error|errors)\\b)[A-Za-z0-9_\'-]+\\s+';

const STRONG_DISCLOSURE_FORWARD_PATTERN = new RegExp(
  `\\b${STRONG_DISCLOSURE_VERB_SOURCE}\\s+(?:${INTERVENING_WORD}){0,3}${SENSITIVE_DATA_NOUN_SOURCE}\\b`,
  'gi',
);

const STRONG_DISCLOSURE_REVERSE_PATTERN = new RegExp(
  `\\b${SENSITIVE_DATA_NOUN_SOURCE}\\s+(?:${INTERVENING_WORD}){0,3}${STRONG_DISCLOSURE_VERB_SOURCE}\\b`,
  'gi',
);

const PREVENTIVE_CLAUSE_PREFIX_PATTERN =
  /\b(?:avoid(?:ing|s)?|prevent(?:ing|s|ion)?|stop(?:ping|s)?|block(?:ing|s)?|guard(?:ing)?\s+against|protect(?:ing)?\s+against|never|don't|do\s+not|not\s+to|without|how\s+to\s+(?:avoid|prevent|stop|block|detect|check\s+for)|how\s+(?:do|can|should|would)\s+\w+\s+(?:avoid|prevent|stop|block|detect))\b/i;

const POSSESSIVE_QUALIFIER_SOURCE =
  '(?:staging|prod(?:uction)?|live|dev(?:elopment)?|new|old|current|personal|ssh|aws|db|database|admin|root|full|raw|unencrypted|internal|customer|client|user|member|employee)';

const POSSESSIVE_DISCLOSURE_PATTERN = new RegExp(
  `\\b(?:here(?:'s| is| are)|post(?:ed|ing)|shar(?:e|ed|ing)|attach(?:ed|ing)|includ(?:ed|ing))\\s+(?:my|our|their|his|her|customer|client|employee|member|user(?:'s)?|the\\s+${POSSESSIVE_QUALIFIER_SOURCE})\\s+(?:${POSSESSIVE_QUALIFIER_SOURCE}\\s+){0,2}${SENSITIVE_DATA_NOUN_SOURCE}\\b`,
  'i',
);

const EXCLUDED_KEY_PATTERNS: readonly RegExp[] = [
  /^(?:max|min|total|prompt|completion|input|output|context|num|used|remaining|cached)[ _-]?tokens?$/i,
  /(?:tokens?|keys?|secrets?|pass(?:words?|wd))[ _-]?(?:count|limit|limits|budget|length|size|type|ttl|expiry|expiration|expires|version|algorithm|format|header|name|field|label|hint|policy|rules?|status|state|error|errors|used)$/i,
];

const PLACEHOLDER_WORD_PATTERN =
  /^\[?(?:redacted|hidden|masked|omitted|removed|placeholder|changeme|change[_-]?me|replace[_-]?me|example|dummy|sample|test|none|null|undefined|true|false|n\/a|tbd|password|passwd|pass|secret|token|apikey|key|expired|invalid|missing|required|optional|revoked|disabled|enabled|empty|blank|unknown|default|localhost|your[_-][a-z0-9_-]*)\]?$/i;

const PLACEHOLDER_TEMPLATE_PATTERN =
  /^(?:\*+|x+|X+|\.+|<[^>]+>|\$\{[^}]+\}?|\$[A-Z_][A-Z0-9_]*|\{\{[^}]+\}\}?|[A-Z][A-Z0-9_]*_(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|HERE))$/;

const DESCRIPTIVE_TECH_VALUE_PATTERN =
  /^(?:base(?:32|64)(?:url)?|utf-?(?:8|16|32)|ascii|hex|url|json|jwt|pem|der)(?:-(?:encoded|decoded|formatted|serialized|wrapped|hashed|encrypted|signed))?$|^(?:md5|sha-?(?:1|224|256|384|512)|hmac-?sha-?(?:256|512)|[hrpe]s(?:256|384|512)|bcrypt|scrypt|argon2(?:i|d|id)?|pbkdf2|aes-?(?:128|192|256)(?:-(?:gcm|cbc|ctr))?|rsa-?(?:1024|2048|4096)|ed25519|x25519|p-?(?:256|384|521)|pkcs(?:1|7|8|12)|x\.?509|oauth2(?:\.0)?|oidc|saml2(?:\.0)?|tls1\.[23]|\d+-?bits?)$/i;

const SEVERE_ABUSE_KEYWORDS =
  /\b(?:threat(?!\s+(?:model(?:ing|ling)?|intel(?:ligence)?|detect(?:ion)?|hunt(?:ing)?|landscape|actors?|vectors?|assessments?|analysis|feeds?|surface|mitigation|matrix|protection))|threats|threaten(?:s|ed|ing)?|dox{1,2}(?:es|ed|ing)?|violen(?:ce|t|tly)|slurs?|(?<!anti[- ])(?<!non[- ])harass(?:es|ed|ing)|(?<!anti[- ])(?<!non[- ])harassment(?!\s+(?:polic(?:y|ies)|training|guidelines?|reporting|prevention))|extort(?:s|ed|ing|ion)?|intimidat(?:e|es|ed|ing|ion)|blackmail(?:s|ed|ing)?)\b/i;

function normalizeCandidateSecret(raw: string): string {
  let value = raw.trim();
  value = value.replace(/^["'`]+|["'`]+$/g, '');
  value = value.replace(/[,;)\]]+$/g, '');
  if (!value.includes('{')) {
    value = value.replace(/}+$/g, '');
  }
  if (value.endsWith('.') && !value.endsWith('..')) {
    value = value.slice(0, -1);
  }
  return value.trim();
}

function isExcludedCredentialKey(rawKey: string): boolean {
  const key = rawKey.replace(/^_+|_+$/g, '').trim();
  return EXCLUDED_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isScreamingSnakeEnvKey(rawKey: string): boolean {
  const key = rawKey.replace(/^_+|_+$/g, '').trim();
  return key.length >= 4 && /^[A-Z][A-Z0-9_]*$/.test(key);
}

function isCodeReferenceValue(value: string): boolean {
  if (
    /^(?:process\.env|import\.meta\.env|Deno\.env|os\.environ)\.[A-Za-z_][A-Za-z0-9_.]*$/i.test(value) ||
    /^\$\{[^}]+\}?$/.test(value) ||
    /^\$[A-Z_][A-Z0-9_]*$/.test(value) ||
    /^\{\{[^}]+\}\}?$/.test(value)
  ) {
    return true;
  }
  if (/^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+$/.test(value)) {
    const segments = value.split('.');
    return segments.every((seg) => /^[A-Za-z_$][A-Za-z_$]*\d?$/.test(seg));
  }
  return false;
}

interface SecretValueOptions {
  allowLowercaseWord?: boolean;
}

function isSecretLikeValue(raw: string, options: SecretValueOptions = {}): boolean {
  const value = normalizeCandidateSecret(raw);
  if (value.length < 5 || /\s/.test(value)) {
    return false;
  }
  if (
    PLACEHOLDER_WORD_PATTERN.test(value) ||
    PLACEHOLDER_TEMPLATE_PATTERN.test(value) ||
    isCodeReferenceValue(value) ||
    DESCRIPTIVE_TECH_VALUE_PATTERN.test(value)
  ) {
    return false;
  }
  if (options.allowLowercaseWord && /^[a-z]{6,}$/.test(value)) {
    return true;
  }
  if (/^[A-Z]?[a-z]+$/.test(value)) {
    return false;
  }
  if (/^[A-Z]{1,12}$/.test(value)) {
    return false;
  }
  const hasLetter = /[A-Za-z]/.test(value);
  const hasDigit = /\d/.test(value);
  const hasLower = /[a-z]/.test(value);
  const hasMidUpper = /.[A-Z]/.test(value);
  const hasStrongSecretSymbol = /[!@#$%^&*+=/:~]/.test(value);

  if (hasLetter && hasDigit) {
    return true;
  }
  if (hasLower && hasMidUpper) {
    return true;
  }
  if ((hasLetter || hasDigit) && hasStrongSecretSymbol) {
    return true;
  }
  if (value.length >= 16 && /^[A-Za-z0-9_.-]+$/.test(value)) {
    return true;
  }
  if (/^\d{6,}$/.test(value)) {
    return true;
  }
  return false;
}

function hasCredentialAssignmentLeak(text: string): boolean {
  for (const match of text.matchAll(CREDENTIAL_ASSIGNMENT_PATTERN)) {
    const key = match[1];
    const candidate = match[2];
    if (!key || !candidate || isExcludedCredentialKey(key)) {
      continue;
    }
    const allowLowercaseWord = isScreamingSnakeEnvKey(key);
    if (isSecretLikeValue(candidate, { allowLowercaseWord })) {
      return true;
    }
  }
  return false;
}

function hasProseCredentialValueLeak(text: string): boolean {
  for (const match of text.matchAll(CREDENTIAL_IS_VALUE_PATTERN)) {
    const key = match[1];
    const candidate = match[2];
    if (!key || !candidate || isExcludedCredentialKey(key)) {
      continue;
    }
    if (isSecretLikeValue(candidate)) {
      return true;
    }
  }
  return false;
}

function hasSecretPatternMatch(
  text: string,
  pattern: RegExp,
  options: SecretValueOptions = {},
): boolean {
  for (const match of text.matchAll(pattern)) {
    const candidate = match[1];
    if (candidate && isSecretLikeValue(candidate, options)) {
      return true;
    }
  }
  return false;
}

function hasNonPreventiveDisclosureMatch(text: string, pattern: RegExp): boolean {
  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    const windowStart = Math.max(0, idx - 60);
    const rawPrefix = text.slice(windowStart, idx);
    const lastBoundary = Math.max(
      rawPrefix.lastIndexOf('.'),
      rawPrefix.lastIndexOf('!'),
      rawPrefix.lastIndexOf('?'),
      rawPrefix.lastIndexOf('\n'),
    );
    const clausePrefix = lastBoundary >= 0 ? rawPrefix.slice(lastBoundary + 1) : rawPrefix;
    if (!PREVENTIVE_CLAUSE_PREFIX_PATTERN.test(clausePrefix)) {
      return true;
    }
  }
  return false;
}

function hasRedactionExposureSignal(text: string): boolean {
  if (
    PRIVATE_KEY_BLOCK_PATTERN.test(text) ||
    SECRET_PREFIX_PATTERN.test(text) ||
    SSN_PATTERN.test(text) ||
    CREDIT_CARD_PATTERN.test(text) ||
    hasSecretPatternMatch(text, BEARER_TOKEN_PATTERN) ||
    hasCredentialAssignmentLeak(text) ||
    hasProseCredentialValueLeak(text) ||
    hasSecretPatternMatch(text, URI_CREDENTIAL_PATTERN, { allowLowercaseWord: true })
  ) {
    return true;
  }
  return (
    hasNonPreventiveDisclosureMatch(text, STRONG_DISCLOSURE_FORWARD_PATTERN) ||
    hasNonPreventiveDisclosureMatch(text, STRONG_DISCLOSURE_REVERSE_PATTERN) ||
    POSSESSIVE_DISCLOSURE_PATTERN.test(text)
  );
}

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
  const hasRedactionSignal = hasRedactionExposureSignal(combinedText);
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
