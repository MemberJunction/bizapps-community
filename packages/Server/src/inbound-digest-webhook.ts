import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseProviderBase, Metadata, UserInfo } from '@memberjunction/core';
import { UserCache } from '@memberjunction/generic-database-provider';
import { IsValidUUID, UUIDsEqual } from '@memberjunction/global';
import { ApiRoute } from '@memberjunction/server';
import {
  ProcessInboundDigestReplyAction,
  ResolveDigestReplySigningSecret,
  VerifyDigestReplyToken,
} from '@mj-biz-apps/community-actions';

/** Structural parameter contract matching `@memberjunction/actions-base` `ActionParam` without adding a direct dep. */
export interface WebhookActionParam {
  Name: string;
  Value: string | number | boolean | null | undefined;
  Type: 'Input' | 'Output' | 'Both';
}

/** Structural result contract matching `@memberjunction/actions-base` `ActionResultSimple`. */
export interface WebhookActionResult {
  Success: boolean;
  ResultCode?: string;
  Message?: string;
  Params?: ReadonlyArray<WebhookActionParam>;
}

/** Relative route subpath composed through `ApiRoute()` so `MJAPI_BASE_PATH` is always respected. */
export const INBOUND_DIGEST_WEBHOOK_SUBPATH = '/community/webhooks/digest-reply';

export const INBOUND_DIGEST_SIGNATURE_HEADER = 'x-community-signature';
export const INBOUND_DIGEST_TIMESTAMP_HEADER = 'x-community-timestamp';
export const INBOUND_DIGEST_DELIVERY_ID_HEADER = 'x-community-delivery-id';

export const INBOUND_DIGEST_WEBHOOK_SECRET_ENV = 'COMMUNITY_INBOUND_DIGEST_WEBHOOK_SECRET';
export const DEFAULT_REPLAY_WINDOW_SECONDS = 300;
export const DEFAULT_MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
export const MAX_IDEMPOTENCY_ENTRIES = 10_000;

/** Minimal JSON-safe value types for webhook response envelopes (zero `any` / `unknown`). */
export type WebhookJsonPrimitive = string | number | boolean | null;
export type WebhookJsonValue = WebhookJsonPrimitive | WebhookJsonValue[] | { [key: string]: WebhookJsonValue };

export interface WebhookJsonResponseBody {
  ok: boolean;
  errorCode?: string;
  resultCode?: string;
  message?: string;
  postId?: string | null;
  forumId?: string | null;
  rootPostId?: string | null;
  status?: string | null;
}

/** Raw JSON body shape accepted from pre-parsed middleware (e.g. Express `express.json()`). */
export interface InboundDigestWebhookRawJson {
  replyToAddress?: string | number | boolean | null;
  replyToken?: string | number | boolean | null;
  rawBodyText?: string | number | boolean | null;
  senderEmail?: string | number | boolean | null;
  messageId?: string | number | boolean | null;
}

export interface InboundDigestWebhookPayload {
  replyToAddress: string | null;
  replyToken: string | null;
  rawBodyText: string;
  senderEmail: string | null;
  messageId: string | null;
}

export interface WebhookHttpRequest {
  method?: string;
  url?: string;
  path?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: InboundDigestWebhookRawJson | string | Buffer | null;
  rawBody?: Buffer | string;
  on?(event: 'data', listener: (chunk: Buffer | string) => void): void;
  on?(event: 'end', listener: () => void): void;
  on?(event: 'error', listener: (err: Error) => void): void;
}

export interface WebhookHttpResponse {
  status(code: number): WebhookHttpResponse;
  json(body: WebhookJsonResponseBody): WebhookHttpResponse | void;
  setHeader?(name: string, value: string): void;
}

export type WebhookRequestHandler = (req: WebhookHttpRequest, res: WebhookHttpResponse) => Promise<void> | void;

export interface WebhookExpressApp {
  post(path: string, handler: WebhookRequestHandler): void;
}

export interface SignatureVerificationSuccess {
  valid: true;
  timestampSeconds: number;
}

export interface SignatureVerificationFailure {
  valid: false;
  httpStatus: 401 | 500;
  errorCode:
    | 'WEBHOOK_SECRET_NOT_CONFIGURED'
    | 'MISSING_SIGNATURE'
    | 'MISSING_TIMESTAMP'
    | 'INVALID_TIMESTAMP'
    | 'STALE_TIMESTAMP'
    | 'INVALID_SIGNATURE';
  reason: string;
}

export type SignatureVerificationResult = SignatureVerificationSuccess | SignatureVerificationFailure;

export interface PayloadParseResult {
  valid: boolean;
  payload?: InboundDigestWebhookPayload;
  errorCode?: 'MALFORMED_JSON' | 'INVALID_PAYLOAD';
  reason?: string;
}

interface BoundedStringResult {
  ok: boolean;
  value?: string | null;
  reason?: string;
}

interface RawBodyReadResult {
  ok: boolean;
  rawBody?: string;
  reason?: string;
}

/**
 * Bounded **in-memory, single-instance** idempotency/replay cache preventing duplicate webhook
 * delivery within the replay window.
 *
 * **Limitation:** Claims live only in the current Node.js process heap. Process restarts or
 * multi-instance MJAPI deployments do not share this state, so production multi-instance hosts
 * should supply a shared durable idempotency store via `InboundDigestWebhookOptions.idempotencyStore`
 * (or enforce replay deduplication at the API gateway / persistent database layer).
 */
export class InMemoryWebhookIdempotencyStore {
  private readonly _seen = new Map<string, number>();
  private readonly _maxEntries: number;

  public constructor(maxEntries: number = MAX_IDEMPOTENCY_ENTRIES) {
    this._maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  /** Claims `key` until `nowSeconds + ttlSeconds`. Returns `false` if already claimed and unexpired. */
  public TryClaim(key: string, nowSeconds: number, ttlSeconds: number): boolean {
    this.pruneExpired(nowSeconds);
    const existingExpiry = this._seen.get(key);
    if (existingExpiry !== undefined && existingExpiry > nowSeconds) {
      return false;
    }
    if (this._seen.size >= this._maxEntries) {
      const oldestKey = this._seen.keys().next().value;
      if (oldestKey !== undefined) {
        this._seen.delete(oldestKey);
      }
    }
    this._seen.set(key, nowSeconds + Math.max(1, Math.floor(ttlSeconds)));
    return true;
  }

  /** Releases a previously claimed key (used on transient 5xx failures so providers can retry). */
  public Release(key: string): void {
    this._seen.delete(key);
  }

  public Clear(): void {
    this._seen.clear();
  }

  public get Size(): number {
    return this._seen.size;
  }

  private pruneExpired(nowSeconds: number): void {
    for (const [key, expiresAt] of this._seen.entries()) {
      if (expiresAt <= nowSeconds) {
        this._seen.delete(key);
      }
    }
  }
}

export interface InboundDigestWebhookOptions {
  /** Resolves the HMAC-SHA256 webhook secret. Defaults to `process.env.COMMUNITY_INBOUND_DIGEST_WEBHOOK_SECRET`. */
  resolveWebhookSecret?: () => string | null | undefined;
  /** Resolves the server reply-token HMAC secret used for token validation. */
  resolveReplySigningSecret?: () => string;
  /** Resolves the server `UserInfo` matching the bound digest recipient. Required in live mode. */
  resolveContextUser?: (payload: InboundDigestWebhookPayload, verifiedMemberUserId: string | null) => Promise<UserInfo | null>;
  /** Optional action execution override for deterministic unit testing. */
  invokeAction?: (params: { Params: WebhookActionParam[]; ContextUser: UserInfo }) => Promise<WebhookActionResult>;
  /** Optional `ApiRoute` builder override (defaults to `@memberjunction/server`'s `ApiRoute`). */
  apiRoute?: (subpath: string) => string;
  /** Optional replay/idempotency store (defaults to a fresh bounded {@link InMemoryWebhookIdempotencyStore}). */
  idempotencyStore?: InMemoryWebhookIdempotencyStore;
  /** Allowed clock skew / replay window in seconds. Defaults to 300s (5 min). */
  replayWindowSeconds?: number;
  /** Maximum accepted raw request body size in bytes. Defaults to 256 KiB. */
  maxBodyBytes?: number;
  /** Clock override (Unix epoch seconds) for deterministic tests. */
  nowSeconds?: () => number;
}

/** Reads the configured inbound webhook HMAC secret from environment variables (never hardcoded). */
export function ResolveInboundDigestWebhookSecret(): string | null {
  const configured = process.env[INBOUND_DIGEST_WEBHOOK_SECRET_ENV]?.trim();
  return configured && configured.length > 0 ? configured : null;
}

/** Computes the canonical `sha256=<hex>` HMAC-SHA256 signature over `${timestamp}.${rawBody}`. */
export function ComputeInboundDigestWebhookSignature(secret: string, timestamp: string, rawBody: string): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return `sha256=${digest}`;
}

function getHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    const raw = Array.isArray(value) ? value[0] : value;
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  }
  return null;
}

function parseHexSignature(headerValue: string): Buffer | null {
  const trimmed = headerValue.trim();
  const hex = trimmed.toLowerCase().startsWith('sha256=') ? trimmed.slice(7).trim() : trimmed;
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    return null;
  }
  return Buffer.from(hex, 'hex');
}

/**
 * Verifies the webhook HMAC-SHA256 signature using `crypto.timingSafeEqual` and enforces
 * a strict timestamp replay window (`|now - timestamp| <= maxSkewSeconds`).
 */
export function VerifyInboundDigestWebhookSignature(params: {
  secret: string | null | undefined;
  timestampHeader: string | null;
  signatureHeader: string | null;
  rawBody: string;
  nowSeconds?: number;
  maxSkewSeconds?: number;
}): SignatureVerificationResult {
  const secret = params.secret?.trim();
  if (!secret) {
    return {
      valid: false,
      httpStatus: 500,
      errorCode: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      reason: `${INBOUND_DIGEST_WEBHOOK_SECRET_ENV} is not configured on the server.`,
    };
  }

  const timestampHeader = params.timestampHeader?.trim() ?? '';
  if (!timestampHeader) {
    return {
      valid: false,
      httpStatus: 401,
      errorCode: 'MISSING_TIMESTAMP',
      reason: `Missing required ${INBOUND_DIGEST_TIMESTAMP_HEADER} header.`,
    };
  }

  if (!/^\d{1,12}$/.test(timestampHeader)) {
    return {
      valid: false,
      httpStatus: 401,
      errorCode: 'INVALID_TIMESTAMP',
      reason: `${INBOUND_DIGEST_TIMESTAMP_HEADER} must be a Unix epoch timestamp in seconds.`,
    };
  }

  const timestampSeconds = Number(timestampHeader);
  if (!Number.isSafeInteger(timestampSeconds) || timestampSeconds <= 0) {
    return {
      valid: false,
      httpStatus: 401,
      errorCode: 'INVALID_TIMESTAMP',
      reason: `${INBOUND_DIGEST_TIMESTAMP_HEADER} is out of range.`,
    };
  }

  const nowSeconds = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxSkewSeconds = Math.max(1, params.maxSkewSeconds ?? DEFAULT_REPLAY_WINDOW_SECONDS);
  if (Math.abs(nowSeconds - timestampSeconds) > maxSkewSeconds) {
    return {
      valid: false,
      httpStatus: 401,
      errorCode: 'STALE_TIMESTAMP',
      reason: `Webhook timestamp is outside the ${maxSkewSeconds}-second replay window.`,
    };
  }

  const signatureHeader = params.signatureHeader?.trim() ?? '';
  if (!signatureHeader) {
    return {
      valid: false,
      httpStatus: 401,
      errorCode: 'MISSING_SIGNATURE',
      reason: `Missing required ${INBOUND_DIGEST_SIGNATURE_HEADER} header.`,
    };
  }

  const providedBuf = parseHexSignature(signatureHeader);
  if (!providedBuf) {
    return {
      valid: false,
      httpStatus: 401,
      errorCode: 'INVALID_SIGNATURE',
      reason: `${INBOUND_DIGEST_SIGNATURE_HEADER} must be a 64-character hex SHA-256 HMAC (optionally prefixed with sha256=).`,
    };
  }

  const expectedBuf = createHmac('sha256', secret).update(`${timestampHeader}.${params.rawBody}`).digest();
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return {
      valid: false,
      httpStatus: 401,
      errorCode: 'INVALID_SIGNATURE',
      reason: 'Webhook HMAC-SHA256 signature verification failed.',
    };
  }

  return { valid: true, timestampSeconds };
}

function readOptionalBoundedString(
  record: InboundDigestWebhookRawJson,
  field: keyof InboundDigestWebhookRawJson,
  maxLen: number,
): BoundedStringResult {
  const raw = record[field];
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, reason: `Field "${field}" must be a string when supplied.` };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > maxLen) {
    return { ok: false, reason: `Field "${field}" exceeds maximum length of ${maxLen} characters.` };
  }
  return { ok: true, value: trimmed };
}

/** Strictly parses and validates an inbound digest reply webhook JSON payload. */
export function ParseInboundDigestWebhookPayload(rawBody: string): PayloadParseResult {
  if (!rawBody || !rawBody.trim()) {
    return { valid: false, errorCode: 'MALFORMED_JSON', reason: 'Webhook request body is empty.' };
  }

  let parsed: InboundDigestWebhookRawJson | string | number | boolean | null;
  try {
    parsed = JSON.parse(rawBody) as InboundDigestWebhookRawJson | string | number | boolean | null;
  } catch {
    return { valid: false, errorCode: 'MALFORMED_JSON', reason: 'Webhook request body is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, errorCode: 'INVALID_PAYLOAD', reason: 'Webhook payload must be a JSON object.' };
  }

  const replyToAddressRes = readOptionalBoundedString(parsed, 'replyToAddress', 512);
  if (!replyToAddressRes.ok) return { valid: false, errorCode: 'INVALID_PAYLOAD', reason: replyToAddressRes.reason };

  const replyTokenRes = readOptionalBoundedString(parsed, 'replyToken', 512);
  if (!replyTokenRes.ok) return { valid: false, errorCode: 'INVALID_PAYLOAD', reason: replyTokenRes.reason };

  if (!replyToAddressRes.value && !replyTokenRes.value) {
    return {
      valid: false,
      errorCode: 'INVALID_PAYLOAD',
      reason: 'Either "replyToAddress" or "replyToken" must be provided as a non-empty string.',
    };
  }

  const rawBodyTextRes = readOptionalBoundedString(parsed, 'rawBodyText', 128_000);
  if (!rawBodyTextRes.ok) return { valid: false, errorCode: 'INVALID_PAYLOAD', reason: rawBodyTextRes.reason };
  if (!rawBodyTextRes.value) {
    return {
      valid: false,
      errorCode: 'INVALID_PAYLOAD',
      reason: 'Field "rawBodyText" is required and must be a non-empty string.',
    };
  }

  const senderEmailRes = readOptionalBoundedString(parsed, 'senderEmail', 320);
  if (!senderEmailRes.ok) return { valid: false, errorCode: 'INVALID_PAYLOAD', reason: senderEmailRes.reason };
  if (senderEmailRes.value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmailRes.value)) {
    return {
      valid: false,
      errorCode: 'INVALID_PAYLOAD',
      reason: 'Field "senderEmail" must be a valid email address when supplied.',
    };
  }

  const messageIdRes = readOptionalBoundedString(parsed, 'messageId', 256);
  if (!messageIdRes.ok) return { valid: false, errorCode: 'INVALID_PAYLOAD', reason: messageIdRes.reason };

  return {
    valid: true,
    payload: {
      replyToAddress: replyToAddressRes.value,
      replyToken: replyTokenRes.value,
      rawBodyText: rawBodyTextRes.value,
      senderEmail: senderEmailRes.value,
      messageId: messageIdRes.value,
    },
  };
}

async function readRawRequestBody(req: WebhookHttpRequest, maxBodyBytes: number): Promise<RawBodyReadResult> {
  if (Buffer.isBuffer(req.rawBody)) {
    if (req.rawBody.byteLength > maxBodyBytes) {
      return { ok: false, reason: `Payload exceeds maximum size of ${maxBodyBytes} bytes.` };
    }
    return { ok: true, rawBody: req.rawBody.toString('utf8') };
  }
  if (typeof req.rawBody === 'string') {
    if (Buffer.byteLength(req.rawBody, 'utf8') > maxBodyBytes) {
      return { ok: false, reason: `Payload exceeds maximum size of ${maxBodyBytes} bytes.` };
    }
    return { ok: true, rawBody: req.rawBody };
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.byteLength > maxBodyBytes) {
      return { ok: false, reason: `Payload exceeds maximum size of ${maxBodyBytes} bytes.` };
    }
    return { ok: true, rawBody: req.body.toString('utf8') };
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > maxBodyBytes) {
      return { ok: false, reason: `Payload exceeds maximum size of ${maxBodyBytes} bytes.` };
    }
    return { ok: true, rawBody: req.body };
  }
  if (req.body && typeof req.body === 'object') {
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > maxBodyBytes) {
      return { ok: false, reason: `Payload exceeds maximum size of ${maxBodyBytes} bytes.` };
    }
    return { ok: true, rawBody: serialized };
  }

  if (typeof req.on !== 'function') {
    return { ok: true, rawBody: '' };
  }

  return new Promise<RawBodyReadResult>((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on?.('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      totalBytes += buf.byteLength;
      if (totalBytes > maxBodyBytes) {
        settled = true;
        resolve({ ok: false, reason: `Payload exceeds maximum size of ${maxBodyBytes} bytes.` });
        return;
      }
      chunks.push(buf);
    });
    req.on?.('end', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: true, rawBody: Buffer.concat(chunks).toString('utf8') });
    });
    req.on?.('error', (err) => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, reason: err.message || 'Failed while reading webhook request body.' });
    });
  });
}

function getActionOutputString(result: WebhookActionResult, name: string): string | null {
  const param = result.Params?.find((p) => p.Name.toLowerCase() === name.toLowerCase());
  return typeof param?.Value === 'string' && param.Value.trim() ? param.Value : null;
}

function mapActionFailureStatus(resultCode: string | undefined): 400 | 401 | 403 | 500 {
  switch (resultCode) {
    case 'INVALID_TOKEN_FORMAT':
    case 'UNKNOWN_TOKEN_HANDLE':
    case 'INVALID_SIGNATURE':
    case 'TOKEN_EXPIRED':
    case 'SENDER_MISMATCH':
    case 'MEMBER_MISMATCH':
      return 401;
    case 'ACCESS_REVOKED':
    case 'FORUM_READ_ONLY':
    case 'THREAD_LOCKED':
      return 403;
    case 'MISSING_REPLY_TOKEN':
    case 'EMPTY_REPLY_BODY':
      return 400;
    default:
      return 500;
  }
}

interface DefaultContextUserResolution {
  ok: boolean;
  user?: UserInfo;
  reason?: 'invalid_id' | 'inactive' | 'not_found';
}

function findCachedUserById(userId: string): UserInfo | undefined {
  return UserCache.Instance.Users.find((candidate) => UUIDsEqual(candidate.ID, userId));
}

async function resolveContextUserFromCache(verifiedMemberUserId: string | null): Promise<DefaultContextUserResolution> {
  if (!verifiedMemberUserId || !IsValidUUID(verifiedMemberUserId)) {
    return { ok: false, reason: 'invalid_id' };
  }
  try {
    let user = findCachedUserById(verifiedMemberUserId);
    if (!user) {
      const provider = Metadata.Provider;
      if (provider instanceof DatabaseProviderBase) {
        await UserCache.Instance.Refresh(provider);
        user = findCachedUserById(verifiedMemberUserId);
      }
    }
    if (!user) {
      return { ok: false, reason: 'not_found' };
    }
    if (user.IsActive === false) {
      return { ok: false, reason: 'inactive' };
    }
    return { ok: true, user };
  } catch {
    return { ok: false, reason: 'not_found' };
  }
}

/**
 * Computes the canonical SHA-256 idempotency key strictly from HMAC-signed inputs
 * (`${timestamp}.${rawBody}`). Unsigned transport headers (such as `x-community-delivery-id`)
 * are intentionally excluded so attackers cannot bypass replay protection by mutating headers.
 */
export function ComputeSignedRequestIdempotencyKey(timestampHeader: string, rawBody: string): string {
  return `sig:${createHash('sha256').update(`${timestampHeader}.${rawBody}`).digest('hex')}`;
}

/** Computes a secondary idempotency key from the signed `messageId` field to catch re-signed redeliveries. */
export function ComputeMessageIdIdempotencyKey(messageId: string): string {
  return `msg:${createHash('sha256').update(messageId).digest('hex')}`;
}

async function defaultInvokeProcessInboundDigestReply(params: {
  Params: WebhookActionParam[];
  ContextUser: UserInfo;
}): Promise<WebhookActionResult> {
  const action = new ProcessInboundDigestReplyAction();
  const actionRunParams: Parameters<ProcessInboundDigestReplyAction['Run']>[0] = {
    Action: null,
    ContextUser: params.ContextUser,
    Filters: [],
    Params: params.Params.map((p) => ({ Name: p.Name, Value: p.Value, Type: p.Type })),
  };
  return action.Run(actionRunParams);
}

/**
 * Builds the Express-compatible POST handler for inbound email digest reply webhooks.
 * Enforces HMAC-SHA256 verification (`crypto.timingSafeEqual`), timestamp replay window checks,
 * bounded idempotency tracking, strict JSON validation, and server-side invocation of
 * `ProcessInboundDigestReplyAction`.
 */
export function CreateInboundDigestWebhookHandler(options?: InboundDigestWebhookOptions): WebhookRequestHandler {
  const resolveSecret = options?.resolveWebhookSecret ?? ResolveInboundDigestWebhookSecret;
  const resolveReplySecret = options?.resolveReplySigningSecret ?? ResolveDigestReplySigningSecret;
  const idempotencyStore = options?.idempotencyStore ?? new InMemoryWebhookIdempotencyStore();
  const replayWindowSeconds = Math.max(1, options?.replayWindowSeconds ?? DEFAULT_REPLAY_WINDOW_SECONDS);
  const maxBodyBytes = Math.max(1024, options?.maxBodyBytes ?? DEFAULT_MAX_WEBHOOK_BODY_BYTES);
  const nowSecondsFn = options?.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const invokeAction = options?.invokeAction ?? defaultInvokeProcessInboundDigestReply;

  return async (req: WebhookHttpRequest, res: WebhookHttpResponse): Promise<void> => {
    const bodyRead = await readRawRequestBody(req, maxBodyBytes);
    if (!bodyRead.ok) {
      res.status(413).json({ ok: false, errorCode: 'PAYLOAD_TOO_LARGE', message: bodyRead.reason });
      return;
    }

    const nowSeconds = nowSecondsFn();
    const signatureHeader = getHeaderValue(req.headers, INBOUND_DIGEST_SIGNATURE_HEADER);
    const timestampHeader = getHeaderValue(req.headers, INBOUND_DIGEST_TIMESTAMP_HEADER);
    const sigResult = VerifyInboundDigestWebhookSignature({
      secret: resolveSecret(),
      timestampHeader,
      signatureHeader,
      rawBody: bodyRead.rawBody,
      nowSeconds,
      maxSkewSeconds: replayWindowSeconds,
    });

    if (sigResult.valid === false) {
      const failure = sigResult as SignatureVerificationFailure;
      res.status(failure.httpStatus).json({
        ok: false,
        errorCode: failure.errorCode,
        message: failure.reason,
      });
      return;
    }

    const parsedPayload = ParseInboundDigestWebhookPayload(bodyRead.rawBody);
    if (!parsedPayload.valid || !parsedPayload.payload) {
      res.status(400).json({
        ok: false,
        errorCode: parsedPayload.errorCode ?? 'INVALID_PAYLOAD',
        message: parsedPayload.reason ?? 'Invalid webhook payload.',
      });
      return;
    }

    // Note: `x-community-delivery-id` is intentionally informational only because it is not covered
    // by the HMAC-SHA256 signature (`${timestamp}.${rawBody}`). Always claim a key derived solely
    // from signed content, plus a secondary key for the signed `messageId` when present to catch
    // re-signed redeliveries of the same message.
    // Keep claims strictly unexpired (`expiresAt > nowSeconds`) through and including
    // `timestampSeconds + replayWindowSeconds` (the final second accepted by `|now - ts| <= window`)
    // so future-skewed requests cannot be replayed at or before the boundary.
    const claimExpirySeconds = Math.max(
      nowSeconds + replayWindowSeconds + 1,
      sigResult.timestampSeconds + replayWindowSeconds + 1,
    );
    const claimTtlSeconds = Math.max(1, claimExpirySeconds - nowSeconds);

    const signedRequestKey = ComputeSignedRequestIdempotencyKey(timestampHeader ?? '', bodyRead.rawBody);
    const claimedKeys: string[] = [];
    const releaseClaimedKeys = (): void => {
      for (const key of claimedKeys) {
        idempotencyStore.Release(key);
      }
      claimedKeys.length = 0;
    };

    if (!idempotencyStore.TryClaim(signedRequestKey, nowSeconds, claimTtlSeconds)) {
      res.status(409).json({
        ok: false,
        errorCode: 'DUPLICATE_DELIVERY',
        message: 'Inbound digest reply webhook delivery has already been processed.',
      });
      return;
    }
    claimedKeys.push(signedRequestKey);

    if (parsedPayload.payload.messageId) {
      const messageIdKey = ComputeMessageIdIdempotencyKey(parsedPayload.payload.messageId);
      if (!idempotencyStore.TryClaim(messageIdKey, nowSeconds, claimTtlSeconds)) {
        releaseClaimedKeys();
        res.status(409).json({
          ok: false,
          errorCode: 'DUPLICATE_DELIVERY',
          message: 'Inbound digest reply webhook messageId has already been processed.',
        });
        return;
      }
      claimedKeys.push(messageIdKey);
    }

    const replyTarget = parsedPayload.payload.replyToAddress ?? parsedPayload.payload.replyToken ?? '';
    let verifiedMemberUserId: string | null = null;
    try {
      const tokenCheck = VerifyDigestReplyToken(replyTarget, {
        signingSecret: resolveReplySecret(),
        expectedSenderEmail: parsedPayload.payload.senderEmail,
        skipSenderBindingCheck: false,
        now: new Date(nowSeconds * 1000),
      });
      if (tokenCheck.valid) {
        verifiedMemberUserId = tokenCheck.payload.u;
      }
    } catch {
      verifiedMemberUserId = null;
    }

    let contextUser: UserInfo | null = null;
    let inactiveUser = false;
    if (options?.resolveContextUser) {
      contextUser = await options.resolveContextUser(parsedPayload.payload, verifiedMemberUserId);
    } else {
      const defaultResolution = await resolveContextUserFromCache(verifiedMemberUserId);
      if (defaultResolution.ok && defaultResolution.user) {
        contextUser = defaultResolution.user;
      } else if (defaultResolution.reason === 'inactive') {
        inactiveUser = true;
      }
    }

    if (!contextUser) {
      releaseClaimedKeys();
      if (inactiveUser) {
        res.status(403).json({
          ok: false,
          errorCode: 'USER_INACTIVE',
          message: 'The bound community member account is inactive.',
        });
        return;
      }
      res.status(verifiedMemberUserId ? 500 : 401).json({
        ok: false,
        errorCode: verifiedMemberUserId ? 'CONTEXT_USER_UNAVAILABLE' : 'INVALID_REPLY_TOKEN',
        message: verifiedMemberUserId
          ? 'Could not resolve the hydrated server ContextUser from UserCache for inbound digest reply dispatch.'
          : 'Reply token failed verification or is not bound to an active member.',
      });
      return;
    }

    const actionParams: WebhookActionParam[] = [
      {
        Name: parsedPayload.payload.replyToAddress ? 'ReplyToAddress' : 'ReplyToken',
        Value: replyTarget,
        Type: 'Input',
      },
      { Name: 'RawBodyText', Value: parsedPayload.payload.rawBodyText, Type: 'Input' },
    ];
    if (parsedPayload.payload.senderEmail) {
      actionParams.push({ Name: 'SenderEmail', Value: parsedPayload.payload.senderEmail, Type: 'Input' });
    }

    let actionResult: WebhookActionResult;
    try {
      actionResult = await invokeAction({ Params: actionParams, ContextUser: contextUser });
    } catch (err) {
      releaseClaimedKeys();
      res.status(500).json({
        ok: false,
        errorCode: 'ACTION_THROW',
        message: err instanceof Error ? err.message : 'ProcessInboundDigestReplyAction threw an unexpected error.',
      });
      return;
    }

    if (!actionResult.Success) {
      const status = mapActionFailureStatus(actionResult.ResultCode);
      if (status >= 500) {
        releaseClaimedKeys();
      }
      res.status(status).json({
        ok: false,
        errorCode: actionResult.ResultCode || 'ACTION_FAILED',
        message: actionResult.Message || 'ProcessInboundDigestReplyAction failed.',
      });
      return;
    }

    res.status(200).json({
      ok: true,
      resultCode: actionResult.ResultCode || 'SUCCESS',
      message: actionResult.Message || 'Inbound digest reply processed.',
      postId: getActionOutputString(actionResult, 'PostID'),
      forumId: getActionOutputString(actionResult, 'ForumID'),
      rootPostId: getActionOutputString(actionResult, 'RootPostID'),
      status: getActionOutputString(actionResult, 'Status'),
    });
  };
}

/**
 * Registers the inbound email digest reply webhook POST route through `ApiRoute()` from
 * `@memberjunction/server` instead of mounting a raw hardcoded path. Returns the mounted route path.
 */
export function RegisterInboundDigestWebhookRoute(
  app: WebhookExpressApp,
  options?: InboundDigestWebhookOptions,
): string {
  const composeRoute = options?.apiRoute ?? ((subpath: string) => ApiRoute(subpath));
  const routePath = composeRoute(INBOUND_DIGEST_WEBHOOK_SUBPATH);
  const handler = CreateInboundDigestWebhookHandler(options);
  app.post(routePath, handler);
  return routePath;
}
