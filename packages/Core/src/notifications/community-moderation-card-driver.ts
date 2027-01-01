import type { CommunityJsonObject } from '../json-types.ts';
import type {
  BaseNotificationCardDriverLike,
  NotificationActionResult,
  NotificationBadgeTone,
  NotificationCardAction,
  NotificationCardBadge,
  NotificationCardContext,
  NotificationCardMetadataItem,
  NotificationCardModel,
  NotificationCardDriverRegistryLike,
  NotificationFeedRecord,
  NotificationNavigationIntent,
  NotificationResolvedBanner,
} from './notification-card-contracts.ts';
import {
  COMMUNITY_APPLICATION_ID,
  COMMUNITY_MODERATION_CARD_DRIVER_KEY,
  COMMUNITY_NOTIFICATION_TYPES,
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  COMMUNITY_NOTIFICATION_TYPE_NAMES,
  ParseCommunityModerationConfig,
  type CommunityModerationCardConfig,
} from './notification-types.ts';

const FORUM_POSTS_ENTITY_NAME = 'MJ_BizApps_Community: Forum Posts';

export type CommunityModerationInlineActionKey = 'dismiss-flag' | 'hide-post' | 'escalate';

function severityBadgeTone(severity: CommunityModerationCardConfig['severity']): NotificationBadgeTone {
  switch (severity) {
    case 'critical':
    case 'high':
      return 'danger';
    case 'medium':
      return 'warning';
    case 'low':
      return 'info';
    default:
      return 'danger';
  }
}

function formatSeverityLabel(severity: CommunityModerationCardConfig['severity']): string {
  switch (severity) {
    case 'critical':
      return 'Critical Severity';
    case 'high':
      return 'High Severity';
    case 'medium':
      return 'Medium Severity';
    case 'low':
      return 'Low Severity';
    default:
      return 'Moderation Queue';
  }
}

function formatRecommendedAction(action: CommunityModerationCardConfig['recommendedAction']): string | null {
  switch (action) {
    case 'recommend_redaction':
      return 'Recommend Redaction';
    case 'escalate':
      return 'Escalate to Moderator';
    case 'needs_review':
      return 'Needs Moderator Review';
    case 'dismiss':
      return 'Dismiss Recommended';
    default:
      return null;
  }
}

function buildNavigationIntent(
  notification: NotificationFeedRecord,
  config: CommunityModerationCardConfig,
): NotificationNavigationIntent | null {
  const targetPostId = config.postId ?? notification.ResourceRecordID ?? null;
  if (!targetPostId) {
    return null;
  }

  const navConfig: CommunityJsonObject = {
    postId: targetPostId,
  };
  if (config.flagId) {
    navConfig['flagId'] = config.flagId;
  }
  if (config.forumId) {
    navConfig['forumId'] = config.forumId;
  }

  return {
    Kind: 'record',
    EntityName: FORUM_POSTS_ENTITY_NAME,
    RecordID: targetPostId,
    ApplicationID: notification.SourceApplicationID ?? COMMUNITY_APPLICATION_ID,
    Configuration: navConfig,
  };
}

function isNotificationResolved(
  notification: NotificationFeedRecord,
  config: CommunityModerationCardConfig,
  context?: NotificationCardContext,
): boolean {
  if (notification.ActionCompletedAt != null) {
    return true;
  }
  if (context?.ResolvedBanner != null) {
    return true;
  }
  return config.status === 'Dismissed' || config.status === 'ActionTaken';
}

function buildResolvedBanner(
  notification: NotificationFeedRecord,
  config: CommunityModerationCardConfig,
  context?: NotificationCardContext,
): NotificationResolvedBanner | null {
  if (context?.ResolvedBanner) {
    return context.ResolvedBanner;
  }
  if (!isNotificationResolved(notification, config, context)) {
    return null;
  }

  const outcome = config.resolutionOutcome ?? (config.status === 'Dismissed' ? 'Dismissed' : 'Resolved');
  return {
    Label: `Moderation ${outcome}`,
    Detail: config.reasonCategory
      ? `Flag (${config.reasonCategory}) has been handled.`
      : 'This moderation escalation has been resolved.',
    Tone: config.status === 'Dismissed' ? 'neutral' : 'success',
    Icon: 'fa-solid fa-circle-check',
    ResolvedAt: notification.ActionCompletedAt ?? null,
  };
}

function readOptionalModeratorNote(payload?: CommunityJsonObject): string | null {
  if (!payload) return null;
  const raw = payload['moderatorNote'] ?? payload['note'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 500) : null;
}

/**
 * Pure L0 Unified Inbox card driver for `Community: Moderation Escalation`.
 * Implements the `@memberjunction/notifications-core` `BaseNotificationCardDriver` contract
 * with inline **Dismiss Flag**, **Hide Post**, and **Escalate** actions.
 */
export class CommunityModerationCardDriver implements BaseNotificationCardDriverLike {
  public readonly DriverKey: string = COMMUNITY_MODERATION_CARD_DRIVER_KEY;

  public CanRender(notification: NotificationFeedRecord): boolean {
    if (!notification) return false;
    if (notification.CardDriverClass === this.DriverKey) {
      return true;
    }
    if (notification.NotificationTypeName === COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation) {
      return true;
    }
    if (
      notification.NotificationTypeID &&
      notification.NotificationTypeID.trim().toLowerCase() ===
        COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation.toLowerCase()
    ) {
      return true;
    }

    const config = ParseCommunityModerationConfig(notification.ResourceConfiguration);
    return (
      config.cardKind === 'community-moderation' ||
      (Boolean(config.flagId || config.postId) && Boolean(config.reasonCategory))
    );
  }

  public BuildCardModel(
    notification: NotificationFeedRecord,
    context?: NotificationCardContext,
  ): NotificationCardModel {
    const config = ParseCommunityModerationConfig(notification.ResourceConfiguration);
    const resolved = isNotificationResolved(notification, config, context);
    const busy = Boolean(context?.Busy);
    const disableMutations = resolved || busy;

    const badges: NotificationCardBadge[] = [];
    if (config.reasonCategory) {
      badges.push({
        Label: config.reasonCategory,
        Tone: 'danger',
        Icon: 'fa-solid fa-flag',
      });
    }
    if (config.severity) {
      badges.push({
        Label: formatSeverityLabel(config.severity),
        Tone: severityBadgeTone(config.severity),
        Icon: 'fa-solid fa-shield-halved',
      });
    }
    if (config.openFlagCount != null && config.openFlagCount > 1) {
      badges.push({
        Label: `${config.openFlagCount} Open Flags`,
        Tone: 'warning',
        Icon: 'fa-solid fa-layer-group',
      });
    }
    if (config.escalated) {
      badges.push({
        Label: config.escalatedBy ? `Escalated by ${config.escalatedBy}` : 'Escalated',
        Tone: 'warning',
        Icon: 'fa-solid fa-arrow-up',
      });
    }

    const metadata: NotificationCardMetadataItem[] = [];
    if (config.forumName) {
      metadata.push({ Label: 'Forum', Value: config.forumName });
    }
    if (config.authorName) {
      metadata.push({ Label: 'Author', Value: config.authorName });
    }
    if (config.reporterName) {
      metadata.push({ Label: 'Reported By', Value: config.reporterName });
    }
    const recommendedLabel = formatRecommendedAction(config.recommendedAction);
    if (recommendedLabel) {
      metadata.push({ Label: 'Recommendation', Value: recommendedLabel });
    }

    const hasFlagTarget = Boolean(config.flagId || notification.ResourceRecordID);
    const hasPostTarget = Boolean(config.postId || notification.ResourceRecordID);

    const actions: NotificationCardAction[] = [
      {
        Key: 'dismiss-flag',
        Label: 'Dismiss Flag',
        Icon: 'fa-solid fa-check',
        Variant: 'secondary',
        Disabled: disableMutations || !hasFlagTarget,
      },
      {
        Key: 'hide-post',
        Label: 'Hide Post',
        Icon: 'fa-solid fa-eye-slash',
        Variant: 'danger',
        Disabled: disableMutations || !hasPostTarget,
        RequiresConfirmation: true,
      },
      {
        Key: 'escalate',
        Label: 'Escalate',
        Icon: 'fa-solid fa-arrow-up-right-from-square',
        Variant: 'primary',
        Disabled: disableMutations || !hasPostTarget,
      },
      {
        Key: 'open-target',
        Label: 'Open Post',
        Icon: 'fa-solid fa-up-right-from-square',
        Variant: 'ghost',
        Disabled: !hasPostTarget,
      },
    ];

    const title =
      notification.Title?.trim() ||
      (config.postTitle ? `Moderation Review: ${config.postTitle}` : 'Community Moderation Escalation');
    const summary =
      notification.Message?.trim() ||
      config.reasonDetails ||
      (config.reasonCategory
        ? `Post flagged for ${config.reasonCategory} requires moderator review.`
        : 'Flagged community content requires moderator review.');

    return {
      DriverKey: this.DriverKey,
      NotificationID: notification.ID,
      Title: title,
      Subtitle: config.postTitle ?? undefined,
      Summary: summary,
      Excerpt: config.postExcerpt ?? undefined,
      Icon: COMMUNITY_NOTIFICATION_TYPES.ModerationEscalation.icon,
      Color: COMMUNITY_NOTIFICATION_TYPES.ModerationEscalation.color,
      Priority: notification.Priority ?? 'High',
      NeedsAction: notification.NeedsAction ?? true,
      IsResolved: resolved,
      ResolvedBanner: buildResolvedBanner(notification, config, context),
      Badges: badges,
      Metadata: metadata,
      Actions: actions,
      NavigationIntent: buildNavigationIntent(notification, config),
    };
  }

  public ResolveAction(
    actionKey: string,
    notification: NotificationFeedRecord,
    payload?: CommunityJsonObject,
  ): NotificationActionResult {
    const normalized = actionKey.trim().toLowerCase();
    const config = ParseCommunityModerationConfig(notification.ResourceConfiguration);
    const resolved = isNotificationResolved(notification, config);
    const note = readOptionalModeratorNote(payload);

    if (normalized === 'open-target') {
      const intent = buildNavigationIntent(notification, config);
      return {
        Handled: intent !== null,
        ActionKey: 'open-target',
        NavigationIntent: intent,
        Message: intent ? undefined : 'No target Forum Post ID is attached to this notification.',
      };
    }

    if (normalized === 'mark-done') {
      return {
        Handled: true,
        ActionKey: 'mark-done',
        MarkDone: true,
        MarkRead: true,
      };
    }

    if (normalized === 'mark-read') {
      return {
        Handled: true,
        ActionKey: 'mark-read',
        MarkRead: true,
      };
    }

    if (normalized === 'dismiss-flag' || normalized === 'hide-post' || normalized === 'escalate') {
      if (resolved) {
        return {
          Handled: false,
          ActionKey: normalized,
          Message: 'This moderation notification has already been resolved.',
        };
      }

      const flagId = config.flagId ?? (normalized === 'dismiss-flag' ? notification.ResourceRecordID ?? null : null);
      const postId = config.postId ?? (normalized !== 'dismiss-flag' ? notification.ResourceRecordID ?? null : null);

      if (normalized === 'dismiss-flag' && !flagId) {
        return {
          Handled: false,
          ActionKey: normalized,
          Message: 'Cannot dismiss flag: missing FlagID in notification payload.',
        };
      }
      if ((normalized === 'hide-post' || normalized === 'escalate') && !postId) {
        return {
          Handled: false,
          ActionKey: normalized,
          Message: `Cannot execute ${normalized}: missing PostID in notification payload.`,
        };
      }

      const mutationPayload: CommunityJsonObject = {};
      if (flagId) mutationPayload['flagId'] = flagId;
      if (postId) mutationPayload['postId'] = postId;
      if (config.forumId) mutationPayload['forumId'] = config.forumId;
      if (config.reasonCategory) mutationPayload['reasonCategory'] = config.reasonCategory;
      if (note) mutationPayload['moderatorNote'] = note;

      return {
        Handled: true,
        ActionKey: normalized,
        RequiresServerMutation: true,
        ServerMutationKind: normalized,
        ServerMutationPayload: mutationPayload,
        MarkDone: true,
        MarkRead: true,
      };
    }

    return {
      Handled: false,
      ActionKey: actionKey,
      Message: `Unsupported moderation card action "${actionKey}".`,
    };
  }
}

let sharedDriverInstance: CommunityModerationCardDriver | null = null;

/**
 * Registers {@link CommunityModerationCardDriver} into an Edge 10+
 * `DefaultNotificationCardRegistry` (or any compatible registry implementing `.Register(driver)`).
 */
export function RegisterCommunityModerationCardDriver(
  registry: NotificationCardDriverRegistryLike,
): CommunityModerationCardDriver {
  if (!sharedDriverInstance) {
    sharedDriverInstance = new CommunityModerationCardDriver();
  }
  registry.Register(sharedDriverInstance);
  return sharedDriverInstance;
}
