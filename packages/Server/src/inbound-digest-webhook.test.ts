import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EntityInfo, UserInfo } from '@memberjunction/core';
import { UserCache } from '@memberjunction/generic-database-provider';
import {
  ClearDigestReplyTokenRegistry,
  SignDigestReplyToken,
} from '@mj-biz-apps/community-actions';
import {
  ComputeInboundDigestWebhookSignature,
  CreateInboundDigestWebhookHandler,
  INBOUND_DIGEST_DELIVERY_ID_HEADER,
  INBOUND_DIGEST_SIGNATURE_HEADER,
  INBOUND_DIGEST_TIMESTAMP_HEADER,
  INBOUND_DIGEST_WEBHOOK_SUBPATH,
  InMemoryWebhookIdempotencyStore,
  ParseInboundDigestWebhookPayload,
  RegisterInboundDigestWebhookRoute,
  VerifyInboundDigestWebhookSignature,
  type WebhookHttpRequest,
  type WebhookHttpResponse,
  type WebhookJsonResponseBody,
  type WebhookRequestHandler,
} from './inbound-digest-webhook.ts';

const WEBHOOK_SECRET = 'test-webhook-hmac-secret-c2';
const REPLY_SECRET = 'test-reply-token-secret-c2';
const MEMBER_ID = '11111111-1111-4111-8111-111111111111';
const MEMBER_ROLE_ID = '55555555-5555-4555-8555-555555555555';
const INACTIVE_MEMBER_ID = '66666666-6666-4666-8666-666666666666';
const FORUM_ID = '22222222-2222-4222-8222-222222222222';
const ROOT_POST_ID = '33333333-3333-4333-8333-333333333333';
const CREATED_POST_ID = '44444444-4444-4444-8444-444444444444';
const NOW_SECONDS = 1_766_550_000;

interface MockResponseState {
  statusCode: number;
  body: WebhookJsonResponseBody | null;
}

function createMockResponse(): { res: WebhookHttpResponse; state: MockResponseState } {
  const state: MockResponseState = { statusCode: 200, body: null };
  const res: WebhookHttpResponse = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(body: WebhookJsonResponseBody) {
      state.body = body;
      return res;
    },
  };
  return { res, state };
}

function signedRequest(
  rawBody: string,
  options?: {
    timestamp?: string;
    signature?: string;
    deliveryId?: string;
    secret?: string;
  },
): WebhookHttpRequest {
  const ts = options?.timestamp ?? String(NOW_SECONDS);
  const sig = options?.signature ?? ComputeInboundDigestWebhookSignature(options?.secret ?? WEBHOOK_SECRET, ts, rawBody);
  const headers: Record<string, string | string[] | undefined> = {
    'content-type': 'application/json',
    [INBOUND_DIGEST_TIMESTAMP_HEADER]: ts,
    [INBOUND_DIGEST_SIGNATURE_HEADER]: sig,
  };
  if (options?.deliveryId) {
    headers[INBOUND_DIGEST_DELIVERY_ID_HEADER] = options.deliveryId;
  }
  return { method: 'POST', headers, rawBody };
}

function makeSignedReplyToken(): string {
  ClearDigestReplyTokenRegistry();
  return SignDigestReplyToken({
    memberUserId: MEMBER_ID,
    forumId: FORUM_ID,
    rootPostId: ROOT_POST_ID,
    recipientEmail: 'member@example.com',
    signingSecret: REPLY_SECRET,
    now: new Date(NOW_SECONDS * 1000),
    ttlSeconds: 3600,
  });
}

describe('C2 — ApiRoute() Inbound Digest Reply Webhook', () => {
  it('registers route strictly through ApiRoute() with base path composition', () => {
    const mounted: Array<{ path: string; handler: WebhookRequestHandler }> = [];
    const mountedPath = RegisterInboundDigestWebhookRoute(
      {
        post(routePath, handler) {
          mounted.push({ path: routePath, handler });
        },
      },
      {
        apiRoute: (subpath) => `/api${subpath}`,
        resolveWebhookSecret: () => WEBHOOK_SECRET,
      },
    );

    assert.equal(mountedPath, `/api${INBOUND_DIGEST_WEBHOOK_SUBPATH}`);
    assert.equal(mounted.length, 1);
    assert.equal(mounted[0]?.path, `/api${INBOUND_DIGEST_WEBHOOK_SUBPATH}`);
  });

  it('dispatches valid HMAC-signed payloads to ProcessInboundDigestReplyAction and returns 200', async () => {
    const token = makeSignedReplyToken();
    const rawBody = JSON.stringify({
      replyToAddress: `reply+${token}@reply.bizapps.local`,
      rawBodyText: 'Thanks — confirmed this matches the filing guide.\n\nOn Tue wrote:\n> old text',
      senderEmail: 'member@example.com',
      messageId: 'msg-valid-001',
    });

    let invokedUserId: string | null = null;
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      resolveReplySigningSecret: () => REPLY_SECRET,
      nowSeconds: () => NOW_SECONDS,
      idempotencyStore: new InMemoryWebhookIdempotencyStore(),
      resolveContextUser: async (_payload, verifiedMemberId) => {
        assert.equal(verifiedMemberId, MEMBER_ID);
        return new UserInfo(undefined, { ID: MEMBER_ID, Email: 'member@example.com', Name: 'Member' });
      },
      invokeAction: async ({ ContextUser, Params }) => {
        invokedUserId = ContextUser.ID;
        assert.ok(Params.some((p) => p.Name === 'ReplyToAddress'));
        assert.ok(Params.some((p) => p.Name === 'RawBodyText'));
        assert.ok(Params.some((p) => p.Name === 'SenderEmail'));
        return {
          Success: true,
          ResultCode: 'SUCCESS',
          Message: 'Persisted reply.',
          Params: [
            { Name: 'PostID', Value: CREATED_POST_ID, Type: 'Output' },
            { Name: 'ForumID', Value: FORUM_ID, Type: 'Output' },
            { Name: 'RootPostID', Value: ROOT_POST_ID, Type: 'Output' },
            { Name: 'Status', Value: 'Published', Type: 'Output' },
          ],
        };
      },
    });

    const { res, state } = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'deliv-001' }), res);

    assert.equal(state.statusCode, 200);
    assert.equal(invokedUserId, MEMBER_ID);
    assert.equal(state.body?.ok, true);
    assert.equal(state.body?.postId, CREATED_POST_ID);
    assert.equal(state.body?.forumId, FORUM_ID);
    assert.equal(state.body?.rootPostId, ROOT_POST_ID);
  });

  it('rejects missing or invalid HMAC-SHA256 signatures with 401', async () => {
    const rawBody = JSON.stringify({
      replyToken: 'tok-123',
      rawBodyText: 'Hello world',
    });
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      nowSeconds: () => NOW_SECONDS,
    });

    const missingSig = createMockResponse();
    await handler(
      { method: 'POST', headers: { [INBOUND_DIGEST_TIMESTAMP_HEADER]: String(NOW_SECONDS) }, rawBody },
      missingSig.res,
    );
    assert.equal(missingSig.state.statusCode, 401);
    assert.equal(missingSig.state.body?.errorCode, 'MISSING_SIGNATURE');

    const badSig = createMockResponse();
    await handler(
      signedRequest(rawBody, { signature: `sha256=${'a'.repeat(64)}` }),
      badSig.res,
    );
    assert.equal(badSig.state.statusCode, 401);
    assert.equal(badSig.state.body?.errorCode, 'INVALID_SIGNATURE');
  });

  it('rejects stale timestamps outside replay window with 401', async () => {
    const rawBody = JSON.stringify({
      replyToken: 'tok-123',
      rawBodyText: 'Stale replay attempt',
    });
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      nowSeconds: () => NOW_SECONDS,
      replayWindowSeconds: 300,
    });

    const staleTs = String(NOW_SECONDS - 600);
    const { res, state } = createMockResponse();
    await handler(signedRequest(rawBody, { timestamp: staleTs }), res);

    assert.equal(state.statusCode, 401);
    assert.equal(state.body?.errorCode, 'STALE_TIMESTAMP');

    const verifyCheck = VerifyInboundDigestWebhookSignature({
      secret: WEBHOOK_SECRET,
      timestampHeader: staleTs,
      signatureHeader: ComputeInboundDigestWebhookSignature(WEBHOOK_SECRET, staleTs, rawBody),
      rawBody,
      nowSeconds: NOW_SECONDS,
      maxSkewSeconds: 300,
    });
    assert.equal(verifyCheck.valid, false);
    if (!verifyCheck.valid) {
      assert.equal(verifyCheck.errorCode, 'STALE_TIMESTAMP');
    }
  });

  it('rejects duplicate replay delivery IDs within the window with 409', async () => {
    const token = makeSignedReplyToken();
    const rawBody = JSON.stringify({
      replyToAddress: `reply+${token}@reply.bizapps.local`,
      rawBodyText: 'Idempotent reply',
      senderEmail: 'member@example.com',
      messageId: 'msg-dup-1',
    });

    let calls = 0;
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      resolveReplySigningSecret: () => REPLY_SECRET,
      nowSeconds: () => NOW_SECONDS,
      idempotencyStore: new InMemoryWebhookIdempotencyStore(),
      resolveContextUser: async () => new UserInfo(undefined, { ID: MEMBER_ID, Email: 'member@example.com' }),
      invokeAction: async () => {
        calls += 1;
        return { Success: true, ResultCode: 'SUCCESS', Message: 'OK' };
      },
    });

    const first = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'deliv-dup' }), first.res);
    assert.equal(first.state.statusCode, 200);

    const second = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'deliv-dup' }), second.res);
    assert.equal(second.state.statusCode, 409);
    assert.equal(second.state.body?.errorCode, 'DUPLICATE_DELIVERY');
    assert.equal(calls, 1);
  });

  it('rejects malformed JSON and invalid payload schemas with 400', async () => {
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      nowSeconds: () => NOW_SECONDS,
    });

    const badJson = '{not-valid-json';
    const r1 = createMockResponse();
    await handler(signedRequest(badJson), r1.res);
    assert.equal(r1.state.statusCode, 400);
    assert.equal(r1.state.body?.errorCode, 'MALFORMED_JSON');

    const missingTarget = JSON.stringify({ rawBodyText: 'Missing reply target' });
    const r2 = createMockResponse();
    await handler(signedRequest(missingTarget), r2.res);
    assert.equal(r2.state.statusCode, 400);
    assert.equal(r2.state.body?.errorCode, 'INVALID_PAYLOAD');

    const badSender = ParseInboundDigestWebhookPayload(
      JSON.stringify({ replyToken: 'abc', rawBodyText: 'hi', senderEmail: 'not-an-email' }),
    );
    assert.equal(badSender.valid, false);
    if (!badSender.valid) {
      assert.equal(badSender.errorCode, 'INVALID_PAYLOAD');
    }
  });

  it('maps unexpected action failures and throws to 500 and releases idempotency key for retry', async () => {
    const token = makeSignedReplyToken();
    const rawBody = JSON.stringify({
      replyToAddress: `reply+${token}@reply.bizapps.local`,
      rawBodyText: 'Retryable failure test',
      senderEmail: 'member@example.com',
      messageId: 'msg-retry-1',
    });

    const idempotencyStore = new InMemoryWebhookIdempotencyStore();
    let attempt = 0;
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      resolveReplySigningSecret: () => REPLY_SECRET,
      nowSeconds: () => NOW_SECONDS,
      idempotencyStore,
      resolveContextUser: async () => new UserInfo(undefined, { ID: MEMBER_ID, Email: 'member@example.com' }),
      invokeAction: async () => {
        attempt += 1;
        if (attempt === 1) {
          return { Success: false, ResultCode: 'SAVE_FAILED', Message: 'Transient DB error' };
        }
        return { Success: true, ResultCode: 'SUCCESS', Message: 'Saved on retry' };
      },
    });

    const first = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'deliv-retry' }), first.res);
    assert.equal(first.state.statusCode, 500);
    assert.equal(first.state.body?.errorCode, 'SAVE_FAILED');

    const retry = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'deliv-retry' }), retry.res);
    assert.equal(retry.state.statusCode, 200);
    assert.equal(attempt, 2);
  });

  it('fails closed with 500 when webhook HMAC secret is not configured', async () => {
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => null,
      nowSeconds: () => NOW_SECONDS,
    });
    const rawBody = JSON.stringify({ replyToken: 'tok', rawBodyText: 'body' });
    const { res, state } = createMockResponse();
    await handler(signedRequest(rawBody), res);
    assert.equal(state.statusCode, 500);
    assert.equal(state.body?.errorCode, 'WEBHOOK_SECRET_NOT_CONFIGURED');
  });

  it('resolves hydrated UserInfo with UserRoles from UserCache via default path without resolveContextUser override', async () => {
    const previousUsers = [...UserCache.Instance.Users];
    try {
      const hydratedUser = new UserInfo(undefined, {
        ID: MEMBER_ID,
        Name: 'Hydrated Member',
        Email: 'member@example.com',
        IsActive: true,
        UserRoles: [
          {
            ID: '77777777-7777-4777-8777-777777777777',
            UserID: MEMBER_ID,
            RoleID: MEMBER_ROLE_ID,
            RoleName: 'Community Member',
          },
        ],
      });
      UserCache.Instance.SetUsers([hydratedUser]);

      const forumPostEntity = new EntityInfo({
        ID: '88888888-8888-4888-8888-888888888888',
        Name: 'MJ_BizApps_Community: Forum Posts',
        AllowCreateAPI: true,
        AllowUpdateAPI: true,
        AllowDeleteAPI: false,
        EntityPermissions: [
          {
            ID: '99999999-9999-4999-8999-999999999999',
            EntityID: '88888888-8888-4888-8888-888888888888',
            RoleID: MEMBER_ROLE_ID,
            CanRead: true,
            CanCreate: true,
            CanUpdate: false,
            CanDelete: false,
          },
        ],
      });

      const token = makeSignedReplyToken();
      const rawBody = JSON.stringify({
        replyToAddress: `reply+${token}@reply.bizapps.local`,
        rawBodyText: 'Default UserCache resolver verification',
        senderEmail: 'member@example.com',
        messageId: 'msg-default-cache-1',
      });

      let capturedUser: UserInfo | null = null;
      const handler = CreateInboundDigestWebhookHandler({
        resolveWebhookSecret: () => WEBHOOK_SECRET,
        resolveReplySigningSecret: () => REPLY_SECRET,
        nowSeconds: () => NOW_SECONDS,
        idempotencyStore: new InMemoryWebhookIdempotencyStore(),
        // Intentionally NO resolveContextUser override to exercise the live default path.
        invokeAction: async ({ ContextUser }) => {
          capturedUser = ContextUser;
          return { Success: true, ResultCode: 'SUCCESS', Message: 'OK' };
        },
      });

      const { res, state } = createMockResponse();
      await handler(signedRequest(rawBody), res);

      assert.equal(state.statusCode, 200);
      assert.ok(capturedUser, 'expected ContextUser passed to invokeAction');
      assert.equal(capturedUser.ID, MEMBER_ID);
      assert.ok(Array.isArray(capturedUser.UserRoles) && capturedUser.UserRoles.length === 1);
      assert.equal(capturedUser.UserRoles[0]?.RoleID, MEMBER_ROLE_ID);

      const perms = forumPostEntity.GetUserPermisions(capturedUser);
      assert.equal(perms.CanRead, true);
      assert.equal(perms.CanCreate, true);
      assert.equal(perms.CanDelete, false);
    } finally {
      UserCache.Instance.SetUsers(previousUsers);
    }
  });

  it('rejects inactive users from UserCache via default path with 403 and never falls back to system user', async () => {
    const previousUsers = [...UserCache.Instance.Users];
    try {
      const inactiveUser = new UserInfo(undefined, {
        ID: INACTIVE_MEMBER_ID,
        Name: 'Inactive Member',
        Email: 'inactive@example.com',
        IsActive: false,
        UserRoles: [
          {
            ID: '77777777-7777-4777-8777-777777777778',
            UserID: INACTIVE_MEMBER_ID,
            RoleID: MEMBER_ROLE_ID,
          },
        ],
      });
      UserCache.Instance.SetUsers([inactiveUser]);

      ClearDigestReplyTokenRegistry();
      const token = SignDigestReplyToken({
        memberUserId: INACTIVE_MEMBER_ID,
        forumId: FORUM_ID,
        rootPostId: ROOT_POST_ID,
        recipientEmail: 'inactive@example.com',
        signingSecret: REPLY_SECRET,
        now: new Date(NOW_SECONDS * 1000),
        ttlSeconds: 3600,
      });
      const rawBody = JSON.stringify({
        replyToAddress: `reply+${token}@reply.bizapps.local`,
        rawBodyText: 'Should be blocked for inactive account',
        senderEmail: 'inactive@example.com',
        messageId: 'msg-inactive-1',
      });

      let actionInvoked = false;
      const handler = CreateInboundDigestWebhookHandler({
        resolveWebhookSecret: () => WEBHOOK_SECRET,
        resolveReplySigningSecret: () => REPLY_SECRET,
        nowSeconds: () => NOW_SECONDS,
        idempotencyStore: new InMemoryWebhookIdempotencyStore(),
        invokeAction: async () => {
          actionInvoked = true;
          return { Success: true, ResultCode: 'SUCCESS', Message: 'OK' };
        },
      });

      const { res, state } = createMockResponse();
      await handler(signedRequest(rawBody), res);

      assert.equal(state.statusCode, 403);
      assert.equal(state.body?.errorCode, 'USER_INACTIVE');
      assert.equal(actionInvoked, false);
    } finally {
      UserCache.Instance.SetUsers(previousUsers);
    }
  });

  it('prevents replay bypass when unsigned x-community-delivery-id header is mutated', async () => {
    const token = makeSignedReplyToken();
    const rawBody = JSON.stringify({
      replyToAddress: `reply+${token}@reply.bizapps.local`,
      rawBodyText: 'Signed body replay check',
      senderEmail: 'member@example.com',
      messageId: 'msg-header-tamper-1',
    });

    let calls = 0;
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      resolveReplySigningSecret: () => REPLY_SECRET,
      nowSeconds: () => NOW_SECONDS,
      idempotencyStore: new InMemoryWebhookIdempotencyStore(),
      resolveContextUser: async () => new UserInfo(undefined, { ID: MEMBER_ID, Email: 'member@example.com' }),
      invokeAction: async () => {
        calls += 1;
        return { Success: true, ResultCode: 'SUCCESS', Message: 'OK' };
      },
    });

    const d1 = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'd1' }), d1.res);
    assert.equal(d1.state.statusCode, 200);

    const d2 = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'd2' }), d2.res);
    assert.equal(d2.state.statusCode, 409);
    assert.equal(d2.state.body?.errorCode, 'DUPLICATE_DELIVERY');

    const d3 = createMockResponse();
    await handler(signedRequest(rawBody, { deliveryId: 'd3' }), d3.res);
    assert.equal(d3.state.statusCode, 409);
    assert.equal(d3.state.body?.errorCode, 'DUPLICATE_DELIVERY');
    assert.equal(calls, 1);
  });

  it('prevents replay of re-signed redelivery carrying the same signed messageId', async () => {
    const token = makeSignedReplyToken();
    const rawBody = JSON.stringify({
      replyToAddress: `reply+${token}@reply.bizapps.local`,
      rawBodyText: 'Same messageId re-signed check',
      senderEmail: 'member@example.com',
      messageId: 'msg-resigned-001',
    });

    let calls = 0;
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      resolveReplySigningSecret: () => REPLY_SECRET,
      nowSeconds: () => NOW_SECONDS,
      idempotencyStore: new InMemoryWebhookIdempotencyStore(),
      resolveContextUser: async () => new UserInfo(undefined, { ID: MEMBER_ID, Email: 'member@example.com' }),
      invokeAction: async () => {
        calls += 1;
        return { Success: true, ResultCode: 'SUCCESS', Message: 'OK' };
      },
    });

    const first = createMockResponse();
    await handler(signedRequest(rawBody, { timestamp: String(NOW_SECONDS) }), first.res);
    assert.equal(first.state.statusCode, 200);

    // Re-signed with a different timestamp inside the replay window, same signed messageId.
    const second = createMockResponse();
    await handler(signedRequest(rawBody, { timestamp: String(NOW_SECONDS + 10) }), second.res);
    assert.equal(second.state.statusCode, 409);
    assert.equal(second.state.body?.errorCode, 'DUPLICATE_DELIVERY');
    assert.equal(calls, 1);
  });

  it('keeps idempotency claim alive for timestampSeconds + replayWindowSeconds on future-skewed requests', async () => {
    const replayWindow = 300;
    let currentClock = NOW_SECONDS;
    const futureTs = String(NOW_SECONDS + replayWindow);
    const token = makeSignedReplyToken();
    const rawBody = JSON.stringify({
      replyToAddress: `reply+${token}@reply.bizapps.local`,
      rawBodyText: 'Future skewed timestamp replay test',
      senderEmail: 'member@example.com',
      messageId: 'msg-future-skew-001',
    });

    let calls = 0;
    const handler = CreateInboundDigestWebhookHandler({
      resolveWebhookSecret: () => WEBHOOK_SECRET,
      resolveReplySigningSecret: () => REPLY_SECRET,
      replayWindowSeconds: replayWindow,
      nowSeconds: () => currentClock,
      idempotencyStore: new InMemoryWebhookIdempotencyStore(),
      resolveContextUser: async () => new UserInfo(undefined, { ID: MEMBER_ID, Email: 'member@example.com' }),
      invokeAction: async () => {
        calls += 1;
        return { Success: true, ResultCode: 'SUCCESS', Message: 'OK' };
      },
    });

    // Accepted at t = NOW_SECONDS (timestamp is NOW_SECONDS + 300, right on the edge of valid skew).
    const first = createMockResponse();
    await handler(signedRequest(rawBody, { timestamp: futureTs }), first.res);
    assert.equal(first.state.statusCode, 200);

    // Advance past NOW_SECONDS + 300 (where a buggy `now + window` claim would already have expired),
    // but still within `futureTs + replayWindow` (NOW_SECONDS + 600).
    currentClock = NOW_SECONDS + replayWindow + 1;
    const replayMidWindow = createMockResponse();
    await handler(signedRequest(rawBody, { timestamp: futureTs }), replayMidWindow.res);
    assert.equal(replayMidWindow.state.statusCode, 409);
    assert.equal(replayMidWindow.state.body?.errorCode, 'DUPLICATE_DELIVERY');

    // Right at the boundary NOW_SECONDS + 600 it is still rejected as duplicate.
    currentClock = NOW_SECONDS + replayWindow * 2;
    const replayBoundary = createMockResponse();
    await handler(signedRequest(rawBody, { timestamp: futureTs }), replayBoundary.res);
    assert.equal(replayBoundary.state.statusCode, 409);

    // At NOW_SECONDS + 601 the timestamp check itself rejects it as stale.
    currentClock = NOW_SECONDS + replayWindow * 2 + 1;
    const replayExpired = createMockResponse();
    await handler(signedRequest(rawBody, { timestamp: futureTs }), replayExpired.res);
    assert.equal(replayExpired.state.statusCode, 401);
    assert.equal(replayExpired.state.body?.errorCode, 'STALE_TIMESTAMP');

    assert.equal(calls, 1);
  });
});
