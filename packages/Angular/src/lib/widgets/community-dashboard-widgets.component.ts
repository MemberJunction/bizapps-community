import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import type { IMetadataProvider, UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseDashboardPart, type WidgetDiscoveryMetadata } from '@memberjunction/ng-dashboard-viewer';
import { MJButtonDirective } from '@memberjunction/ng-ui-components';
import type { CommunityBadgeTone } from '../community-hub-commons.ts';
import {
  FilterLivingDocItems,
  FilterQaCanonItems,
  GetEpistemicBadgeTone,
  GetLivingDocTypeMeta,
  type LivingDocFilterKey,
  type QaCanonFilterKey,
} from '../community-hub-workbench.ts';
import { AskFirstDeflectionWidgetComponent } from './ask-first-deflection-widget.component.ts';
import {
  LoadAskFirstWidgetData,
  LoadCommunityDigestWidgetData,
  LoadCommunityPulseWidgetData,
  LoadIdeationWalletWidgetData,
  LoadKnowledgeStreamWidgetData,
  LoadLivingDocsWidgetData,
  LoadModerationQueueWidgetData,
  LoadQaCanonWidgetData,
  type AskFirstWidgetData,
  type CommunityDigestWidgetData,
  type CommunityPulseWidgetData,
  type CommunityWidgetLoadOptions,
  type IdeationWalletWidgetData,
  type KnowledgeStreamWidgetData,
  type LivingDocsWidgetData,
  type LivingDocsWidgetItem,
  type ModerationQueueWidgetData,
  type QaCanonWidgetData,
} from './community-dashboard-widget-data.ts';
import {
  COMMUNITY_WIDGET_KEYS,
  DescribeCommunityWidget,
} from './community-dashboard-widget-metadata.ts';
import {
  COMMUNITY_WIDGET_STYLES,
  CommunityDashboardWidgetPartBase,
} from './community-dashboard-widget-part-base.ts';
import { DigestExportButtonComponent } from './digest-export-button.component.ts';

const WIDGET_HEADER = `
  <header class="mjc-dw__header">
    <div class="mjc-dw__title-wrap">
      <i class="mjc-dw__title-icon" [class]="DefaultIcon" aria-hidden="true"></i>
      <h3 class="mjc-dw__title">{{ WidgetTitle }}</h3>
    </div>
    <div class="mjc-dw__actions">
      <button
        mjButton
        Variant="icon"
        Size="sm"
        type="button"
        class="mjc-dw__icon-btn"
        aria-label="Refresh"
        [disabled]="IsLoading"
        (click)="Reload()"
      >
        <i class="fa-solid fa-rotate-right" aria-hidden="true"></i>
      </button>
      <button
        mjButton
        Variant="icon"
        Size="sm"
        type="button"
        class="mjc-dw__icon-btn"
        aria-label="Open Community Hub"
        (click)="OpenCommunityHub()"
      >
        <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
      </button>
    </div>
  </header>
  @if (IsLoading) {
    <p class="mjc-dw__status" role="status">Loading...</p>
  } @else if (ErrorMessage) {
    <div class="mjc-dw__error" role="alert">{{ ErrorMessage }}</div>
    <button mjButton Variant="secondary" Size="sm" type="button" class="mjc-dw__icon-btn" (click)="Reload()">Retry</button>
  } @else if (Data; as data) {
`;

const WIDGET_END = `
  } @else {
    <p class="mjc-dw__status" role="status">{{ EmptyText }}</p>
  }
`;

/** 1. Ask-First Canon Search widget embedding `<mjc-ask-first-deflection-widget>`. */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.AskFirstDeflection)
@Component({
  standalone: true,
  selector: 'mjc-ask-first-dashboard-widget',
  imports: [CommonModule, MJButtonDirective, AskFirstDeflectionWidgetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      <mjc-ask-first-deflection-widget
        [allowedForumIDs]="data.allowedForumIDs"
        [candidateItems]="data.candidateItems"
        (matchSelected)="OpenPostRecord($event)"
      ></mjc-ask-first-deflection-widget>
      <div class="mjc-dw__footer">
        <span class="mjc-dw__status">
          {{ data.allowedForumIDs.length }} accessible forum{{ data.allowedForumIDs.length === 1 ? '' : 's' }}
        </span>
      </div>
    ${WIDGET_END}
  `,
})
export class AskFirstDeflectionDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<AskFirstWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.AskFirstDeflection,
  );
  public readonly DefaultTitle = 'Ask-First Canon Search';
  public readonly DefaultIcon = 'fa-solid fa-magnifying-glass';
  public readonly EmptyText = 'No accessible forums found.';

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<AskFirstWidgetData> {
    return LoadAskFirstWidgetData(provider, user, options);
  }
}

/** 2. Knowledge Stream live feed widget. */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.KnowledgeStream)
@Component({
  standalone: true,
  selector: 'mjc-knowledge-stream-dashboard-widget',
  imports: [CommonModule, MJButtonDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      @if (data.items.length === 0) {
        <p class="mjc-dw__status" role="status">{{ EmptyText }}</p>
      } @else {
        <div class="mjc-dw__list">
          @for (item of data.items; track item.id) {
            <button mjButton Variant="flat" Size="sm" type="button" class="mjc-dw__row" (click)="OpenPostRecord(item.id)">
              <span class="mjc-dw__row-top">
                <span class="mjc-dw__row-title">{{ item.title }}</span>
                @if (item.isPinned) {
                  <span class="mjc-dw__badge mjc-dw__badge--brand">Pinned</span>
                } @else if (item.isFeatured) {
                  <span class="mjc-dw__badge mjc-dw__badge--success">Featured</span>
                }
              </span>
              @if (item.excerpt) {
                <span class="mjc-dw__row-excerpt">{{ item.excerpt }}</span>
              }
              <span class="mjc-dw__row-meta">
                <span>{{ item.forumName }}</span>
                <span><i class="fa-solid fa-reply" aria-hidden="true"></i> {{ item.replyCount }}</span>
                <span><i class="fa-solid fa-thumbs-up" aria-hidden="true"></i> {{ item.reactionScore }}</span>
                <span><i class="fa-solid fa-eye" aria-hidden="true"></i> {{ item.viewCount }}</span>
                @if (item.lastActivityLabel) {
                  <span>{{ item.lastActivityLabel }}</span>
                }
              </span>
            </button>
          }
        </div>
      }
    ${WIDGET_END}
  `,
})
export class KnowledgeStreamDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<KnowledgeStreamWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.KnowledgeStream,
  );
  public readonly DefaultTitle = 'Knowledge Stream';
  public readonly DefaultIcon = 'fa-solid fa-stream';
  public readonly EmptyText = 'No published discussions yet.';

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<KnowledgeStreamWidgetData> {
    return LoadKnowledgeStreamWidgetData(provider, user, options);
  }
}

/** 3. Q&A Canon widget reusing `ComputeQaCanonStats`, `FilterQaCanonItems`, and `GetEpistemicBadgeTone`. */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.QaCanon)
@Component({
  standalone: true,
  selector: 'mjc-qa-canon-dashboard-widget',
  imports: [CommonModule, MJButtonDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      <div class="mjc-dw__kpis">
        <div class="mjc-dw__kpi">
          <span class="mjc-dw__kpi-value">{{ data.stats.canonVerifiedCount }}</span>
          <span class="mjc-dw__kpi-label">Canon Verified</span>
        </div>
        <div class="mjc-dw__kpi">
          <span class="mjc-dw__kpi-value">{{ data.stats.acceptedCount }}</span>
          <span class="mjc-dw__kpi-label">Accepted</span>
        </div>
        <div class="mjc-dw__kpi">
          <span class="mjc-dw__kpi-value">{{ data.stats.averageConfidencePct }}%</span>
          <span class="mjc-dw__kpi-label">Avg Confidence</span>
        </div>
      </div>
      <div class="mjc-dw__pills" role="group" aria-label="Filter Q&A Canon">
        @for (pill of filterPills; track pill.key) {
          <button
            mjButton
            Variant="flat"
            Size="sm"
            type="button"
            class="mjc-dw__pill"
            [class.mjc-dw__pill--active]="activeFilter === pill.key"
            (click)="setFilter(pill.key)"
          >
            {{ pill.label }}
          </button>
        }
      </div>
      @if (filteredItems(data).length === 0) {
        <p class="mjc-dw__status" role="status">{{ EmptyText }}</p>
      } @else {
        <div class="mjc-dw__list">
          @for (item of filteredItems(data); track item.id) {
            <button mjButton Variant="flat" Size="sm" type="button" class="mjc-dw__row" (click)="OpenPostRecord(item.questionPostId || item.id)">
              <span class="mjc-dw__row-top">
                <span class="mjc-dw__row-title">{{ item.title }}</span>
                <span class="mjc-dw__badge" [class]="badgeClass(badgeTone(item.epistemicStatus, item.isAccepted))">
                  {{ item.epistemicStatus || (item.isAccepted ? 'Accepted' : 'Pending Review') }}
                </span>
              </span>
              @if (item.confidenceScore !== null) {
                <span class="mjc-dw__row-meta">
                  <span>{{ formatPct(item.confidenceScore) }} confidence</span>
                </span>
              }
            </button>
          }
        </div>
      }
    ${WIDGET_END}
  `,
})
export class QaCanonDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<QaCanonWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.QaCanon,
  );
  public readonly DefaultTitle = 'Q&A Canon';
  public readonly DefaultIcon = 'fa-solid fa-check-double';
  public readonly EmptyText = 'No Q&A answers match this filter.';
  public readonly filterPills: ReadonlyArray<{ key: QaCanonFilterKey; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'canon-verified', label: 'Canon Verified' },
    { key: 'novel-insight', label: 'Novel Insight' },
    { key: 'needs-review', label: 'Needs Review' },
  ];
  public activeFilter: QaCanonFilterKey = 'all';

  public setFilter(filter: QaCanonFilterKey): void {
    this.activeFilter = filter;
    this.cdr?.markForCheck();
  }

  public filteredItems(data: QaCanonWidgetData): QaCanonWidgetData['items'] {
    return FilterQaCanonItems(data.items, this.activeFilter, '');
  }

  public badgeTone(
    status: QaCanonWidgetData['items'][number]['epistemicStatus'],
    isAccepted: boolean,
  ): CommunityBadgeTone {
    return GetEpistemicBadgeTone(status, isAccepted);
  }

  public badgeClass(tone: CommunityBadgeTone): string {
    return `mjc-dw__badge mjc-dw__badge--${tone}`;
  }

  public formatPct(score: number): string {
    return `${Math.round(score * 100)}%`;
  }

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<QaCanonWidgetData> {
    return LoadQaCanonWidgetData(provider, user, options);
  }
}

/** 4. Ideation Wallet & Campaigns widget reusing `ComputeIdeationWalletSummary`. */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.IdeationWallet)
@Component({
  standalone: true,
  selector: 'mjc-ideation-wallet-dashboard-widget',
  imports: [CommonModule, MJButtonDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      @if (data.campaigns.length === 0) {
        <p class="mjc-dw__status" role="status">{{ EmptyText }}</p>
      } @else {
        @if (data.campaigns.length > 1) {
          <select
            class="mjc-dw__select"
            aria-label="Select ideation campaign"
            [value]="data.activeCampaign?.id || ''"
            (change)="onCampaignChange($event)"
          >
            @for (campaign of data.campaigns; track campaign.id) {
              <option [value]="campaign.id">{{ campaign.name }}</option>
            }
          </select>
        }
        <div class="mjc-dw__kpis">
          <div class="mjc-dw__kpi">
            <span class="mjc-dw__kpi-value">{{ data.summary.remainingPoints }}</span>
            <span class="mjc-dw__kpi-label">Points Left</span>
          </div>
          <div class="mjc-dw__kpi">
            <span class="mjc-dw__kpi-value">{{ data.summary.spentPoints }} / {{ data.summary.budgetPoints }}</span>
            <span class="mjc-dw__kpi-label">Allocated</span>
          </div>
          <div class="mjc-dw__kpi">
            <span class="mjc-dw__kpi-value">{{ data.summary.backedIdeasCount }}</span>
            <span class="mjc-dw__kpi-label">Backed Ideas</span>
          </div>
        </div>
        @if (data.ideas.length === 0) {
          <p class="mjc-dw__status" role="status">No ideas proposed in this campaign yet.</p>
        } @else {
          <div class="mjc-dw__list">
            @for (idea of data.ideas; track idea.id) {
              <button mjButton Variant="flat" Size="sm" type="button" class="mjc-dw__row" (click)="OpenPostRecord(idea.id, 'ideaSelected')">
                <span class="mjc-dw__row-top">
                  <span class="mjc-dw__row-title">{{ idea.title }}</span>
                  <span class="mjc-dw__badge mjc-dw__badge--brand">
                    {{ formatVotes(idea.effectiveQuadraticVotes) }} votes
                  </span>
                </span>
                <span class="mjc-dw__row-meta">
                  <span>{{ idea.totalPointsAllocated }} pts total</span>
                  @if (idea.myPointsAllocated > 0) {
                    <span>My pledge: {{ idea.myPointsAllocated }} pts</span>
                  }
                </span>
              </button>
            }
          </div>
        }
      }
    ${WIDGET_END}
  `,
})
export class IdeationWalletDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<IdeationWalletWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.IdeationWallet,
  );
  public readonly DefaultTitle = 'Ideation Wallet & Campaigns';
  public readonly DefaultIcon = 'fa-solid fa-lightbulb';
  public readonly EmptyText = 'No active ideation campaigns found.';

  private selectedCampaignId: string | null = null;

  public onCampaignChange(event: Event): void {
    const target = event.target instanceof HTMLSelectElement ? event.target : null;
    this.selectedCampaignId = target?.value || null;
    this.Reload();
  }

  public formatVotes(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<IdeationWalletWidgetData> {
    return LoadIdeationWalletWidgetData(provider, user, {
      ...options,
      campaignId: this.selectedCampaignId ?? options.campaignId,
    });
  }
}

/** 5. Living Docs & Mini-Apps widget reusing `FilterLivingDocItems` and `GetLivingDocTypeMeta`. */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.LivingDocs)
@Component({
  standalone: true,
  selector: 'mjc-living-docs-dashboard-widget',
  imports: [CommonModule, MJButtonDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      <div class="mjc-dw__pills" role="group" aria-label="Filter living docs">
        @for (pill of filterPills; track pill.key) {
          <button
            mjButton
            Variant="flat"
            Size="sm"
            type="button"
            class="mjc-dw__pill"
            [class.mjc-dw__pill--active]="activeFilter === pill.key"
            (click)="setFilter(pill.key)"
          >
            {{ pill.label }}
          </button>
        }
      </div>
      @if (filteredItems(data).length === 0) {
        <p class="mjc-dw__status" role="status">{{ EmptyText }}</p>
      } @else {
        <div class="mjc-dw__list">
          @for (item of filteredItems(data); track item.id) {
            <button mjButton Variant="flat" Size="sm" type="button" class="mjc-dw__row" (click)="OpenPostRecord(item.id)">
              <span class="mjc-dw__row-top">
                <span class="mjc-dw__row-title">{{ item.title }}</span>
                <span class="mjc-dw__badge" [class]="badgeClass(item)">
                  {{ metaBadge(item) }}
                </span>
              </span>
              @if (item.excerpt) {
                <span class="mjc-dw__row-excerpt">{{ item.excerpt }}</span>
              }
              @if (item.playCount !== null) {
                <span class="mjc-dw__row-meta">
                  <span><i class="fa-solid fa-play" aria-hidden="true"></i> {{ item.playCount }} plays</span>
                </span>
              }
            </button>
          }
        </div>
      }
    ${WIDGET_END}
  `,
})
export class LivingDocsDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<LivingDocsWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.LivingDocs,
  );
  public readonly DefaultTitle = 'Living Docs & Mini-Apps';
  public readonly DefaultIcon = 'fa-solid fa-file-signature';
  public readonly EmptyText = 'No collaborative docs or mini-apps found.';
  public readonly filterPills: ReadonlyArray<{ key: LivingDocFilterKey; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'playbooks', label: 'Playbooks' },
    { key: 'mini-apps', label: 'Mini-Apps' },
  ];
  public activeFilter: LivingDocFilterKey = 'all';

  public setFilter(filter: LivingDocFilterKey): void {
    this.activeFilter = filter;
    this.cdr?.markForCheck();
  }

  public filteredItems(data: LivingDocsWidgetData): LivingDocsWidgetItem[] {
    return FilterLivingDocItems(data.items, this.activeFilter, '');
  }

  public metaBadge(item: LivingDocsWidgetItem): string {
    return GetLivingDocTypeMeta(item).badgeText;
  }

  public badgeClass(item: LivingDocsWidgetItem): string {
    return `mjc-dw__badge mjc-dw__badge--${GetLivingDocTypeMeta(item).tone}`;
  }

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<LivingDocsWidgetData> {
    return LoadLivingDocsWidgetData(provider, user, options);
  }
}

/** 6. Community Digest & Highlights widget embedding `<mjc-digest-export-button>`. */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.CommunityDigest)
@Component({
  standalone: true,
  selector: 'mjc-community-digest-dashboard-widget',
  imports: [CommonModule, MJButtonDirective, DigestExportButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      <div class="mjc-dw__row-meta" style="margin-bottom: var(--mj-space-2, 8px)">
        <span class="mjc-dw__badge mjc-dw__badge--brand">{{ data.digestCadence }}</span>
        <span>{{ data.spaceName }}</span>
      </div>
      @if (data.highlights.length === 0) {
        <p class="mjc-dw__status" role="status">{{ EmptyText }}</p>
      } @else {
        <div class="mjc-dw__list">
          @for (item of data.highlights; track item.id) {
            <button mjButton Variant="flat" Size="sm" type="button" class="mjc-dw__row" (click)="OpenPostRecord(item.id)">
              <span class="mjc-dw__row-top">
                <span class="mjc-dw__row-title">{{ item.title }}</span>
                @if (item.isFeatured) {
                  <span class="mjc-dw__badge mjc-dw__badge--success">Featured</span>
                }
              </span>
              <span class="mjc-dw__row-meta">
                <span>{{ item.forumName }}</span>
                <span><i class="fa-solid fa-thumbs-up" aria-hidden="true"></i> {{ item.reactionScore }}</span>
                <span><i class="fa-solid fa-reply" aria-hidden="true"></i> {{ item.replyCount }}</span>
              </span>
            </button>
          }
        </div>
      }
      <div class="mjc-dw__footer">
        <mjc-digest-export-button
          [spaceName]="data.spaceName"
          [allowedForumIDs]="data.allowedForumIDs"
        ></mjc-digest-export-button>
      </div>
    ${WIDGET_END}
  `,
})
export class CommunityDigestDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<CommunityDigestWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.CommunityDigest,
  );
  public readonly DefaultTitle = 'Community Digest & Highlights';
  public readonly DefaultIcon = 'fa-solid fa-newspaper';
  public readonly EmptyText = 'No community highlights available yet.';

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<CommunityDigestWidgetData> {
    return LoadCommunityDigestWidgetData(provider, user, options);
  }
}

/** 7. Community Pulse KPI overview widget. */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.CommunityPulse)
@Component({
  standalone: true,
  selector: 'mjc-community-pulse-dashboard-widget',
  imports: [CommonModule, MJButtonDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      <div class="mjc-dw__kpis">
        <div class="mjc-dw__kpi">
          <span class="mjc-dw__kpi-value">{{ data.activeForumCount }}</span>
          <span class="mjc-dw__kpi-label">Active Forums</span>
        </div>
        <div class="mjc-dw__kpi">
          <span class="mjc-dw__kpi-value">{{ data.publishedPostCount }}</span>
          <span class="mjc-dw__kpi-label">Published Posts</span>
        </div>
        <div class="mjc-dw__kpi">
          <span class="mjc-dw__kpi-value">{{ data.unansweredQuestionCount }}</span>
          <span class="mjc-dw__kpi-label">Open Questions</span>
        </div>
        <div class="mjc-dw__kpi">
          <span class="mjc-dw__kpi-value">{{ data.activeCampaignCount }}</span>
          <span class="mjc-dw__kpi-label">Idea Campaigns</span>
        </div>
        @if (data.openFlagCount !== null) {
          <div class="mjc-dw__kpi">
            <span class="mjc-dw__kpi-value">{{ data.openFlagCount }}</span>
            <span class="mjc-dw__kpi-label">Open Flags</span>
          </div>
        }
      </div>
    ${WIDGET_END}
  `,
})
export class CommunityPulseDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<CommunityPulseWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.CommunityPulse,
  );
  public readonly DefaultTitle = 'Community Pulse';
  public readonly DefaultIcon = 'fa-solid fa-heart-pulse';
  public readonly EmptyText = 'No accessible community activity yet.';

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<CommunityPulseWidgetData> {
    return LoadCommunityPulseWidgetData(provider, user, options);
  }
}

/** 8. Moderation Queue widget showing open `ForumPostFlags` (permission-gated). */
@RegisterClass(BaseDashboardPart, COMMUNITY_WIDGET_KEYS.ModerationQueue)
@Component({
  standalone: true,
  selector: 'mjc-moderation-queue-dashboard-widget',
  imports: [CommonModule, MJButtonDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [COMMUNITY_WIDGET_STYLES],
  template: `
    ${WIDGET_HEADER}
      @if (!data.canModerate) {
        <p class="mjc-dw__status" role="status">Moderation queue requires flag read permission.</p>
      } @else if (data.items.length === 0) {
        <p class="mjc-dw__status" role="status">{{ EmptyText }}</p>
      } @else {
        <div class="mjc-dw__list">
          @for (item of data.items; track item.flagId) {
            <button mjButton Variant="flat" Size="sm" type="button" class="mjc-dw__row" (click)="OpenPostRecord(item.postId)">
              <span class="mjc-dw__row-top">
                <span class="mjc-dw__row-title">{{ item.postTitle }}</span>
                <span class="mjc-dw__badge mjc-dw__badge--warning">{{ item.reasonCategory }}</span>
              </span>
              @if (item.reasonDetails) {
                <span class="mjc-dw__row-excerpt">{{ item.reasonDetails }}</span>
              }
              @if (item.createdLabel) {
                <span class="mjc-dw__row-meta">
                  <span>Flagged {{ item.createdLabel }}</span>
                </span>
              }
            </button>
          }
        </div>
      }
    ${WIDGET_END}
  `,
})
export class ModerationQueueDashboardWidgetComponent extends CommunityDashboardWidgetPartBase<ModerationQueueWidgetData> {
  public static readonly WidgetDiscoveryMetadata: WidgetDiscoveryMetadata = DescribeCommunityWidget(
    COMMUNITY_WIDGET_KEYS.ModerationQueue,
  );
  public readonly DefaultTitle = 'Moderation Queue';
  public readonly DefaultIcon = 'fa-solid fa-flag';
  public readonly EmptyText = 'No open flags awaiting review.';

  protected override read(
    provider: IMetadataProvider,
    user: UserInfo,
    options: CommunityWidgetLoadOptions,
  ): Promise<ModerationQueueWidgetData> {
    return LoadModerationQueueWidgetData(provider, user, options);
  }
}
