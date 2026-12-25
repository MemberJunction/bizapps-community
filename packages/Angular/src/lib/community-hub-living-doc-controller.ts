import type { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import {
  buildMiniAppSrcdoc,
  type CommunityHubLivingDocItem,
} from './community-hub-models.ts';
import { saveCoAuthoringDocumentViaProvider } from './community-hub-qa-ideation.ts';

export interface LivingDocHostContext {
  sanitizer: DomSanitizer;
  onItemsChanged: () => void;
  markForCheck: () => void;
}

export class LivingDocController {
  public items: CommunityHubLivingDocItem[] = [];
  public selectedId: string | null = null;
  public editingMarkdown = '';
  public actionMessage: string | null = null;
  public formRespondentName = '';
  public formConfidenceRating = 'High';
  public formComments = '';
  public formSubmissionCount = 0;
  public formSubmittedMessage: string | null = null;
  public sandboxedMiniAppSrcdoc: SafeHtml | null = null;

  private miniAppResetNonce = 0;
  private readonly host: LivingDocHostContext;

  constructor(host: LivingDocHostContext) {
    this.host = host;
  }

  public get selectedDoc(): CommunityHubLivingDocItem | null {
    return this.items.find((d) => d.id === this.selectedId) ?? this.items[0] ?? null;
  }

  public resetTransient(): void {
    this.actionMessage = null;
    this.formSubmittedMessage = null;
  }

  public clear(): void {
    this.items = [];
  }

  public syncSelection(): void {
    if (this.items.length === 0) {
      this.selectedId = null;
      this.editingMarkdown = '';
      this.sandboxedMiniAppSrcdoc = null;
    } else if (!this.items.some((d) => d.id === this.selectedId)) {
      this.selectDoc(this.items[0].id);
    }
  }

  public selectDoc(docId: string): void {
    this.selectedId = docId;
    const doc = this.items.find((d) => d.id === docId) ?? null;
    this.editingMarkdown = doc?.bodyMarkdown ?? '';
    this.actionMessage = null;
    this.formSubmittedMessage = null;
    this.sandboxedMiniAppSrcdoc =
      doc?.postTypeCode === 'interactive-experience'
        ? this.host.sanitizer.bypassSecurityTrustHtml(
            buildMiniAppSrcdoc(doc.title, doc.experienceKind ?? 'Interactive'),
          )
        : null;
    this.host.markForCheck();
  }

  public async saveDocument(targetDocId?: string, markdownOverride?: string): Promise<void> {
    const doc =
      (targetDocId ? this.items.find((d) => d.id === targetDocId) : null) ?? this.selectedDoc;
    if (!doc) {
      return;
    }
    if (targetDocId && this.selectedId !== targetDocId) {
      this.selectedId = targetDocId;
    }
    const markdownToSave = markdownOverride ?? this.editingMarkdown;
    this.editingMarkdown = markdownToSave;
    const outcome = await saveCoAuthoringDocumentViaProvider(doc, markdownToSave);
    if (outcome.success) {
      this.items = this.items.map((i) =>
        i.id === doc.id ? { ...i, bodyMarkdown: markdownToSave } : i,
      );
      this.host.onItemsChanged();
    }
    this.actionMessage = outcome.message;
    this.host.markForCheck();
  }

  public submitInlineForm(targetDocId?: string): void {
    const doc =
      (targetDocId ? this.items.find((d) => d.id === targetDocId) : null) ?? this.selectedDoc;
    if (!doc) {
      return;
    }
    if (targetDocId && this.selectedId !== targetDocId) {
      this.selectedId = targetDocId;
    }
    this.formSubmissionCount += 1;
    this.formSubmittedMessage =
      `Recorded submission #${this.formSubmissionCount} for "${doc.title}"` +
      ` (Confidence: ${this.formConfidenceRating}).`;
    this.formComments = '';
    this.host.markForCheck();
  }

  public resetMiniApp(targetDocId?: string): void {
    const doc =
      (targetDocId ? this.items.find((d) => d.id === targetDocId) : null) ?? this.selectedDoc;
    if (!doc || doc.postTypeCode !== 'interactive-experience') {
      return;
    }
    if (targetDocId && this.selectedId !== targetDocId) {
      this.selectedId = targetDocId;
    }
    this.miniAppResetNonce += 1;
    this.sandboxedMiniAppSrcdoc = this.host.sanitizer.bypassSecurityTrustHtml(
      buildMiniAppSrcdoc(`${doc.title} #${this.miniAppResetNonce}`, doc.experienceKind ?? 'Interactive'),
    );
    this.host.markForCheck();
  }
}
