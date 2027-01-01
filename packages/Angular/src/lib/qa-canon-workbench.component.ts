import { Component, ChangeDetectionStrategy, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core';
import { MJButtonDirective } from '@memberjunction/ng-ui-components';
import { CommunityButtonPressedDirective } from './community-button-pressed.directive.ts';
import {
  MJBadgeComponent,
  MJCardBodyDirective,
  MJCardComponent,
  MJCardFooterDirective,
  MJCardHeaderDirective,
  MJIconComponent,
  MJRowComponent,
  MJRowContentDirective,
  MJStatTileComponent,
  MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import {
  ComputeQaCanonStats,
  FilterQaCanonItems,
  GetEpistemicBadgeTone,
  ResolveVisibleQaItem,
  SyncQaSelection,
  type QaCanonFilterKey,
  type QaCanonItemInput,
  type QaCanonStats,
} from './community-hub-workbench.ts';
import type { CommunityBadgeTone } from './community-hub-commons.ts';
import { RenderSafeMarkdownHtml, StripMarkdownToPlainText } from './community-markdown.ts';
import { CommunityAttachmentGalleryComponent } from './community-attachment-gallery.component.ts';

export interface QaFilterPillOption {
  key: QaCanonFilterKey;
  label: string;
}

const QA_FILTER_PILLS: ReadonlyArray<QaFilterPillOption> = [
  { key: 'all', label: 'All Entries' },
  { key: 'canon-verified', label: 'Canon Verified' },
  { key: 'novel-insight', label: 'Novel Insight' },
  { key: 'needs-review', label: 'Needs Review' },
];

/**
 * Epistemic Q&A Canon Workbench:
 *   - Hero banner with Canon Verified / Acceptance / Confidence metrics and Ask-a-Question composer toggle
 *   - Epistemic status filter bar and instant search across canon records
 *   - 2-column split with status-coded Q&A index on the left and epistemic inspector + answer composer on the right
 */
@Component({
  standalone: true,
  selector: 'mjc-qa-canon-workbench',
  imports: [
    CommonModule,
    FormsModule,
    MJButtonDirective,
    CommunityButtonPressedDirective,
    MJSurfaceComponent,
    MJCardComponent,
    MJCardHeaderDirective,
    MJCardBodyDirective,
    MJCardFooterDirective,
    MJStatTileComponent,
    MJBadgeComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJIconComponent,
    CommunityAttachmentGalleryComponent,
  ],
  templateUrl: './qa-canon-workbench.component.html',
  styleUrl: './qa-canon-workbench.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QaCanonWorkbenchComponent {
  public readonly filterPills = QA_FILTER_PILLS;

  @Input() public items: ReadonlyArray<QaCanonItemInput> = [];
  @Input() public selectedQaId: string | null = null;
  @Input() public showQuestionComposer = false;
  @Input() public newQuestionTitle = '';
  @Input() public newQuestionBody = '';
  @Input() public newAnswerBody = '';
  @Input() public qaActionMessage: string | null = null;

  @Output() public readonly toggleComposer = new EventEmitter<void>();
  @Output() public readonly newQuestionTitleChange = new EventEmitter<string>();
  @Output() public readonly newQuestionBodyChange = new EventEmitter<string>();
  @Output() public readonly createQuestion = new EventEmitter<void>();
  @Output() public readonly selectQa = new EventEmitter<string>();
  @Output() public readonly gradeAnswer = new EventEmitter<string>();
  @Output() public readonly promoteAnswer = new EventEmitter<string>();
  @Output() public readonly newAnswerBodyChange = new EventEmitter<string>();
  @Output() public readonly submitAnswer = new EventEmitter<{ itemId: string; answerBody: string }>();

  public activeFilter: QaCanonFilterKey = 'all';
  public searchQuery = '';

  public get stats(): QaCanonStats {
    return ComputeQaCanonStats(this.items);
  }

  public get filteredItems(): QaCanonItemInput[] {
    return FilterQaCanonItems(this.items, this.activeFilter, this.searchQuery);
  }

  public get selectedItem(): QaCanonItemInput | null {
    return ResolveVisibleQaItem(this.items, this.selectedQaId, this.activeFilter, this.searchQuery);
  }

  private syncSelectionToVisible(): void {
    const sync = SyncQaSelection({
      items: this.items,
      selectedQaId: this.selectedQaId,
      filterKey: this.activeFilter,
      searchQuery: this.searchQuery,
    });
    if (sync.changed && sync.selectedQaId) {
      this.selectQa.emit(sync.selectedQaId);
    }
  }

  public countForFilter(key: QaCanonFilterKey): number {
    return FilterQaCanonItems(this.items, key, '').length;
  }

  public badgeToneFor(item: QaCanonItemInput): CommunityBadgeTone {
    return GetEpistemicBadgeTone(item.epistemicStatus, item.isAccepted);
  }

  public primitiveTone(tone: CommunityBadgeTone | null | undefined): PrimitiveTone {
    switch (tone) {
      case 'success':
        return 'success';
      case 'warning':
        return 'warning';
      case 'danger':
        return 'error';
      case 'brand':
        return 'info';
      default:
        return 'neutral';
    }
  }

  public confidencePct(item: QaCanonItemInput): number | null {
    if (typeof item.confidenceScore !== 'number' || !Number.isFinite(item.confidenceScore)) {
      return null;
    }
    return Math.round(item.confidenceScore * 100);
  }

  public renderMarkdown(markdown: string | null | undefined): string {
    return RenderSafeMarkdownHtml(markdown);
  }

  public excerptFor(markdown: string | null | undefined): string {
    const plain = StripMarkdownToPlainText(markdown);
    if (!plain) return 'Awaiting verified answer.';
    return plain.length > 110 ? `${plain.slice(0, 110).trimEnd()}...` : plain;
  }

  public setFilter(key: QaCanonFilterKey): void {
    this.activeFilter = key;
    this.syncSelectionToVisible();
  }

  public onSearchQueryChange(query: string): void {
    this.searchQuery = query;
    this.syncSelectionToVisible();
  }

  public clearFilters(): void {
    this.activeFilter = 'all';
    this.searchQuery = '';
    this.syncSelectionToVisible();
  }

  public onToggleComposer(): void {
    this.toggleComposer.emit();
  }

  public onCreateQuestion(): void {
    this.createQuestion.emit();
  }

  public onSelectItem(id: string): void {
    this.selectQa.emit(id);
  }

  public onGradeAnswer(id: string): void {
    this.gradeAnswer.emit(id);
  }

  public onPromoteAnswer(id: string): void {
    this.promoteAnswer.emit(id);
  }

  public onSubmitAnswer(): void {
    const active = this.selectedItem;
    if (active) {
      this.submitAnswer.emit({ itemId: active.id, answerBody: this.newAnswerBody });
    }
  }
}
