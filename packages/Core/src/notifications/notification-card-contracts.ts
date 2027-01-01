import type { CommunityJsonObject } from '../json-types.ts';
import type { CommunityNotificationPriority } from './notification-types.ts';

/**
 * Edge-10-compatible L0 notification card contracts mirroring `@memberjunction/notifications-core`
 * field-for-field so drivers compile cleanly against `6.3.0-edge.4..8` and register seamlessly
 * into `DefaultNotificationCardRegistry` on Edge 10+.
 */

export type NotificationBadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';
export type NotificationActionVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export interface NotificationFeedRecord {
  ID: string;
  UserID: string;
  NotificationTypeID?: string | null;
  NotificationTypeName?: string | null;
  Title?: string | null;
  Message?: string | null;
  ResourceTypeID?: string | null;
  ResourceRecordID?: string | null;
  ResourceConfiguration?: string | null;
  ResourceEntityName?: string | null;
  SourceApplicationID?: string | null;
  CardDriverClass?: string | null;
  Unread?: boolean;
  Priority?: CommunityNotificationPriority | null;
  NeedsAction?: boolean;
  ActionCompletedAt?: Date | string | null;
  __mj_CreatedAt?: Date | string | null;
  __mj_UpdatedAt?: Date | string | null;
}

export interface NotificationNavigationIntent {
  Kind: 'record' | 'resource' | 'url' | 'custom';
  EntityName?: string;
  RecordID?: string;
  ResourceTypeID?: string;
  ApplicationID?: string;
  Url?: string;
  Configuration?: CommunityJsonObject;
}

export interface NotificationCardBadge {
  Label: string;
  Tone?: NotificationBadgeTone;
  Icon?: string;
}

export interface NotificationCardAction {
  Key: string;
  Label: string;
  Icon?: string;
  Variant?: NotificationActionVariant;
  Disabled?: boolean;
  RequiresConfirmation?: boolean;
}

export interface NotificationResolvedBanner {
  Label: string;
  Detail?: string;
  Tone?: NotificationBadgeTone;
  Icon?: string;
  ResolvedAt?: Date | string | null;
}

export interface NotificationCardContext {
  CurrentUserID?: string;
  Locale?: string;
  TimeZone?: string;
  ResolvedBanner?: NotificationResolvedBanner | null;
  Busy?: boolean;
}

export interface NotificationCardMetadataItem {
  Label: string;
  Value: string;
}

export interface NotificationCardModel {
  DriverKey: string;
  NotificationID: string;
  Title: string;
  Subtitle?: string;
  Summary: string;
  Excerpt?: string;
  Icon: string;
  Color: string;
  Priority: CommunityNotificationPriority;
  NeedsAction: boolean;
  IsResolved: boolean;
  ResolvedBanner?: NotificationResolvedBanner | null;
  Badges: NotificationCardBadge[];
  Metadata: NotificationCardMetadataItem[];
  Actions: NotificationCardAction[];
  NavigationIntent?: NotificationNavigationIntent | null;
}

export interface NotificationActionResult {
  Handled: boolean;
  ActionKey: string;
  NavigationIntent?: NotificationNavigationIntent | null;
  MarkRead?: boolean;
  MarkDone?: boolean;
  RequiresServerMutation?: boolean;
  ServerMutationKind?: 'dismiss-flag' | 'hide-post' | 'escalate';
  ServerMutationPayload?: CommunityJsonObject;
  Message?: string;
}

export interface BaseNotificationCardDriverLike {
  readonly DriverKey: string;
  CanRender(notification: NotificationFeedRecord): boolean;
  BuildCardModel(
    notification: NotificationFeedRecord,
    context?: NotificationCardContext,
  ): NotificationCardModel;
  ResolveAction(
    actionKey: string,
    notification: NotificationFeedRecord,
    payload?: CommunityJsonObject,
  ): NotificationActionResult;
}

export interface NotificationCardDriverRegistryLike {
  Register(driver: BaseNotificationCardDriverLike): void;
}
