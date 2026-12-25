import { RegisterClass } from '@memberjunction/global';
import { BaseServerMiddleware, type ServerMiddlewareContext } from '@memberjunction/server';
import {
  RegisterInboundDigestWebhookRoute,
  ResolveInboundDigestWebhookSecret,
  type WebhookExpressApp,
} from './inbound-digest-webhook.ts';

/**
 * Registers the HMAC-authenticated inbound email digest reply webhook on MJServer before unified
 * bearer authentication, always composing the route path via `ApiRoute()`.
 * Remains cleanly disabled when `COMMUNITY_INBOUND_DIGEST_WEBHOOK_SECRET` is not configured.
 */
@RegisterClass(BaseServerMiddleware, 'CommunityInboundDigestWebhook')
export class CommunityInboundDigestWebhookMiddleware extends BaseServerMiddleware {
  public get Label(): string {
    return 'community:inbound-digest-webhook';
  }

  public get Enabled(): boolean {
    return Boolean(ResolveInboundDigestWebhookSecret());
  }

  public ConfigureExpressApp(app: WebhookExpressApp, context?: ServerMiddlewareContext): void {
    RegisterInboundDigestWebhookRoute(app, {
      apiRoute: context?.ApiRoute,
    });
  }
}
