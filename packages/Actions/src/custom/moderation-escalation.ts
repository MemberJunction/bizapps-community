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

const PRIVATE_KEY_BLOCK_PATTERN = /-----BEGIN (?:[A-Z0-9 ]{1,32} )?PRIVATE KEY-----/;
// Fixed minimum prefix lengths with no trailing \b dependency so arbitrarily long tokens still match in O(n).
const SECRET_PREFIX_PATTERN =
  /\b(?:sk[-_](?:live|test|proj|ant|or)[-_][A-Za-z0-9_-]{6}|sk-[A-Za-z0-9_-]{10}|gh[pousr]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|AKIA[0-9A-Z]{16}(?![0-9A-Za-z])|xox[baprs]-[A-Za-z0-9-]{10}|AIza[0-9A-Za-z_-]{20})/i;
const BEARER_TOKEN_PATTERN = /\bbearer[ \t]+([^\s"'`,;)\]]{12,256})/gi;

// Linear-time O(n) assignment matchers with bounded lookahead values so scanning resumes
// immediately after `:` / `=` / `:=` / `=>` (catching nested assignments such as URL query strings and env chains).
const IDENTIFIER_ASSIGNMENT_PATTERN =
  /(?<![A-Za-z0-9_])([A-Za-z0-9_][A-Za-z0-9_-]{1,127})["'`*_]{0,3}\s{0,8}(?:=>|:=|[:=])(?:\*{1,3}|_{1,2}|`)?(\s{0,8})(?=(["'`]?[^\s"'`,;)\]]{1,256}["'`]?))/g;

const SPACED_CREDENTIAL_ASSIGNMENT_PATTERN =
  /(?<![A-Za-z0-9_])((?:api|secret|access|auth|refresh|bearer|client|private|signing|db|database|admin|root|smtp|ssh|aws)[ \t]+(?:access[ \t]+)?(?:keys?|tokens?|secrets?|pass(?:words?|wd|phrases?)?))["'`*_]{0,3}\s{0,8}(?:=>|:=|[:=])(?:\*{1,3}|_{1,2}|`)?(\s{0,8})(?=(["'`]?[^\s"'`,;)\]]{1,256}["'`]?))/gi;

// Space-separated CLI flags such as `--password Sup3rSecret1` or `--api-key sk-...`
const CLI_FLAG_ASSIGNMENT_PATTERN =
  /(?:^|\s)--([A-Za-z0-9_][A-Za-z0-9_-]{1,63})([ \t]+)(?=(["'`]?[^\s"'`,;)\]]{1,256}["'`]?))/g;

const CREDENTIAL_KEY_CHECK_PATTERN =
  /(?:pass(?:word|wd|phrases?)|api[ _-]?keys?|api[ _-]?tokens?|secret[ _-]?access[ _-]?keys?|secret[ _-]?keys?|access[ _-]?keys?|access[ _-]?tokens?|auth[ _-]?tokens?|refresh[ _-]?tokens?|bearer[ _-]?tokens?|client[ _-]?secrets?|private[ _-]?keys?|api[ _-]?secrets?|signing[ _-]?secrets?|tokens?|secrets?)|(?:^|[_-])(?:pass|pwd)(?:$|[_-])/i;

const PLURAL_HEADING_KEY_PATTERN = /(?:keys|tokens|secrets|passwords|credentials|passphrases)$/i;

const PROSE_CREDENTIAL_NOUN_SOURCE =
  '(?:pass(?:word|wd|phrases?)?|pwd|api[ _-]?keys?|api[ _-]?tokens?|secret[ _-]?access[ _-]?keys?|secret[ _-]?keys?|access[ _-]?keys?|access[ _-]?tokens?|auth[ _-]?tokens?|refresh[ _-]?tokens?|bearer[ _-]?tokens?|client[ _-]?secrets?|private[ _-]?keys?|api[ _-]?secrets?|signing[ _-]?secrets?|tokens?|secrets?)';

const CREDENTIAL_IS_VALUE_PATTERN = new RegExp(
  `\\b(${PROSE_CREDENTIAL_NOUN_SOURCE})[*_\`]{0,2}[ \\t]+(?:is|was)[ \\t]*:?[ \\t]+(["'\`]?[^\\s"'\`,;)\\]]{1,256}["'\`]?)`,
  'gi',
);

const URI_CREDENTIAL_PATTERN =
  /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@"'<>]{0,128}:([^\s/@"'<>]{1,256})@[^\s/"'<>]{1,256}/gi;

const SSN_PATTERN = /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/;
const CREDIT_CARD_PATTERN =
  /(?<!\d)(?:\d{4}[- ]){3}\d{4}(?!\d)|(?<!\d)(?:4\d{12}(?:\d{3})?|5[1-5]\d{14}|3[47]\d{13}|6(?:011|5\d{2})\d{12})(?!\d)/;

const SENSITIVE_DATA_NOUN_SOURCE =
  '(?:pass(?:words?|wd|phrases?)|credentials?|api[ _-]?keys?|api[ _-]?tokens?|access[ _-]?keys?|secret[ _-]?access[ _-]?keys?|access[ _-]?tokens?|auth[ _-]?tokens?|refresh[ _-]?tokens?|bearer[ _-]?tokens?|client[ _-]?secrets?|secret[ _-]?keys?|private[ _-]?keys?|tokens?|secrets?|credit cards?(?: numbers?)?|ssns?|social security(?: numbers?)?|pii|dob|date of birth)';

const STRONG_DISCLOSURE_VERB_SOURCE =
  '(?:leaks?|leaked|leaking|expos(?:e|ed|es|ing|ure)|past(?:e|ed|ing)|dump(?:ed|ing)|commit(?:ted|ting)|publish(?:ed|ing)|disclos(?:e|ed|es|ing|ure))';

const INTERVENING_WORD =
  '(?!(?:about|regarding|concerning|bug|bugs|issue|issues|question|questions|guide|guides|doc|docs|tutorial|tutorials|how|why|error|errors)\\b)[A-Za-z0-9_\'-]{1,40}[ \\t]+';

const STRONG_DISCLOSURE_FORWARD_PATTERN = new RegExp(
  `\\b${STRONG_DISCLOSURE_VERB_SOURCE}[ \\t]+(?:${INTERVENING_WORD}){0,3}${SENSITIVE_DATA_NOUN_SOURCE}\\b`,
  'gi',
);

const STRONG_DISCLOSURE_REVERSE_PATTERN = new RegExp(
  `\\b${SENSITIVE_DATA_NOUN_SOURCE}[ \\t]+(?:${INTERVENING_WORD}){0,3}${STRONG_DISCLOSURE_VERB_SOURCE}\\b`,
  'gi',
);

const PREVENTIVE_MODIFIER =
  '(?:(?:accidentally|accidental|inadvertently|inadvertent|unintentionally|unintentional|ever)[ \\t]+)?';

const NEGATION_LEAD_SOURCE =
  "(?:not|never|won't|will[ \\t]+not|can't|cannot|could[ \\t]+not|couldn't|didn't|did[ \\t]+not|doesn't|does[ \\t]+not|(?:is|are|was|were)[ \\t]+(?:not|never)[ \\t]+going[ \\t]+to|(?:isn't|aren't|wasn't|weren't)[ \\t]+going[ \\t]+to|(?:not|never)[ \\t]+going[ \\t]+to|refus(?:e|es|ed|ing)[ \\t]+to|fail(?:s|ed|ing)?[ \\t]+to)";

const REVERSE_DETERMINER_RUN =
  '(?:(?:my|our|their|your|the|a|an|any|user|customer|client|production|prod|staging|all)[ \\t]+){0,2}';

// Must directly govern the matched disclosure verb at the very end of the clause prefix.
const DIRECT_PREVENTIVE_GOVERNOR_PATTERN = new RegExp(
  `(?:^|\\s)(?:(?:avoid(?:ing|s)?|prevent(?:ing|s)?|stop(?:ping|s)?|guard(?:ing)?[ \\t]+against|protect(?:ing)?[ \\t]+against|never|don't|do[ \\t]+not|not[ \\t]+to|without)[ \\t]+${PREVENTIVE_MODIFIER}|(?:prevent(?:ing|s)?|stop(?:ping|s)?|block(?:ing|s)?|keep(?:ing|s)?)[ \\t]+(?:[A-Za-z0-9_'-]{1,30}[ \\t]+){1,4}from[ \\t]+(?:being[ \\t]+)?${PREVENTIVE_MODIFIER}|how[ \\t]+(?:to|(?:do|can|should|would)[ \\t]+(?:i|we|you|one|teams?|devs?|developers?))[ \\t]+(?:detect|scan[ \\t]+for|check[ \\t]+for|find|catch|prevent|avoid)[ \\t]+${PREVENTIVE_MODIFIER})$`,
  'i',
);

// Negated preventive verbs (e.g. "will not stop leaking", "won't stop leaking", "never going to stop leaking") describe an active leak.
const NEGATED_PREVENTIVE_PATTERN = new RegExp(
  `\\b${NEGATION_LEAD_SOURCE}[ \\t]+(?:avoid(?:ing|s)?|prevent(?:ing|s)?|stop(?:ping|s)?|block(?:ing|s)?|keep(?:ing|s)?)(?:[ \\t]+(?:[A-Za-z0-9_'-]{1,30}[ \\t]+){1,4}from(?:[ \\t]+being)?)?[ \\t]+${PREVENTIVE_MODIFIER}$`,
  'i',
);

const REVERSE_PREVENTIVE_GOVERNOR_PATTERN = new RegExp(
  `(?:^|\\s)(?:prevent(?:ing|s)?|stop(?:ping|s)?|block(?:ing|s)?|keep(?:ing|s)?)[ \\t]+${REVERSE_DETERMINER_RUN}$`,
  'i',
);

const REVERSE_NEGATED_PREVENTIVE_PATTERN = new RegExp(
  `\\b${NEGATION_LEAD_SOURCE}[ \\t]+(?:prevent(?:ing|s)?|stop(?:ping|s)?|block(?:ing|s)?|keep(?:ing|s)?)[ \\t]+${REVERSE_DETERMINER_RUN}$`,
  'i',
);

const CLAUSE_CONJUNCTION_SPLIT_PATTERN = /(?:\b(?:but|and)\b|[.!?\n,;:])/gi;

const POSSESSIVE_QUALIFIER_SOURCE =
  '(?:staging|prod(?:uction)?|live|dev(?:elopment)?|new|old|current|personal|ssh|aws|db|database|admin|root|full|raw|unencrypted|internal|customer|client|user|member|employee)';

const POSSESSIVE_DISCLOSURE_PATTERN = new RegExp(
  `\\b(?:here(?:'s| is| are)|post(?:ed|ing)|shar(?:e|ed|ing)|attach(?:ed|ing)|includ(?:ed|ing))[ \\t]+(?:my|our|their|his|her|customer|client|employee|member|user(?:'s)?|the[ \\t]+${POSSESSIVE_QUALIFIER_SOURCE})[ \\t]+(?:${POSSESSIVE_QUALIFIER_SOURCE}[ \\t]+){0,2}${SENSITIVE_DATA_NOUN_SOURCE}\\b`,
  'i',
);

const EXCLUDED_KEY_PATTERNS: readonly RegExp[] = [
  /^(?:max|min|total|prompt|completion|input|output|context|num|used|remaining|cached)[ _-]?tokens?$/i,
  /(?:tokens?|keys?|secrets?|pass(?:words?|wd|phrases?))[ _-]?(?:count|limit|limits|budget|length|size|type|ttl|expiry|expiration|expires|version|algorithm|format|header|name|field|label|hint|policy|rules?|status|state|error|errors|used)$/i,
];

const PLACEHOLDER_WORD_PATTERN =
  /^\[?(?:redacted|hidden|masked|omitted|removed|placeholder|changeme|change[_-]?me|replace[_-]?me|example|dummy|sample|test|none|null|undefined|true|false|n\/a|tbd|password|passwd|passphrase|pass|secret|token|apikey|key|expired|invalid|missing|required|optional|revoked|disabled|enabled|empty|blank|unknown|default|localhost|your[_-][a-z0-9_-]*)\]?$/i;

const PLACEHOLDER_TEMPLATE_PATTERN =
  /^(?:\*+|x+|X+|\.+|<[^>]+>|\$\{[^}]+\}?|\$[A-Z_][A-Z0-9_]*|\{\{[^}]+\}\}?|[A-Z][A-Z0-9_]*_(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|PWD|HERE))$/;

const DESCRIPTIVE_TECH_VALUE_PATTERN =
  /^(?:base(?:32|64)(?:url)?|utf-?(?:8|16|32)|ascii|hex|url|json|jwt|pem|der)(?:-(?:encoded|decoded|formatted|serialized|wrapped|hashed|encrypted|signed))?$|^(?:md5|sha-?(?:1|224|256|384|512)|hmac-?sha-?(?:256|512)|[hrpe]s(?:256|384|512)|bcrypt|scrypt|argon2(?:i|d|id)?|pbkdf2|aes-?(?:128|192|256)(?:-(?:gcm|cbc|ctr))?|rsa-?(?:1024|2048|4096)|ed25519|x25519|p-?(?:256|384|521)|pkcs(?:1|7|8|12)|x\.?509|oauth2(?:\.0)?|oidc|saml2(?:\.0)?|tls1\.[23]|\d+-?bits?)$/i;

const KNOWN_CODE_ROOTS: ReadonlySet<string> = new Set([
  'app',
  'auth',
  'cfg',
  'client',
  'config',
  'context',
  'creds',
  'credentials',
  'ctx',
  'env',
  'globalthis',
  'localstorage',
  'options',
  'opts',
  'params',
  'process',
  'props',
  'req',
  'request',
  'res',
  'response',
  'secrets',
  'self',
  'sessionstorage',
  'settings',
  'state',
  'store',
  'this',
  'vault',
  'window',
]);

const OUTER_QUOTES: ReadonlySet<string> = new Set(['"', "'", '`']);
const TRAILING_DELIMS: ReadonlySet<string> = new Set([',', ';', ')', ']']);

const SEVERE_ABUSE_KEYWORDS =
  /\b(?:threat(?!\s+(?:model(?:ing|ling)?|intel(?:ligence)?|detect(?:ion)?|hunt(?:ing)?|landscape|actors?|vectors?|assessments?|analysis|feeds?|surface|mitigation|matrix|protection))|threats|threaten(?:s|ed|ing)?|dox{1,2}(?:es|ed|ing)?|violen(?:ce|t|tly)|slurs?|(?<!anti[- ])(?<!non[- ])harass(?:es|ed|ing)|(?<!anti[- ])(?<!non[- ])harassment(?!\s+(?:polic(?:y|ies)|training|guidelines?|reporting|prevention))|extort(?:s|ed|ing|ion)?|intimidat(?:e|es|ed|ing|ion)|blackmail(?:s|ed|ing)?)\b/i;

function isBase64UrlCode(code: number): boolean {
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    (code >= 48 && code <= 57) || // 0-9
    code === 45 || // -
    code === 95 // _
  );
}

/**
 * Strictly O(n) linear scanner for 3-segment base64url JWTs (`eyJ<hdr>.<payload>.<sig>`).
 * Handles arbitrarily large production RS256/HS256 payloads and signatures without regex backtracking.
 */
function hasJwtToken(text: string): boolean {
  let pos = 0;
  while (pos < text.length) {
    const idx = text.indexOf('eyJ', pos);
    if (idx === -1) {
      return false;
    }
    if (idx > 0 && isBase64UrlCode(text.charCodeAt(idx - 1))) {
      pos = idx + 3;
      continue;
    }
    let i = idx + 3;
    while (i < text.length && isBase64UrlCode(text.charCodeAt(i))) {
      i += 1;
    }
    const headerLen = i - idx;
    if (headerLen < 13 || i >= text.length || text.charCodeAt(i) !== 46 /* '.' */) {
      pos = i;
      continue;
    }
    const payloadStart = i + 1;
    i = payloadStart;
    while (i < text.length && isBase64UrlCode(text.charCodeAt(i))) {
      i += 1;
    }
    const payloadLen = i - payloadStart;
    if (payloadLen < 10 || i >= text.length || text.charCodeAt(i) !== 46 /* '.' */) {
      pos = i;
      continue;
    }
    const sigStart = i + 1;
    i = sigStart;
    while (i < text.length && isBase64UrlCode(text.charCodeAt(i))) {
      i += 1;
    }
    const sigLen = i - sigStart;
    if (sigLen >= 10) {
      return true;
    }
    pos = i;
  }
  return false;
}

function trimUnderscores(raw: string): string {
  const trimmed = raw.trim();
  let start = 0;
  let end = trimmed.length;
  while (start < end && trimmed[start] === '_') {
    start += 1;
  }
  while (end > start && trimmed[end - 1] === '_') {
    end -= 1;
  }
  return trimmed.slice(start, end);
}

/** Strictly O(n) index-based normalizer — avoids backtracking on repeated trailing delimiters or braces. */
function normalizeCandidateSecret(raw: string): string {
  const trimmed = raw.trim();
  let start = 0;
  let end = trimmed.length;
  while (start < end && OUTER_QUOTES.has(trimmed[start])) {
    start += 1;
  }
  while (end > start && OUTER_QUOTES.has(trimmed[end - 1])) {
    end -= 1;
  }
  while (end > start && TRAILING_DELIMS.has(trimmed[end - 1])) {
    end -= 1;
  }
  const openBraceIdx = trimmed.indexOf('{', start);
  const hasOpenBrace = openBraceIdx !== -1 && openBraceIdx < end;
  if (!hasOpenBrace) {
    while (end > start && trimmed[end - 1] === '}') {
      end -= 1;
    }
  }
  if (end > start && trimmed[end - 1] === '.' && !(end - start >= 2 && trimmed[end - 2] === '.')) {
    end -= 1;
  }
  return trimmed.slice(start, end).trim();
}

function isExcludedCredentialKey(rawKey: string): boolean {
  const key = trimUnderscores(rawKey);
  return EXCLUDED_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isScreamingSnakeEnvKey(rawKey: string): boolean {
  const key = trimUnderscores(rawKey);
  return key.length >= 4 && /[A-Z]/.test(key) && /^[A-Z0-9_]+$/.test(key);
}

function isUnquotedFunctionCall(rawCandidate: string): boolean {
  const trimmed = rawCandidate.trim();
  if (!trimmed || OUTER_QUOTES.has(trimmed[0])) {
    return false;
  }
  return /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*\(/.test(trimmed);
}

function isCodeReferenceValue(value: string): boolean {
  const withoutAssertion = value.endsWith('!') ? value.slice(0, -1) : value;
  if (
    /^(?:process\.env|import\.meta\.env|Deno\.env|os\.environ)\.[A-Za-z_][A-Za-z0-9_.]*$/i.test(withoutAssertion) ||
    /^\$\{[^}]+\}?$/.test(withoutAssertion) ||
    /^\$[A-Z_][A-Z0-9_]*$/.test(withoutAssertion) ||
    /^\{\{[^}]+\}\}?$/.test(withoutAssertion)
  ) {
    return true;
  }
  if (/^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+$/.test(withoutAssertion)) {
    const segments = withoutAssertion.split('.');
    const lastSegment = segments[segments.length - 1];
    // Final segment must be a pure identifier with no digits (so `Jason.Smith1` and `config.Prod1` stay secrets)
    if (!/^[A-Za-z_$][A-Za-z_$]*$/.test(lastSegment)) {
      return false;
    }
    const allSegmentsClean = segments.every((seg) => /^[A-Za-z_$][A-Za-z_$]*\d?$/.test(seg));
    if (!allSegmentsClean) {
      return false;
    }
    return segments.length >= 3 || KNOWN_CODE_ROOTS.has(segments[0].toLowerCase());
  }
  return false;
}

function isSoleTokenOnLine(text: string, valueEndIndex: number): boolean {
  let i = valueEndIndex;
  while (i < text.length) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t') {
      i += 1;
      continue;
    }
    return ch === '\n' || ch === '\r';
  }
  return true;
}

interface SecretValueOptions {
  allowLowercaseWord?: boolean;
}

function isSecretLikeValue(raw: string, options: SecretValueOptions = {}): boolean {
  if (isUnquotedFunctionCall(raw)) {
    return false;
  }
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

function evaluateAssignmentMatch(
  text: string,
  match: RegExpMatchArray,
  rawKey: string,
  wsAfterOp: string,
  rawCandidate: string,
): boolean {
  if (!CREDENTIAL_KEY_CHECK_PATTERN.test(rawKey) || isExcludedCredentialKey(rawKey)) {
    return false;
  }
  const normalizedKey = trimUnderscores(rawKey);
  if (wsAfterOp.includes('\n') || wsAfterOp.includes('\r')) {
    if (PLURAL_HEADING_KEY_PATTERN.test(normalizedKey)) {
      return false;
    }
    const valueStart = (match.index ?? 0) + match[0].length;
    if (!isSoleTokenOnLine(text, valueStart + rawCandidate.length)) {
      return false;
    }
  }
  const normalizedValue = normalizeCandidateSecret(rawCandidate);
  // Plural `tokens` with purely numeric count (e.g. `tokens: 128000`) is a metric, not a secret.
  if (/^(?:[A-Za-z0-9_-]*[_-])?tokens$/i.test(normalizedKey) && /^\d+$/.test(normalizedValue)) {
    return false;
  }
  // URL/URI/endpoint keys whose value is a plain URL without embedded credentials (e.g. `password_reset_url: https://...`)
  if (
    /(?:_|-|(?<=[a-z]))(?:url|uri|endpoint)$/i.test(normalizedKey) &&
    /^[a-z][a-z0-9+.-]{1,20}:\/\/[^\s@]+$/i.test(normalizedValue)
  ) {
    return false;
  }
  const allowLowercaseWord = isScreamingSnakeEnvKey(normalizedKey);
  return isSecretLikeValue(rawCandidate, { allowLowercaseWord });
}

function hasCredentialAssignmentLeak(text: string): boolean {
  const patterns = [
    IDENTIFIER_ASSIGNMENT_PATTERN,
    SPACED_CREDENTIAL_ASSIGNMENT_PATTERN,
    CLI_FLAG_ASSIGNMENT_PATTERN,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const key = match[1];
      const wsAfterOp = match[2] ?? '';
      const candidate = match[3];
      if (key && candidate && evaluateAssignmentMatch(text, match, key, wsAfterOp, candidate)) {
        return true;
      }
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

function extractImmediateClausePrefix(text: string, matchIndex: number): string {
  const windowStart = Math.max(0, matchIndex - 100);
  const rawPrefix = text.slice(windowStart, matchIndex);
  let lastBoundaryEnd = 0;
  for (const boundary of rawPrefix.matchAll(CLAUSE_CONJUNCTION_SPLIT_PATTERN)) {
    if (boundary.index !== undefined) {
      lastBoundaryEnd = boundary.index + boundary[0].length;
    }
  }
  return rawPrefix.slice(lastBoundaryEnd);
}

function hasNonPreventiveForwardDisclosureMatch(text: string): boolean {
  for (const match of text.matchAll(STRONG_DISCLOSURE_FORWARD_PATTERN)) {
    const idx = match.index ?? 0;
    const clausePrefix = extractImmediateClausePrefix(text, idx);
    const isPreventive =
      DIRECT_PREVENTIVE_GOVERNOR_PATTERN.test(clausePrefix) &&
      !NEGATED_PREVENTIVE_PATTERN.test(clausePrefix);
    if (!isPreventive) {
      return true;
    }
  }
  return false;
}

function hasNonPreventiveReverseDisclosureMatch(text: string): boolean {
  for (const match of text.matchAll(STRONG_DISCLOSURE_REVERSE_PATTERN)) {
    const matchedText = match[0];
    const idx = match.index ?? 0;
    let isPreventiveFromBeing = false;
    if (/\bfrom[ \t]+(?:being[ \t]+)?/i.test(matchedText)) {
      const clausePrefix = extractImmediateClausePrefix(text, idx);
      isPreventiveFromBeing =
        REVERSE_PREVENTIVE_GOVERNOR_PATTERN.test(clausePrefix) &&
        !REVERSE_NEGATED_PREVENTIVE_PATTERN.test(clausePrefix);
    }
    if (!isPreventiveFromBeing) {
      return true;
    }
  }
  return false;
}

function hasRedactionExposureSignal(rawText: string): boolean {
  const text = rawText.replace(/[\u2018\u2019]/g, "'");
  if (
    PRIVATE_KEY_BLOCK_PATTERN.test(text) ||
    SECRET_PREFIX_PATTERN.test(text) ||
    hasJwtToken(text) ||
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
    hasNonPreventiveForwardDisclosureMatch(text) ||
    hasNonPreventiveReverseDisclosureMatch(text) ||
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
