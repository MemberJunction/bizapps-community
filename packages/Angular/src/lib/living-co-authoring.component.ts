import { Component, ChangeDetectionStrategy, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { SafeHtml } from '@angular/platform-browser';
import type { UserInfo } from '@memberjunction/core';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core';
import {
  MJBadgeComponent,
  MJCardBodyDirective,
  MJCardComponent,
  MJCardFooterDirective,
  MJCardHeaderDirective,
  MJIconComponent,
  MJMetricComponent,
  MJRowComponent,
  MJRowContentDirective,
  MJRowLeadingDirective,
  MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import {
  CalculateSlaCapacitySpec,
  FilterLivingDocItems,
  GetLivingDocTypeMeta,
  ResolveVisibleLivingDoc,
  SyncLivingDocSelection,
  type LivingDocFilterKey,
  type LivingDocItemInput,
  type LivingDocTypeMeta,
  type SavedCapacityPreset,
  type SlaCapacityInput,
  type SlaCapacityResult,
} from './community-hub-workbench.ts';
import type { CommunityArtifactViewerRequest } from './community-artifact-viewer.ts';
import { CommunityArtifactViewerComponent } from './community-artifact-viewer.component.ts';
import { CommunityAttachmentGalleryComponent } from './community-attachment-gallery.component.ts';
import { StripMarkdownToPlainText } from './community-markdown.ts';

export interface LivingDocFilterOption {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  key: LivingDocFilterKey;
  label: string;
}

const LIVING_DOC_FILTERS: ReadonlyArray<LivingDocFilterOption> = [
  { key: 'all', label: 'All Artifacts' },
  { key: 'playbooks', label: 'Living Playbooks' },
  { key: 'forms', label: 'Inline Forms' },
  { key: 'mini-apps', label: 'Interactive Mini-Apps' },
];

/**
 * Living Co-Authoring, Inline Forms & Sandboxed Interactive Mini-Apps Workbench:
 *   - Hero banner with category filters
 *   - Interactive Multi-Region SLA & Capacity Preset Calculator utility card
 *   - 2-column split with living artifact directory on the left and active Markdown editor,
 *     inline check-in form, or sandboxed `allow-scripts` mini-app iframe on the right.
 */
@Component({
  standalone: true,
  selector: 'mjc-living-co-authoring',
  imports: [
    CommonModule,
    FormsModule,
    MJSurfaceComponent,
    MJCardComponent,
    MJCardHeaderDirective,
    MJCardBodyDirective,
    MJCardFooterDirective,
    MJBadgeComponent,
    MJRowComponent,
    MJRowLeadingDirective,
    MJRowContentDirective,
    MJMetricComponent,
    MJIconComponent,
    CommunityArtifactViewerComponent,
    CommunityAttachmentGalleryComponent,
  ],
  templateUrl: './living-co-authoring.component.html',
  styleUrl: './living-co-authoring.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LivingCoAuthoringComponent {
  public readonly filterOptions = LIVING_DOC_FILTERS;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  @Input() public items: ReadonlyArray<LivingDocItemInput> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public selectedDocId: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public currentUser: UserInfo | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public editingDocMarkdown = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public docActionMessage: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public threadSynthesisResult: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public formRespondentName = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public formConfidenceRating = 'High';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public formComments = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public formSubmissionCount = 0;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public formSubmittedMessage: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public sandboxedMiniAppSrcdoc: SafeHtml | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  @Output() public readonly selectDoc = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly editingDocMarkdownChange = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly saveDoc = new EventEmitter<{ docId: string; markdown: string }>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly synthesizeDoc = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly openArtifactDrawer = new EventEmitter<CommunityArtifactViewerRequest>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly formRespondentNameChange = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly formConfidenceRatingChange = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly formCommentsChange = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly submitInlineForm = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly resetMiniApp = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  public activeFilter: LivingDocFilterKey = 'all';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public searchQuery = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  // Interactive SLA & Capacity Calculator utility state
  public targetRps = 600;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public maxP95LatencyMs = 120;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public topologyProfile: SlaCapacityInput['topologyProfile'] = 'multi-region-active';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public savedPresets: SavedCapacityPreset[] = [  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    {
      id: 'preset-default-multi',
      label: 'Multi-Region Baseline (600 RPS)',
      detail: '5 replicas · 10,800 burst msgs',
    },
  ];

  public get filteredItems(): LivingDocItemInput[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return FilterLivingDocItems(this.items, this.activeFilter, this.searchQuery);
  }

  public get activeDoc(): LivingDocItemInput | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return ResolveVisibleLivingDoc(this.items, this.selectedDocId, this.activeFilter, this.searchQuery);
  }

  private syncSelectionToVisible(): void {
    const sync = SyncLivingDocSelection({
      items: this.items,
      selectedDocId: this.selectedDocId,
      editingDocMarkdown: this.editingDocMarkdown,
      filterKey: this.activeFilter,
      searchQuery: this.searchQuery,
    });
    if (sync.changed && sync.selectedDocId) {
      this.selectDoc.emit(sync.selectedDocId);
    }
  }

  public get capacitySpec(): SlaCapacityResult {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return CalculateSlaCapacitySpec({
      targetRps: this.targetRps,
      maxP95LatencyMs: this.maxP95LatencyMs,
      topologyProfile: this.topologyProfile,
    });
  }

  public countForFilter(key: LivingDocFilterKey): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return FilterLivingDocItems(this.items, key, '').length;
  }

  public metaFor(item: LivingDocItemInput): LivingDocTypeMeta {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return GetLivingDocTypeMeta(item);
  }

  public primitiveTone(tone: LivingDocTypeMeta['tone'] | null | undefined): PrimitiveTone {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    switch (tone) {
      case 'success':
        return 'success';
      case 'warning':
        return 'warning';
      case 'brand':
        return 'info';
      default:
        return 'neutral';
    }
  }

  public plainExcerpt(markdown: string | null | undefined, maxLength = 92): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const plain = StripMarkdownToPlainText(markdown);
    if (!plain) return 'Open artifact workspace.';
    return plain.length > maxLength ? `${plain.slice(0, maxLength).trimEnd()}...` : plain;
  }

  public hasArtifactBinding(doc: LivingDocItemInput | null | undefined): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return Boolean(doc && (doc.isArtifactPost || doc.artifactId));
  }

  private cachedArtifactRequestKey: string | null = null;
  private cachedArtifactRequest: CommunityArtifactViewerRequest | null = null;

  public buildArtifactRequest(doc: LivingDocItemInput): CommunityArtifactViewerRequest {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const key = [
      doc.id,
      doc.title,
      doc.postTypeCode,
      doc.artifactId ?? '',
      doc.pinnedArtifactVersionId ?? '',
      doc.pinnedVersionNumber ?? '',
      doc.artifactModality ?? '',
      doc.collaborationMode ?? '',
      doc.experienceKind ?? '',
      doc.bodyMarkdown ?? '',
    ].join('|');
    if (this.cachedArtifactRequest && this.cachedArtifactRequestKey === key) {
      return this.cachedArtifactRequest;
    }
    const next: CommunityArtifactViewerRequest = {
      postId: doc.id,
      postTitle: doc.title,
      postKind: doc.postTypeCode === 'interactive-experience' ? 'interactive-post' : 'artifact-post',
      artifactId: doc.artifactId ?? null,
      pinnedArtifactVersionId: doc.pinnedArtifactVersionId ?? null,
      pinnedVersionNumber: doc.pinnedVersionNumber ?? null,
      artifactModality: doc.artifactModality ?? null,
      collaborationMode: doc.collaborationMode ?? null,
      experienceKind: doc.experienceKind ?? null,
      fallbackSummaryMarkdown: doc.bodyMarkdown,
    };
    this.cachedArtifactRequestKey = key;
    this.cachedArtifactRequest = next;
    return next;
  }

  public onOpenArtifactDrawer(doc: LivingDocItemInput): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.openArtifactDrawer.emit(this.buildArtifactRequest(doc));
  }

  public setFilter(key: LivingDocFilterKey): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.activeFilter = key;
    this.syncSelectionToVisible();
  }

  public onSearchQueryChange(query: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.searchQuery = query;
    this.syncSelectionToVisible();
  }

  public clearFilters(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.activeFilter = 'all';
    this.searchQuery = '';
    this.syncSelectionToVisible();
  }

  public saveCapacityPreset(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const spec = this.capacitySpec;
    const label = `${this.topologyProfile} (${this.targetRps} RPS @ ${this.maxP95LatencyMs}ms)`;
    this.savedPresets = [
      {
        id: `preset-${this.savedPresets.length + 1}`,
        label,
        detail: spec.headlineSpec,
      },
      ...this.savedPresets.slice(0, 3),
    ];
  }

  public onSelectDoc(docId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.selectDoc.emit(docId);
  }

  public onSaveDoc(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const doc = this.activeDoc;
    if (doc) {
      this.saveDoc.emit({ docId: doc.id, markdown: this.editingDocMarkdown });
    }
  }

  public onSynthesizeDoc(docId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.synthesizeDoc.emit(docId);
  }

  public onSubmitInlineForm(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const doc = this.activeDoc;
    if (doc) {
      this.submitInlineForm.emit(doc.id);
    }
  }

  public onResetMiniApp(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const doc = this.activeDoc;
    if (doc) {
      this.resetMiniApp.emit(doc.id);
    }
  }
}
