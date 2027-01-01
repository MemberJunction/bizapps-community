import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Directive,
  Input,
  OnChanges,
  OnInit,
  type SimpleChanges,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { IsValidUUID, RegisterClass, RegisterClassEx } from '@memberjunction/global';
import {
  BaseSpaceOverviewCard,
  BaseSpaceTab,
  BaseSpaceTypeUIDriver,
  overlayDescriptors,
  type SpaceHeaderChipDescriptor,
  type SpaceOverviewCardDescriptor,
  type SpaceTabDescriptor,
  type SpaceUIContext,
} from '@mj-biz-apps/collaboration-ng-widgets';
import { AssertValidUUID } from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumAnswerPostEntity,
} from '@mj-biz-apps/community-entities';
import { CommunityHubResource } from './community-hub-resource.component.ts';
import { LoadAllPaginatedRows } from './community-hub-ideation.ts';
import type { CommunityHubTabKey } from './community-hub-preferences.ts';

export type CommunitySpaceTabContextState = 'ready' | 'empty' | 'invalid-space' | 'unauthorized';
export type CommunityOverviewCardState = 'idle' | 'loading' | 'ready' | 'empty' | 'unauthorized' | 'error';

export interface CommunityExtensionRulesView {
  AskFirstEnabled?: boolean;
  DefaultDigestCadence?: string;
  QaCanonEnabled?: boolean;
  IdeationEnabled?: boolean;
  PlaybooksEnabled?: boolean;
  AnonymousReadMode?: string;
}

export interface NormalizedCommunitySpaceContext {
  spaceId: string | null;
  forumId: string | null;
  spaceTypeCode: string;
  isValidSpaceId: boolean;
  isValidForumId: boolean;
  state: CommunitySpaceTabContextState;
  message: string | null;
}

export interface EntityPermissionLookupProvider {
  EntityByName(name: string): {
    GetUserPermisions(user: UserInfo): { CanRead?: boolean } | null | undefined;
  } | null | undefined;
}

/**
 * Safely reads the `Extensions.community` configuration object from a Collaboration `SpaceUIContext`.
 * Tolerates null/partial contexts without throwing so partial Collaboration metadata never crashes the shell.
 */
export function ReadCommunityRulesExtension(
  ctx?: Partial<SpaceUIContext> | null,
): CommunityExtensionRulesView {
  const extensions = ctx?.rules?.Extensions;
  if (!extensions || typeof extensions !== 'object' || Array.isArray(extensions)) {
    return {};
  }
  const entry = extensions['community'];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return {};
  }
  const raw = entry as {
    AskFirstEnabled?: boolean;
    DefaultDigestCadence?: string;
    QaCanonEnabled?: boolean;
    IdeationEnabled?: boolean;
    PlaybooksEnabled?: boolean;
    AnonymousReadMode?: string;
  };
  const result: CommunityExtensionRulesView = {};
  if (typeof raw.AskFirstEnabled === 'boolean') {
    result.AskFirstEnabled = raw.AskFirstEnabled;
  }
  if (typeof raw.DefaultDigestCadence === 'string' && raw.DefaultDigestCadence.trim().length > 0) {
    result.DefaultDigestCadence = raw.DefaultDigestCadence.trim();
  }
  if (typeof raw.QaCanonEnabled === 'boolean') {
    result.QaCanonEnabled = raw.QaCanonEnabled;
  }
  if (typeof raw.IdeationEnabled === 'boolean') {
    result.IdeationEnabled = raw.IdeationEnabled;
  }
  if (typeof raw.PlaybooksEnabled === 'boolean') {
    result.PlaybooksEnabled = raw.PlaybooksEnabled;
  }
  if (typeof raw.AnonymousReadMode === 'string' && raw.AnonymousReadMode.trim().length > 0) {
    result.AnonymousReadMode = raw.AnonymousReadMode.trim();
  }
  return result;
}

/**
 * Normalizes and validates Collaboration Space/Forum context before propagating into embedded Community views.
 * Returns an explicit UI state instead of throwing on empty or malformed UUIDs.
 */
export function NormalizeCommunitySpaceContext(input: {
  spaceId?: string | null;
  forumId?: string | null;
  spaceTypeCode?: string | null;
  hasViewer?: boolean;
}): NormalizedCommunitySpaceContext {
  const spaceTypeCode = (input.spaceTypeCode ?? '').trim().toLowerCase() || 'community';
  const rawSpaceId = (input.spaceId ?? '').trim();
  const rawForumId = (input.forumId ?? '').trim();
  const isValidForumId = rawForumId.length === 0 ? true : IsValidUUID(rawForumId);
  const forumId = rawForumId.length > 0 && IsValidUUID(rawForumId) ? rawForumId : null;

  if (input.hasViewer === false) {
    return {
      spaceId: rawSpaceId && IsValidUUID(rawSpaceId) ? rawSpaceId : null,
      forumId,
      spaceTypeCode,
      isValidSpaceId: rawSpaceId.length > 0 && IsValidUUID(rawSpaceId),
      isValidForumId,
      state: 'unauthorized',
      message: 'Sign in with an authorized account to view this community workspace.',
    };
  }

  if (rawSpaceId.length === 0) {
    return {
      spaceId: null,
      forumId,
      spaceTypeCode,
      isValidSpaceId: false,
      isValidForumId,
      state: 'empty',
      message: 'Select a community space to load its forums and discussions.',
    };
  }

  if (!IsValidUUID(rawSpaceId)) {
    return {
      spaceId: null,
      forumId,
      spaceTypeCode,
      isValidSpaceId: false,
      isValidForumId,
      state: 'invalid-space',
      message: 'The active space identifier is invalid and cannot load community content.',
    };
  }

  return {
    spaceId: rawSpaceId,
    forumId,
    spaceTypeCode,
    isValidSpaceId: true,
    isValidForumId,
    state: 'ready',
    message: null,
  };
}

/**
 * Evaluates whether the active viewer may read a Community entity inside Collaboration.
 * - Fails closed when `ctx.viewer === null` (explicitly unauthenticated).
 * - Gracefully allows fallback when metadata provider or entity catalog is absent/partial.
 * - Enforces `EntityInfo.GetUserPermisions(viewer)?.CanRead` when entity metadata is loaded.
 */
export function CanViewerReadCommunityEntity(
  ctx: Partial<SpaceUIContext> | null | undefined,
  entityName: string,
  providerOverride?: EntityPermissionLookupProvider | null,
): boolean {
  if (ctx && ctx.viewer === null) {
    return false;
  }
  const viewer = ctx?.viewer ?? undefined;
  const provider = providerOverride ?? (Metadata.Provider as EntityPermissionLookupProvider | null | undefined);
  if (!viewer || !provider || typeof provider.EntityByName !== 'function') {
    return true;
  }
  const entityInfo = provider.EntityByName(entityName);
  if (!entityInfo || typeof entityInfo.GetUserPermisions !== 'function') {
    return true;
  }
  const permissions = entityInfo.GetUserPermisions(viewer);
  if (!permissions) {
    return false;
  }
  return permissions.CanRead !== false;
}

const COMMUNITY_SPACE_TAB_KEYS: ReadonlySet<string> = new Set([
  'forums',
  'qa-canon',
  'ideation',
  'playbooks',
]);
const COMMUNITY_OVERVIEW_CARD_KEY = 'community-highlights';

function normalizeSpacePartKey(key: string): string {
  return key.trim().toLowerCase();
}

/**
 * Resolves Collaboration Space tabs for a `community` Space with permission gating and feature-flag checks.
 * Actively strips contributed Community tabs from `defaultTabs` (as returned by `assembleSpaceContributions`)
 * before overlaying only the permitted and enabled Community tabs. Always preserves Collaboration's native tabs.
 */
export function ResolveCommunitySpaceTabs(
  ctx: Partial<SpaceUIContext> | null | undefined,
  defaultTabs: readonly SpaceTabDescriptor[],
  providerOverride?: EntityPermissionLookupProvider | null,
): SpaceTabDescriptor[] {
  const safeDefaults = Array.isArray(defaultTabs) ? defaultTabs : [];
  const baseDefaults = safeDefaults.filter(
    (tab) => !COMMUNITY_SPACE_TAB_KEYS.has(normalizeSpacePartKey(tab.key)),
  );
  if (!CanViewerReadCommunityEntity(ctx, COMMUNITY_ENTITY_NAMES.Forums, providerOverride)) {
    return baseDefaults;
  }

  const rules = ReadCommunityRulesExtension(ctx);
  const communityTabs: SpaceTabDescriptor[] = [
    {
      key: 'forums',
      label: 'Forums & Stream',
      icon: 'fa-solid fa-comments',
      sortKey: 15,
      component: CommunityForumsSpaceTabComponent,
    },
  ];

  if (
    rules.QaCanonEnabled !== false &&
    CanViewerReadCommunityEntity(ctx, COMMUNITY_ENTITY_NAMES.ForumAnswerPosts, providerOverride)
  ) {
    communityTabs.push({
      key: 'qa-canon',
      label: 'Q&A Canon',
      icon: 'fa-solid fa-check-double',
      sortKey: 16,
      component: CommunityQaCanonSpaceTabComponent,
    });
  }

  if (
    rules.IdeationEnabled !== false &&
    CanViewerReadCommunityEntity(ctx, COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns, providerOverride)
  ) {
    communityTabs.push({
      key: 'ideation',
      label: 'Ideation & Wallets',
      icon: 'fa-solid fa-lightbulb',
      sortKey: 17,
      component: CommunityIdeationSpaceTabComponent,
    });
  }

  if (
    rules.PlaybooksEnabled !== false &&
    CanViewerReadCommunityEntity(ctx, COMMUNITY_ENTITY_NAMES.ForumArtifactPosts, providerOverride)
  ) {
    communityTabs.push({
      key: 'playbooks',
      label: 'Playbooks & Mini-Apps',
      icon: 'fa-solid fa-file-signature',
      sortKey: 18,
      component: CommunityPlaybooksSpaceTabComponent,
    });
  }

  return overlayDescriptors(baseDefaults, communityTabs);
}

/**
 * Resolves Overview cards for a `community` Space, actively stripping any pre-assembled
 * `community-highlights` card when the viewer lacks read access to Community Forums.
 */
export function ResolveCommunitySpaceOverviewCards(
  ctx: Partial<SpaceUIContext> | null | undefined,
  defaultCards: readonly SpaceOverviewCardDescriptor[],
  providerOverride?: EntityPermissionLookupProvider | null,
): SpaceOverviewCardDescriptor[] {
  const safeDefaults = Array.isArray(defaultCards) ? defaultCards : [];
  const baseDefaults = safeDefaults.filter(
    (card) => normalizeSpacePartKey(card.key) !== COMMUNITY_OVERVIEW_CARD_KEY,
  );
  if (!CanViewerReadCommunityEntity(ctx, COMMUNITY_ENTITY_NAMES.Forums, providerOverride)) {
    return baseDefaults;
  }
  return overlayDescriptors(baseDefaults, [
    {
      key: COMMUNITY_OVERVIEW_CARD_KEY,
      title: 'Community Activity & Canon',
      sortKey: 15,
      side: 'Shared',
      component: CommunityOverviewHighlightsCardComponent,
    },
  ]);
}

/**
 * Resolves header chips for a `community` Space, safely tolerating partial rules metadata and
 * deduplicating chip keys against Collaboration's default chips.
 */
export function ResolveCommunitySpaceHeaderChips(
  ctx: Partial<SpaceUIContext> | null | undefined,
  defaultChips: readonly SpaceHeaderChipDescriptor[],
): SpaceHeaderChipDescriptor[] {
  const safeDefaults = Array.isArray(defaultChips) ? defaultChips : [];
  const communityRules = ReadCommunityRulesExtension(ctx);
  const additions: SpaceHeaderChipDescriptor[] = [
    {
      key: 'community-commons',
      label: 'Community Commons',
      icon: 'fa-solid fa-people-roof',
      variant: 'info',
      sortKey: 15,
    },
  ];
  if (communityRules.AskFirstEnabled !== false) {
    additions.push({
      key: 'community-ask-first',
      label: 'Ask-First AI Active',
      icon: 'fa-solid fa-wand-magic-sparkles',
      variant: 'ok',
      sortKey: 16,
    });
  }
  if (communityRules.DefaultDigestCadence) {
    additions.push({
      key: 'community-digest',
      label: communityRules.DefaultDigestCadence,
      icon: 'fa-solid fa-envelope-open-text',
      variant: 'plain',
      sortKey: 17,
    });
  }
  return overlayDescriptors(safeDefaults, additions);
}

const COMMUNITY_SPACE_TAB_TEMPLATE = `
  @if (tabContext.state === 'ready') {
    <mjc-community-hub-resource
      [ScopeSpaceId]="tabContext.spaceId"
      [ScopeForumId]="tabContext.forumId"
      [InitialTabKey]="TargetTabKey"
      [EmbeddedMode]="true"
      [ShowTabBar]="false"
    />
  } @else {
    <section
      class="mjc-space-tab-state"
      [attr.data-context-state]="tabContext.state"
      role="status"
      aria-live="polite"
    >
      <span class="mjc-space-tab-state__title">Community workspace unavailable</span>
      <span class="mjc-space-tab-state__detail">{{ tabContext.message }}</span>
    </section>
  }
`;

const COMMUNITY_SPACE_TAB_STYLES = [
  `
    .mjc-space-tab-state {
      border: 1px solid var(--mj-border-default);
      border-radius: var(--mj-radius-md);
      background: var(--mj-bg-surface-card);
      padding: var(--mj-space-5);
      display: flex;
      flex-direction: column;
      gap: var(--mj-space-1);
    }
    .mjc-space-tab-state__title {
      font-size: var(--mj-text-base);
      font-weight: var(--mj-font-semibold);
      color: var(--mj-text-primary);
    }
    .mjc-space-tab-state__detail {
      font-size: var(--mj-text-sm);
      color: var(--mj-text-muted);
    }
  `,
];

@Directive()
abstract class BaseCommunityHubSpaceTab extends BaseSpaceTab {
  public abstract readonly TargetTabKey: CommunityHubTabKey;
  @Input() public ForumId: string | null = null;

  public get tabContext(): NormalizedCommunitySpaceContext {
    const provider = Metadata.Provider;
    const hasViewer = provider ? Boolean(provider.CurrentUser) : true;
    return NormalizeCommunitySpaceContext({
      spaceId: this.SpaceId,
      forumId: this.ForumId,
      spaceTypeCode: this.SpaceTypeCode,
      hasViewer,
    });
  }
}

/**
 * Contributed `Forums & Stream` tab mounted inside Collaboration when viewing a `community` Space.
 * Scopes `CommunityHubResource` directly to Collaboration's active `SpaceId` and optional `ForumId`.
 */
@RegisterClassEx(BaseSpaceTab, {
  key: 'community:forums',
  metadata: {
    spaceTypes: ['community'],
    slot: 'tab',
    sortKey: 15,
    contributionKey: 'forums',
    label: 'Forums & Stream',
    icon: 'fa-solid fa-comments',
  },
})
@Component({
  standalone: true,
  selector: 'mjc-community-forums-space-tab',
  imports: [CommunityHubResource],
  template: COMMUNITY_SPACE_TAB_TEMPLATE,
  styles: COMMUNITY_SPACE_TAB_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityForumsSpaceTabComponent extends BaseCommunityHubSpaceTab {
  public readonly TargetTabKey: CommunityHubTabKey = 'knowledge-stream';
}

/**
 * Contributed `Q&A Canon` tab mounted inside Collaboration when viewing a `community` Space.
 */
@RegisterClassEx(BaseSpaceTab, {
  key: 'community:qa-canon',
  metadata: {
    spaceTypes: ['community'],
    slot: 'tab',
    sortKey: 16,
    contributionKey: 'qa-canon',
    label: 'Q&A Canon',
    icon: 'fa-solid fa-check-double',
  },
})
@Component({
  standalone: true,
  selector: 'mjc-community-qa-canon-space-tab',
  imports: [CommunityHubResource],
  template: COMMUNITY_SPACE_TAB_TEMPLATE,
  styles: COMMUNITY_SPACE_TAB_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityQaCanonSpaceTabComponent extends BaseCommunityHubSpaceTab {
  public readonly TargetTabKey: CommunityHubTabKey = 'qa-canon-workbench';
}

/**
 * Contributed `Ideation & Wallets` tab mounted inside Collaboration when viewing a `community` Space.
 */
@RegisterClassEx(BaseSpaceTab, {
  key: 'community:ideation',
  metadata: {
    spaceTypes: ['community'],
    slot: 'tab',
    sortKey: 17,
    contributionKey: 'ideation',
    label: 'Ideation & Wallets',
    icon: 'fa-solid fa-lightbulb',
  },
})
@Component({
  standalone: true,
  selector: 'mjc-community-ideation-space-tab',
  imports: [CommunityHubResource],
  template: COMMUNITY_SPACE_TAB_TEMPLATE,
  styles: COMMUNITY_SPACE_TAB_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityIdeationSpaceTabComponent extends BaseCommunityHubSpaceTab {
  public readonly TargetTabKey: CommunityHubTabKey = 'quadratic-ideation-wallet';
}

/**
 * Contributed `Playbooks & Mini-Apps` tab mounted inside Collaboration when viewing a `community` Space.
 */
@RegisterClassEx(BaseSpaceTab, {
  key: 'community:playbooks',
  metadata: {
    spaceTypes: ['community'],
    slot: 'tab',
    sortKey: 18,
    contributionKey: 'playbooks',
    label: 'Playbooks & Mini-Apps',
    icon: 'fa-solid fa-file-signature',
  },
})
@Component({
  standalone: true,
  selector: 'mjc-community-playbooks-space-tab',
  imports: [CommunityHubResource],
  template: COMMUNITY_SPACE_TAB_TEMPLATE,
  styles: COMMUNITY_SPACE_TAB_STYLES,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityPlaybooksSpaceTabComponent extends BaseCommunityHubSpaceTab {
  public readonly TargetTabKey: CommunityHubTabKey = 'living-co-authoring';
}

/**
 * Overview card contributed to Collaboration's `Overview` tab (`side: 'Shared'`) when viewing a
 * `community`-typed Space, surfacing live Forum, Canon Verified Q&A, and thread metrics with
 * explicit empty, unauthorized, loading, and error states.
 */
@RegisterClassEx(BaseSpaceOverviewCard, {
  key: 'community:highlights',
  metadata: {
    spaceTypes: ['community'],
    slot: 'card',
    side: 'Shared',
    sortKey: 15,
    contributionKey: 'community-highlights',
    title: 'Community Activity & Canon',
  },
})
@Component({
  standalone: true,
  selector: 'mjc-community-overview-highlights-card',
  imports: [CommonModule],
  template: `
    <section
      class="mjc-collab-overview-card"
      [attr.data-card-state]="cardState"
      aria-label="Community Activity and Canon"
    >
      <div class="mjc-collab-overview-card__head">
        <div>
          <span class="mjc-collab-overview-card__eyebrow">Community Commons</span>
          <h3 class="mjc-collab-overview-card__title">Forums, Canon &amp; Ideation</h3>
        </div>
        <span class="mjc-collab-overview-card__badge">Shared Community</span>
      </div>
      @if (cardState === 'unauthorized') {
        <p class="mjc-collab-overview-card__status" role="status">{{ statusMessage }}</p>
      } @else if (cardState === 'error') {
        <p class="mjc-collab-overview-card__status" role="alert">{{ statusMessage }}</p>
      } @else if (cardState === 'empty') {
        <p class="mjc-collab-overview-card__status" role="status">{{ statusMessage }}</p>
      } @else {
        <div class="mjc-collab-overview-card__metrics">
          <div class="mjc-collab-metric">
            <span class="mjc-collab-metric__value">{{ forumCount }}</span>
            <span class="mjc-collab-metric__label">Active Forums</span>
          </div>
          <div class="mjc-collab-metric">
            <span class="mjc-collab-metric__value">{{ postCount }}</span>
            <span class="mjc-collab-metric__label">Threads</span>
          </div>
          <div class="mjc-collab-metric">
            <span class="mjc-collab-metric__value">{{ canonVerifiedCount }}</span>
            <span class="mjc-collab-metric__label">Canon Verified</span>
          </div>
        </div>
      }
    </section>
  `,
  styles: [
    `
      .mjc-collab-overview-card {
        border: 1px solid var(--mj-border-default);
        border-radius: var(--mj-radius-md);
        background: var(--mj-bg-surface-card);
        padding: var(--mj-space-4);
        display: flex;
        flex-direction: column;
        gap: var(--mj-space-3);
      }
      .mjc-collab-overview-card__head {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--mj-space-2);
      }
      .mjc-collab-overview-card__eyebrow {
        font-size: var(--mj-text-xs);
        font-weight: var(--mj-font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--mj-text-muted);
      }
      .mjc-collab-overview-card__title {
        margin: 2px 0 0 0;
        font-size: var(--mj-text-base);
        color: var(--mj-text-primary);
      }
      .mjc-collab-overview-card__badge {
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--mj-status-info-bg);
        color: var(--mj-status-info-text);
        font-size: var(--mj-text-xs);
        font-weight: var(--mj-font-semibold);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .mjc-collab-overview-card__status {
        margin: 0;
        padding: var(--mj-space-2) var(--mj-space-3);
        border-radius: var(--mj-radius-sm);
        background: var(--mj-bg-surface-sunken);
        color: var(--mj-text-muted);
        font-size: var(--mj-text-sm);
      }
      .mjc-collab-overview-card__metrics {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--mj-space-2);
      }
      .mjc-collab-metric {
        min-width: 0;
        padding: var(--mj-space-2) var(--mj-space-3);
        border-radius: var(--mj-radius-sm);
        background: var(--mj-bg-surface-sunken);
        display: flex;
        flex-direction: column;
      }
      .mjc-collab-metric__value {
        font-size: var(--mj-text-base);
        font-weight: var(--mj-font-semibold);
        color: var(--mj-text-primary);
      }
      .mjc-collab-metric__label {
        font-size: var(--mj-text-xs);
        color: var(--mj-text-muted);
      }
      @media (max-width: 520px) {
        .mjc-collab-overview-card__metrics {
          grid-template-columns: minmax(0, 1fr);
        }
        .mjc-collab-metric {
          flex-direction: row;
          align-items: baseline;
          justify-content: space-between;
          gap: var(--mj-space-2);
        }
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityOverviewHighlightsCardComponent extends BaseSpaceOverviewCard implements OnInit, OnChanges {
  private readonly cdr = inject(ChangeDetectorRef);
  private isInitialized = false;
  private metricsLoadVersion = 0;

  public forumCount = 0;
  public postCount = 0;
  public canonVerifiedCount = 0;
  public cardState: CommunityOverviewCardState = 'idle';
  public statusMessage: string | null = null;

  public ngOnInit(): void {
    this.isInitialized = true;
    void this.loadMetrics();
  }

  public ngOnChanges(changes: SimpleChanges): void {
    if (this.isInitialized && changes['SpaceId']) {
      void this.loadMetrics();
    }
  }

  private resetMetrics(): void {
    this.forumCount = 0;
    this.postCount = 0;
    this.canonVerifiedCount = 0;
  }

  private async loadMetrics(): Promise<void> {
    const loadVersion = ++this.metricsLoadVersion;
    this.resetMetrics();

    const rawSpaceId = this.SpaceId?.trim() ?? '';
    const provider = Metadata.Provider;
    const user: UserInfo | undefined = provider?.CurrentUser;

    if (!provider || !user) {
      this.cardState = 'unauthorized';
      this.statusMessage = 'Sign in to view activity metrics for this community space.';
      this.cdr.markForCheck();
      return;
    }

    if (!rawSpaceId) {
      this.cardState = 'empty';
      this.statusMessage = 'No community space selected.';
      this.cdr.markForCheck();
      return;
    }

    if (!IsValidUUID(rawSpaceId)) {
      this.cardState = 'error';
      this.statusMessage = 'Unable to load metrics for an invalid space identifier.';
      this.cdr.markForCheck();
      return;
    }

    if (
      !CanViewerReadCommunityEntity(
        { spaceTypeCode: 'community', viewer: user },
        COMMUNITY_ENTITY_NAMES.Forums,
      )
    ) {
      this.cardState = 'unauthorized';
      this.statusMessage = 'You do not have permission to view forums in this space.';
      this.cdr.markForCheck();
      return;
    }

    this.cardState = 'loading';
    this.statusMessage = null;
    this.cdr.markForCheck();

    try {
      const safeSpaceId = AssertValidUUID(rawSpaceId, 'SpaceId');
      const rv = RunView.FromMetadataProvider(provider);
      const forumsRes = await LoadAllPaginatedRows<{ ID: string }>({
        runView: rv,
        entityName: COMMUNITY_ENTITY_NAMES.Forums,
        extraFilter: `SpaceID = '${safeSpaceId}'`,
        fields: ['ID'],
        user,
      });
      if (loadVersion !== this.metricsLoadVersion) {
        return;
      }
      if (!forumsRes.success) {
        this.cardState = 'error';
        this.statusMessage = forumsRes.errorMessage || 'Unable to load community forums.';
        return;
      }

      const forumRows = forumsRes.rows;
      this.forumCount = forumRows.length;

      if (forumRows.length === 0) {
        this.cardState = 'empty';
        this.statusMessage = 'No forums are available in this space yet.';
        return;
      }

      const forumInList = forumRows.map((f) => `'${AssertValidUUID(f.ID, 'forumId')}'`).join(',');
      const postsRes = await LoadAllPaginatedRows<{ ID: string }>({
        runView: rv,
        entityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
        extraFilter: `ForumID IN (${forumInList}) AND Status = 'Published'`,
        fields: ['ID'],
        user,
      });
      if (loadVersion !== this.metricsLoadVersion) {
        return;
      }
      if (!postsRes.success) {
        this.cardState = 'error';
        this.statusMessage = postsRes.errorMessage || 'Unable to load published threads.';
        return;
      }

      const postRows = postsRes.rows;
      this.postCount = postRows.length;

      if (postRows.length > 0) {
        const postInList = postRows.map((p) => `'${AssertValidUUID(p.ID, 'postId')}'`).join(',');
        const answersRes = await LoadAllPaginatedRows<{
          ID: string;
          AIEpistemicStatus: mjBizAppsCommunityForumAnswerPostEntity['AIEpistemicStatus'];
          IsAcceptedByAuthor: boolean;
        }>({
          runView: rv,
          entityName: COMMUNITY_ENTITY_NAMES.ForumAnswerPosts,
          extraFilter: `ID IN (${postInList})`,
          fields: ['ID', 'AIEpistemicStatus', 'IsAcceptedByAuthor'],
          user,
        });
        if (loadVersion !== this.metricsLoadVersion) {
          return;
        }
        if (answersRes.success) {
          this.canonVerifiedCount = answersRes.rows.filter(
            (a) => a.IsAcceptedByAuthor || a.AIEpistemicStatus === 'Canon Verified',
          ).length;
        }
      }

      this.cardState = 'ready';
      this.statusMessage = null;
    } catch {
      if (loadVersion === this.metricsLoadVersion) {
        this.resetMetrics();
        this.cardState = 'error';
        this.statusMessage = 'Community activity metrics are temporarily unavailable.';
      }
    } finally {
      if (loadVersion === this.metricsLoadVersion) {
        this.cdr.markForCheck();
      }
    }
  }
}

/**
 * Full Collaboration `SpaceType` UI driver registered under `'CommunitySpaceUIDriver'`
 * (matching `SpaceType.UIDriverClass` in `metadata/space-types/.space-types.json`).
 * Preserves Collaboration's native workspace tabs (`Overview`, `Files`, `Work`, `Chat`,
 * `People`, `Settings`) while overlaying Community's permission-gated `Forums & Stream`,
 * `Q&A Canon`, `Ideation & Wallets`, and `Playbooks & Mini-Apps` tabs plus the Overview card
 * and header chips.
 */
@RegisterClass(BaseSpaceTypeUIDriver, 'CommunitySpaceUIDriver')
export class CommunityCollaborationSpaceUIDriver extends BaseSpaceTypeUIDriver {
  public override GetTabs(ctx: SpaceUIContext, defaultTabs: SpaceTabDescriptor[]): SpaceTabDescriptor[] {
    return ResolveCommunitySpaceTabs(ctx, defaultTabs);
  }

  public override GetOverviewCards(
    ctx: SpaceUIContext,
    defaultCards: SpaceOverviewCardDescriptor[],
  ): SpaceOverviewCardDescriptor[] {
    return ResolveCommunitySpaceOverviewCards(ctx, defaultCards);
  }

  public override GetHeaderChips(
    ctx: SpaceUIContext,
    defaultChips: SpaceHeaderChipDescriptor[],
  ): SpaceHeaderChipDescriptor[] {
    return ResolveCommunitySpaceHeaderChips(ctx, defaultChips);
  }
}
