import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Directive,
  EventEmitter,
  Input,
  Output,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MJGlobal } from '@memberjunction/global';
import * as MjNgNotifications from '@memberjunction/ng-notifications';
import { MJButtonDirective } from '@memberjunction/ng-ui-components';
import {
  COMMUNITY_MODERATION_CARD_DRIVER_KEY,
  CommunityModerationCardDriver,
  ParseCommunityModerationConfig,
  type CommunityModerationInlineActionKey,
  type NotificationCardModel,
  type NotificationFeedRecord,
  type NotificationNavigationIntent,
  type NotificationResolvedBanner,
} from '@mj-biz-apps/community-core';
import {
  DefaultCommunityModerationCardExecutor,
  type CommunityModerationCardExecutor,
} from './community-moderation-card.service.ts';

export interface NotificationMarkReadEvent {
  NotificationID: string;
  Unread: boolean;
}

export interface NotificationMarkDoneEvent {
  NotificationID: string;
}

export interface NotificationActionCompletedEvent {
  NotificationID: string;
  ActionKey?: string;
}

/**
 * Local base token implementing the Edge 10 `@memberjunction/ng-notifications`
 * `BaseNotificationCardComponent` contract so `CommunityModerationCardComponent` compiles
 * cleanly against `6.3.0-edge.4..8` and is 100% structurally compatible on Edge 10+.
 */
@Directive()
export abstract class CommunityBaseNotificationCardComponent {
  @Input() public Notification!: NotificationFeedRecord;
  @Input() public ResolvedBanner: NotificationResolvedBanner | null = null;
  @Input() public Busy = false;

  @Output() public readonly Navigate = new EventEmitter<NotificationNavigationIntent>();
  @Output() public readonly MarkReadChange = new EventEmitter<NotificationMarkReadEvent>();
  @Output() public readonly MarkDone = new EventEmitter<NotificationMarkDoneEvent>();
  @Output() public readonly ActionCompleted = new EventEmitter<NotificationActionCompletedEvent>();
}

interface Edge10NgNotificationsModuleLike {
  BaseNotificationCardComponent?: new () => object;
}

/**
 * Custom Unified Inbox notification card for `Community: Moderation Escalation`.
 *
 * Provides inline **Dismiss Flag**, **Hide Post**, and **Escalate** actions with an optional
 * moderator note, backed by authoritative server-side entity/action mutations that verify
 * moderator authorization and stamp `ActionCompletedAt` on open moderation notifications.
 */
@Component({
  standalone: true,
  selector: 'mjc-community-moderation-card',
  imports: [CommonModule, FormsModule, MJButtonDirective],
  templateUrl: './community-moderation-card.component.html',
  styleUrl: './community-moderation-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityModerationCardComponent extends CommunityBaseNotificationCardComponent {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly driver = new CommunityModerationCardDriver();

  /** Optional executor override for isolated unit testing; defaults to live MJ entity/action calls. */
  @Input() public Executor: CommunityModerationCardExecutor = DefaultCommunityModerationCardExecutor;

  public moderatorNote = '';
  public isSubmitting = false;
  public pendingHideConfirmation = false;
  public activeActionKey: CommunityModerationInlineActionKey | null = null;
  public actionError: string | null = null;
  public localResolvedBanner: NotificationResolvedBanner | null = null;

  private cachedNotificationRef: NotificationFeedRecord | null = null;
  private cachedBannerRef: NotificationResolvedBanner | null = null;
  private cachedBusy = false;
  private cachedModel: NotificationCardModel | null = null;

  public get cardModel(): NotificationCardModel | null {
    if (!this.Notification) {
      return null;
    }
    const banner = this.effectiveResolvedBanner;
    const busy = this.isBusy;
    if (
      this.cachedModel &&
      this.cachedNotificationRef === this.Notification &&
      this.cachedBannerRef === banner &&
      this.cachedBusy === busy
    ) {
      return this.cachedModel;
    }
    this.cachedNotificationRef = this.Notification;
    this.cachedBannerRef = banner;
    this.cachedBusy = busy;
    this.cachedModel = this.driver.BuildCardModel(this.Notification, {
      ResolvedBanner: banner,
      Busy: busy,
    });
    return this.cachedModel;
  }

  public get effectiveResolvedBanner(): NotificationResolvedBanner | null {
    return this.localResolvedBanner ?? this.ResolvedBanner ?? null;
  }

  public get isBusy(): boolean {
    return this.Busy || this.isSubmitting;
  }

  public get isResolved(): boolean {
    const model = this.cardModel;
    return Boolean(this.localResolvedBanner || this.ResolvedBanner || model?.IsResolved);
  }

  public get canMutate(): boolean {
    return !this.isBusy && !this.isResolved;
  }

  public isActionDisabled(actionKey: CommunityModerationInlineActionKey): boolean {
    if (!this.canMutate) {
      return true;
    }
    const action = this.cardModel?.Actions.find((a) => a.Key === actionKey);
    return action ? Boolean(action.Disabled) : true;
  }

  public onOpenTarget(): void {
    if (!this.Notification) return;
    const resolution = this.driver.ResolveAction('open-target', this.Notification);
    if (resolution.Handled && resolution.NavigationIntent) {
      this.Navigate.emit(resolution.NavigationIntent);
    }
  }

  public onRequestHidePost(): void {
    if (this.isActionDisabled('hide-post')) {
      return;
    }
    this.pendingHideConfirmation = true;
    this.actionError = null;
    this.cdr.markForCheck();
  }

  public onCancelHidePost(): void {
    this.pendingHideConfirmation = false;
    this.cdr.markForCheck();
  }

  public async onInlineAction(actionKey: CommunityModerationInlineActionKey): Promise<void> {
    if (!this.Notification || this.isActionDisabled(actionKey)) {
      return;
    }

    this.pendingHideConfirmation = false;

    const resolution = this.driver.ResolveAction(actionKey, this.Notification, {
      moderatorNote: this.moderatorNote.trim(),
    });
    if (!resolution.Handled || !resolution.RequiresServerMutation) {
      this.actionError = resolution.Message ?? 'This moderation action cannot be performed.';
      this.cdr.markForCheck();
      return;
    }

    const config = ParseCommunityModerationConfig(this.Notification.ResourceConfiguration);
    const flagId =
      typeof resolution.ServerMutationPayload?.['flagId'] === 'string'
        ? resolution.ServerMutationPayload['flagId']
        : config.flagId ?? null;
    const postId =
      typeof resolution.ServerMutationPayload?.['postId'] === 'string'
        ? resolution.ServerMutationPayload['postId']
        : config.postId ?? null;

    this.isSubmitting = true;
    this.activeActionKey = actionKey;
    this.actionError = null;
    this.cdr.markForCheck();

    try {
      const result = await this.Executor.execute({
        action: actionKey,
        flagId,
        postId,
        reasonCategory: config.reasonCategory ?? null,
        moderatorNote: this.moderatorNote.trim() || null,
      });

      if (!result.success) {
        this.actionError = result.errorMessage ?? 'Moderation action failed.';
        return;
      }

      this.localResolvedBanner = {
        Label: result.bannerLabel,
        Detail: result.bannerDetail,
        Tone: actionKey === 'dismiss-flag' ? 'neutral' : 'success',
        Icon: 'fa-solid fa-circle-check',
        ResolvedAt: new Date().toISOString(),
      };
      this.moderatorNote = '';
      this.ActionCompleted.emit({
        NotificationID: this.Notification.ID,
        ActionKey: actionKey,
      });
      this.MarkDone.emit({ NotificationID: this.Notification.ID });
      this.MarkReadChange.emit({
        NotificationID: this.Notification.ID,
        Unread: false,
      });
    } catch (err) {
      this.actionError = err instanceof Error ? err.message : 'Unexpected moderation error.';
    } finally {
      this.isSubmitting = false;
      this.activeActionKey = null;
      this.cdr.markForCheck();
    }
  }
}

/**
 * Registers {@link CommunityModerationCardComponent} with `MJGlobal.Instance.ClassFactory`
 * under key `'CommunityModerationCard'` against both the local base token and (on Edge 10+)
 * `@memberjunction/ng-notifications`'s runtime `BaseNotificationCardComponent`.
 */
export function RegisterCommunityModerationNotificationCard(): void {
  MJGlobal.Instance.ClassFactory.Register(
    CommunityBaseNotificationCardComponent,
    CommunityModerationCardComponent,
    COMMUNITY_MODERATION_CARD_DRIVER_KEY,
    0,
    true,
  );

  const ngNotificationsRuntime = MjNgNotifications as Edge10NgNotificationsModuleLike;
  if (typeof ngNotificationsRuntime.BaseNotificationCardComponent === 'function') {
    MJGlobal.Instance.ClassFactory.Register(
      ngNotificationsRuntime.BaseNotificationCardComponent,
      CommunityModerationCardComponent,
      COMMUNITY_MODERATION_CARD_DRIVER_KEY,
      0,
      true,
    );
  }
}
