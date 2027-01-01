import {
  ChangeDetectorRef,
  Directive,
  EventEmitter,
  Input,
  Output,
  inject,
  type DoCheck,
} from '@angular/core';
import { CompositeKey, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { IsValidUUID } from '@memberjunction/global';
import {
  BaseDashboardPart,
  type CompiledWidgetComponentInstance,
  type DashboardPanel,
} from '@memberjunction/ng-dashboard-viewer';

type WidgetHostProps = NonNullable<CompiledWidgetComponentInstance['WidgetHostProps']>;
export type CommunityWidgetJsonValue =
  | string
  | number
  | boolean
  | null
  | CommunityWidgetJsonValue[]
  | CommunityWidgetJsonObject;
export interface CommunityWidgetJsonObject {
  [key: string]: CommunityWidgetJsonValue;
}

function isJsonRecord(value: CommunityWidgetJsonValue | object | null | undefined): value is CommunityWidgetJsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
import { NavigationService, SharedService } from '@memberjunction/ng-shared';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import type { CommunityWidgetLoadOptions } from './community-dashboard-widget-data.ts';

function tryInjectNavigationService(): NavigationService | null {
  try {
    return inject(NavigationService, { optional: true });
  } catch {
    return null;
  }
}

/** Shared CSS for compiled Community Home and dashboard widgets (100% `--mj-*` tokens). */
export const COMMUNITY_WIDGET_STYLES = `
  :host {
    display: block;
    box-sizing: border-box;
    height: 100%;
    overflow: auto;
    padding: var(--mj-space-3, 12px);
    color: var(--mj-text-primary);
    background: var(--mj-bg-surface);
  }
  .mjc-dw__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--mj-space-2, 8px);
    margin-bottom: var(--mj-space-3, 10px);
  }
  .mjc-dw__title-wrap {
    display: flex;
    align-items: center;
    gap: var(--mj-space-2, 8px);
    min-width: 0;
  }
  .mjc-dw__title-icon {
    color: var(--mj-brand-primary);
    flex-shrink: 0;
  }
  .mjc-dw__title {
    margin: 0;
    font-size: var(--mj-text-md, 0.95rem);
    font-weight: var(--mj-font-semibold, 600);
    color: var(--mj-text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mjc-dw__actions {
    display: flex;
    align-items: center;
    gap: var(--mj-space-1, 4px);
    flex-shrink: 0;
  }
  .mjc-dw__icon-btn {
    border: 1px solid var(--mj-border-default);
    background: var(--mj-bg-surface);
    color: var(--mj-text-secondary);
    border-radius: var(--mj-radius-sm, 6px);
    padding: 4px 8px;
    min-width: 0;
    min-height: 0;
    font-size: var(--mj-text-xs, 0.75rem);
    cursor: pointer;
  }
  .mjc-dw__icon-btn:hover:not(:disabled) {
    color: var(--mj-text-primary);
    border-color: var(--mj-brand-primary);
  }
  .mjc-dw__icon-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .mjc-dw__status {
    margin: 0;
    font-size: var(--mj-text-sm, 0.85rem);
    color: var(--mj-text-muted);
  }
  .mjc-dw__error {
    color: var(--mj-status-error-text);
    background: var(--mj-status-error-bg);
    border: 1px solid var(--mj-status-error);
    border-radius: var(--mj-radius-sm, 6px);
    padding: var(--mj-space-2, 8px);
    font-size: var(--mj-text-sm, 0.85rem);
    margin-bottom: var(--mj-space-2, 8px);
  }
  .mjc-dw__list {
    display: flex;
    flex-direction: column;
    gap: var(--mj-space-2, 8px);
  }
  .mjc-dw__row {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: 2px;
    width: 100%;
    min-height: 0;
    white-space: normal;
    text-align: left;
    border: 1px solid var(--mj-border-default);
    background: var(--mj-bg-surface);
    color: var(--mj-text-primary);
    border-radius: var(--mj-radius-md, 8px);
    padding: var(--mj-space-2, 8px) var(--mj-space-3, 10px);
    cursor: pointer;
    font: inherit;
  }
  .mjc-dw__row:hover {
    border-color: var(--mj-brand-primary);
    background: var(--mj-bg-surface-hover);
  }
  .mjc-dw__row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--mj-space-2, 8px);
  }
  .mjc-dw__row-title {
    font-size: var(--mj-text-sm, 0.85rem);
    font-weight: var(--mj-font-semibold, 600);
    color: var(--mj-text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mjc-dw__row-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--mj-space-2, 8px);
    font-size: var(--mj-text-xs, 0.75rem);
    color: var(--mj-text-muted);
  }
  .mjc-dw__row-excerpt {
    font-size: var(--mj-text-xs, 0.78rem);
    color: var(--mj-text-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .mjc-dw__badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border-radius: 999px;
    font-size: var(--mj-text-xs, 0.72rem);
    font-weight: var(--mj-font-semibold, 600);
    background: var(--mj-bg-surface-sunken);
    color: var(--mj-text-secondary);
    white-space: nowrap;
  }
  .mjc-dw__badge--success {
    background: var(--mj-status-success-bg);
    color: var(--mj-status-success-text);
  }
  .mjc-dw__badge--warning {
    background: var(--mj-status-warning-bg);
    color: var(--mj-status-warning-text);
  }
  .mjc-dw__badge--danger {
    background: var(--mj-status-error-bg);
    color: var(--mj-status-error-text);
  }
  .mjc-dw__badge--brand {
    background: var(--mj-status-info-bg);
    color: var(--mj-status-info-text);
  }
  .mjc-dw__pills {
    display: flex;
    flex-wrap: wrap;
    gap: var(--mj-space-1, 4px);
    margin-bottom: var(--mj-space-2, 8px);
  }
  .mjc-dw__pill {
    border: 1px solid var(--mj-border-default);
    background: var(--mj-bg-surface);
    color: var(--mj-text-secondary);
    border-radius: 999px;
    padding: 2px 10px;
    min-height: 0;
    font-size: var(--mj-text-xs, 0.75rem);
    cursor: pointer;
  }
  .mjc-dw__pill.mjc-dw__pill--active,
  .mjc-dw__pill.mjc-dw__pill--active:hover:not(:disabled) {
    border-color: var(--mj-brand-primary);
    background: var(--mj-status-info-bg);
    color: var(--mj-status-info-text);
    font-weight: var(--mj-font-semibold, 600);
  }
  .mjc-dw__kpis {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
    gap: var(--mj-space-2, 8px);
    margin-bottom: var(--mj-space-3, 10px);
  }
  .mjc-dw__kpi {
    border: 1px solid var(--mj-border-default);
    border-radius: var(--mj-radius-md, 8px);
    padding: var(--mj-space-2, 8px);
    background: var(--mj-bg-surface-card);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .mjc-dw__kpi-value {
    font-size: var(--mj-text-xl, 1.25rem);
    font-weight: var(--mj-font-bold, 700);
    color: var(--mj-text-primary);
  }
  .mjc-dw__kpi-label {
    font-size: var(--mj-text-xs, 0.72rem);
    color: var(--mj-text-muted);
  }
  .mjc-dw__select {
    width: 100%;
    max-width: 100%;
    padding: 5px 8px;
    border: 1px solid var(--mj-border-default);
    border-radius: var(--mj-radius-sm, 6px);
    background: var(--mj-bg-surface);
    color: var(--mj-text-primary);
    font-size: var(--mj-text-xs, 0.8rem);
    margin-bottom: var(--mj-space-2, 8px);
  }
  .mjc-dw__footer {
    margin-top: var(--mj-space-2, 8px);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--mj-space-2, 8px);
    flex-wrap: wrap;
  }
`;

/**
 * Shared `BaseDashboardPart` host adapter for compiled BizApps Community dashboard widgets.
 * Enforces multi-provider/impersonation safety, stale-response guarding, UUID setting validation,
 * and standard Explorer record/app navigation fallbacks.
 */
@Directive()
export abstract class CommunityDashboardWidgetPartBase<TData>
  extends BaseDashboardPart
  implements CompiledWidgetComponentInstance, DoCheck
{
  private _widgetHostProps: WidgetHostProps | null = null;
  private _userStateScope: string | null = null;
  private _initialized = false;
  private _generation = 0;
  private _lastProvider: IMetadataProvider | null = null;
  private _lastUserId: string | null = null;
  private _lastSettingsKey = '';

  protected readonly navigationService = tryInjectNavigationService();

  public Data: TData | null = null;
  public abstract readonly DefaultTitle: string;
  public abstract readonly DefaultIcon: string;
  public abstract readonly EmptyText: string;

  @Input()
  public set WidgetHostProps(value: WidgetHostProps | null) {
    if (this._widgetHostProps === value) {
      return;
    }
    this._widgetHostProps = value;
    this.cdr?.markForCheck();
    if (this._initialized && this.contextChanged()) {
      void this.loadContent();
    }
  }
  public get WidgetHostProps(): WidgetHostProps | null {
    return this._widgetHostProps;
  }

  @Input()
  public set UserStateScope(value: string | null) {
    this._userStateScope = value;
  }
  public get UserStateScope(): string | null {
    return this._userStateScope;
  }

  @Output() public readonly UserSettingsChanged = new EventEmitter<CommunityWidgetJsonObject>();

  constructor() {
    super(inject(ChangeDetectorRef));
  }

  public get WidgetTitle(): string {
    const configured = this.Panel?.title?.trim();
    return configured || this.DefaultTitle;
  }

  protected abstract read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<TData | null>;

  protected override initialize(): void {
    this._initialized = true;
    void this.loadContent();
  }

  protected override onPanelChanged(
    newPanel: DashboardPanel | null,
    _oldPanel: DashboardPanel | null,
  ): void {
    if (this._initialized && newPanel && this.contextChanged()) {
      void this.loadContent();
    }
  }

  protected override cleanup(): void {
    this._initialized = false;
    this._generation += 1;
  }

  public ngDoCheck(): void {
    if (this._initialized && this.contextChanged()) {
      void this.loadContent();
    }
  }

  protected readConfiguredValue(key: string): CommunityWidgetJsonValue | undefined {
    const userSettings = this._widgetHostProps?.userSettings;
    if (userSettings && Object.prototype.hasOwnProperty.call(userSettings, key)) {
      return userSettings[key] as CommunityWidgetJsonValue;
    }
    const rawProps = this.Panel?.config?.['props'];
    if (rawProps !== undefined && isJsonRecord(rawProps as object | null) && Object.prototype.hasOwnProperty.call(rawProps, key)) {
      return (rawProps as CommunityWidgetJsonObject)[key];
    }
    return undefined;
  }

  protected readTrimmedStringSetting(key: string): string | null {
    const value = this.readConfiguredValue(key);
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    return null;
  }

  protected readPositiveIntSetting(key: string): number | null {
    const value = this.readConfiguredValue(key);
    if (typeof value === 'number' && Number.isFinite(value) && Math.trunc(value) >= 1) {
      return Math.trunc(value);
    }
    return null;
  }

  protected readUuidSetting(key: string, label: string): string | null {
    const raw = this.readConfiguredValue(key);
    if (raw != null && typeof raw !== 'string') {
      throw new Error(`${label} must be a valid UUID.`);
    }
    const trimmed = this.readTrimmedStringSetting(key);
    if (trimmed && !IsValidUUID(trimmed)) {
      throw new Error(`${label} must be a valid UUID.`);
    }
    return trimmed;
  }

  protected buildLoadOptions(): CommunityWidgetLoadOptions {
    return {
      spaceId: this.readUuidSetting('spaceId', 'Community Space ID'),
      forumId: this.readUuidSetting('forumId', 'Forum ID'),
      campaignId: this.readUuidSetting('campaignId', 'Idea Campaign Forum ID'),
      maxItems: this.readPositiveIntSetting('maxItems'),
    };
  }

  private settingsSignature(): string {
    return JSON.stringify([
      this.readConfiguredValue('spaceId'),
      this.readConfiguredValue('forumId'),
      this.readConfiguredValue('campaignId'),
      this.readConfiguredValue('maxItems'),
    ]);
  }

  private contextChanged(): boolean {
    const provider = this.ProviderToUse ?? null;
    const userId = provider?.CurrentUser?.ID ?? null;
    return (
      this._lastProvider !== provider ||
      this._lastUserId !== userId ||
      this._lastSettingsKey !== this.settingsSignature()
    );
  }

  public override async loadContent(): Promise<void> {
    const generation = ++this._generation;
    const provider = this.ProviderToUse ?? null;
    const user = provider?.CurrentUser ?? null;
    this._lastProvider = provider;
    this._lastUserId = user?.ID ?? null;
    this._lastSettingsKey = this.settingsSignature();

    this.IsLoading = true;
    this.ErrorMessage = null;
    this.Data = null;
    this.cdr?.markForCheck();

    try {
      if (!provider || !user?.ID) {
        throw new Error('Sign in to load this widget.');
      }
      const options = this.buildLoadOptions();
      const result = await this.read(provider, user, options);
      if (generation === this._generation && !this.contextChanged()) {
        this.Data = result;
      }
    } catch (err) {
      if (generation === this._generation) {
        this.ErrorMessage =
          err instanceof Error && err.message ? err.message : 'Could not load this widget.';
      }
    } finally {
      if (generation === this._generation) {
        this.IsLoading = false;
        this.cdr?.markForCheck();
      }
    }
  }

  public Reload(): void {
    void this.loadContent();
  }

  public OpenPostRecord(postId: string, eventName: 'postSelected' | 'ideaSelected' = 'postSelected'): void {
    if (!postId) {
      return;
    }
    if (eventName === 'ideaSelected') {
      this.EmitPartEvent('ideaSelected', { ideaId: postId });
    } else {
      this.EmitPartEvent('postSelected', { postId });
    }
    if (this.Panel && this.NavigationRequested.observers.length > 0) {
      this.RequestOpenEntityRecord(COMMUNITY_ENTITY_NAMES.ForumPosts, postId, 'view', false);
      return;
    }
    if (this._widgetHostProps?.onOpenRecord) {
      void this._widgetHostProps.onOpenRecord({
        entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
        primaryKey: [{ fieldName: 'ID', value: postId }],
        openMode: 'default',
      });
      return;
    }
    if (this.navigationService) {
      this.navigationService.OpenEntityRecord(
        COMMUNITY_ENTITY_NAMES.ForumPosts,
        CompositeKey.FromID(postId),
      );
      return;
    }
    try {
      SharedService.Instance.OpenEntityRecord(
        COMMUNITY_ENTITY_NAMES.ForumPosts,
        CompositeKey.FromID(postId),
      );
    } catch {
      // Safe no-op in headless/non-Explorer test hosts
    }
  }

  public OpenCommunityHub(queryParams?: Record<string, string>): void {
    if (this.Panel && this.NavigationRequested.observers.length > 0) {
      this.RequestOpenNavItem('Community Hub', 'Community', queryParams, false);
      return;
    }
    if (this.navigationService) {
      void this.navigationService.SwitchToApp('Community', 'Community Hub', queryParams);
    }
  }
}
