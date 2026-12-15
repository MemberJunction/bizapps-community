import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { UUIDsEqual } from '@memberjunction/global';
import { FormsModule } from '@angular/forms';
import {
  AssertValidUUID,
  COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH,
  ClassifyAttachmentKind,
  IsAllowedAttachmentMimeType,
  ValidateAttachmentFileSize,
  type CommunityAttachmentEntryType,
} from '@mj-biz-apps/community-core';
import {
  CreateDraftArtifactAttachment,
  CreateDraftFileAttachment,
  FilterAccessibleArtifacts,
  InferAttachmentMimeType,
  MoveDraftAttachment,
  PICKER_ACCEPTED_FILE_EXTENSIONS,
  PICKER_HELPER_LIBRARY_COPY,
  ReadBrowserFilePreviewUrl,
  RemoveDraftAttachment,
  ToggleDraftAttachmentFeatureInLibrary,
  UpdateDraftArtifactPinnedVersion,
  UpdateDraftAttachmentCaption,
  ValidateDraftAttachmentBatch,
  type CommunityArtifactCatalogState,
  type AccessibleArtifactCatalogItem,
  type DraftCommunityAttachment,
} from './community-attachment-picker.ts';

let nextPickerInstanceId = 0;

/**
 * Standalone OnPush attachment picker for post and reply composers.
 * Supports multi-file media/document upload (button + drag-and-drop), searchable MJ Artifact
 * embedding with optional version pinning, editable captions, up/down sequence reordering,
 * and per-attachment "Feature in Space Library" toggles.
 */
@Component({
  standalone: true,
  selector: 'mjc-attachment-picker',
  imports: [CommonModule, FormsModule],
  templateUrl: './community-attachment-picker.component.html',
  styleUrl: './community-attachment-picker.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityAttachmentPickerComponent {
  private readonly cdr = inject(ChangeDetectorRef);
  public readonly instanceId = ++nextPickerInstanceId;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public readonly acceptedFileExtensions = PICKER_ACCEPTED_FILE_EXTENSIONS;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public readonly helperLibraryCopy = PICKER_HELPER_LIBRARY_COPY;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public readonly maxCaptionLength = COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  @ViewChild('fileInput') private fileInput?: ElementRef<HTMLInputElement>;

  @Input() public spaceId?: string | null;  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
  @Output() public readonly artifactLink = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
  @Input() public drafts: ReadonlyArray<DraftCommunityAttachment> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public catalogState: CommunityArtifactCatalogState = 'idle';  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
  @Output() public readonly catalogRequested = new EventEmitter<void>();  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
  @Input() public accessibleArtifacts: ReadonlyArray<AccessibleArtifactCatalogItem> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public entryType: CommunityAttachmentEntryType = 'post';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public compact = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public disabled = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public pickerLabel = 'Attachments & MJ Artifacts';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  @Output() public readonly draftsChange = new EventEmitter<DraftCommunityAttachment[]>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly validationError = new EventEmitter<string | null>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  public isDragOver = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public isArtifactPopoverOpen = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public artifactSearchQuery = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public localError: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  public get filteredArtifacts(): AccessibleArtifactCatalogItem[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return FilterAccessibleArtifacts(this.accessibleArtifacts, this.artifactSearchQuery);
  }

  public displayTitle(draft: DraftCommunityAttachment): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return draft.kind === 'artifact' ? draft.artifactName : draft.fileName;
  }

  public triggerFilePicker(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.disabled) return;
    this.fileInput?.nativeElement.click();
  }

  public toggleArtifactPopover(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.disabled) return;
    this.isArtifactPopoverOpen = !this.isArtifactPopoverOpen;
    if (this.isArtifactPopoverOpen) this.catalogRequested.emit();
    this.cdr.markForCheck();
  }

  public closeArtifactPopover(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.isArtifactPopoverOpen = false;
    this.cdr.markForCheck();
  }

  public onDragOver(event: DragEvent): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.disabled) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.isDragOver) {
      this.isDragOver = true;
      this.cdr.markForCheck();
    }
  }

  public onDragLeave(event: DragEvent): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    event.preventDefault();
    event.stopPropagation();
    if (this.isDragOver) {
      this.isDragOver = false;
      this.cdr.markForCheck();
    }
  }

  public async onDrop(event: DragEvent): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    if (this.disabled) return;
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      await this.addBrowserFiles(files);
    }
    this.cdr.markForCheck();
  }

  public async onFileInputChange(event: Event): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const input = event.target instanceof HTMLInputElement ? event.target : null;
    if (!input || !input.files || input.files.length === 0) {
      return;
    }
    const files = Array.from(input.files);
    input.value = '';
    await this.addBrowserFiles(files);
  }

  public async addBrowserFiles(fileList: FileList | ReadonlyArray<File>): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const errors: string[] = [];
    const addedDrafts: DraftCommunityAttachment[] = [];
    let nextSequence = this.drafts.length + 1;

    for (const file of files) {
      const trimmedName = file.name.trim();
      if (!trimmedName) {
        errors.push('Attachment file name cannot be empty.');
        continue;
      }
      const resolvedMime = InferAttachmentMimeType(file.type, trimmedName);
      if (!IsAllowedAttachmentMimeType(resolvedMime)) {
        errors.push(
          `File "${trimmedName}" (${resolvedMime || 'unknown type'}) is not an allowed image, video, audio, or document type.`,
        );
        continue;
      }
      const sizeCheck = ValidateAttachmentFileSize(file.size);
      if (!sizeCheck.valid) {
        errors.push(`${trimmedName}: ${sizeCheck.errors.join(' ')}`);
        continue;
      }
      const kind = ClassifyAttachmentKind(resolvedMime, false);
      if (kind === 'artifact') {
        errors.push(`File "${trimmedName}" cannot be classified as a regular file attachment.`);
        continue;
      }

      let durableDataUrl: string;
      try {
        durableDataUrl = await ReadBrowserFilePreviewUrl(file, kind, resolvedMime);
      } catch (readErr) {
        errors.push(
          readErr instanceof Error
            ? readErr.message
            : `Failed to read "${trimmedName}" into a durable attachment payload.`,
        );
        continue;
      }

      const finalized = CreateDraftFileAttachment({
        fileName: trimmedName,
        mimeType: resolvedMime,
        sizeBytes: file.size,
        url: durableDataUrl,
        entryType: this.entryType,
        sequence: nextSequence,
      });
      if (finalized.error || !finalized.draft) {
        errors.push(finalized.error ?? `Unable to attach "${trimmedName}".`);
        continue;
      }

      addedDrafts.push(finalized.draft);
      nextSequence += 1;
    }

    if (addedDrafts.length > 0) {
      const batchCheck = ValidateDraftAttachmentBatch(this.drafts, addedDrafts);
      if (!batchCheck.valid) {
        errors.push(...batchCheck.errors);
      } else {
        this.draftsChange.emit([...this.drafts, ...addedDrafts]);
      }
    }

    this.setLocalError(errors.length > 0 ? errors.join(' ') : null);
    this.cdr.markForCheck();
  }

  public filedElsewhere(artifact: AccessibleArtifactCatalogItem): boolean {  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
    return Boolean(artifact.filing && this.spaceId && !UUIDsEqual(artifact.filing.SpaceID, this.spaceId));
  }

  public insertLink(artifact: AccessibleArtifactCatalogItem): void {  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
    if (this.disabled) return;
    const id = AssertValidUUID(artifact.artifactId, 'artifactId');
    const href = new URL(`resource/artifact/${id}`, document.baseURI);
    this.artifactLink.emit(`\n\n[Open MJ Doc](${href.href})`);
    this.artifactSearchQuery = '';
    this.closeArtifactPopover();
  }

  public attachArtifact(artifact: AccessibleArtifactCatalogItem): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.disabled) return;
    const created = CreateDraftArtifactAttachment({
      artifact,
      entryType: this.entryType,
      sequence: this.drafts.length + 1,
    });
    if (created.error || !created.draft) {
      this.setLocalError(created.error ?? `Unable to attach artifact "${artifact.name}".`);
      this.cdr.markForCheck();
      return;
    }

    const batchCheck = ValidateDraftAttachmentBatch(this.drafts, [created.draft]);
    if (!batchCheck.valid) {
      this.setLocalError(batchCheck.errors.join(' '));
      this.cdr.markForCheck();
      return;
    }

    this.setLocalError(null);
    this.draftsChange.emit([...this.drafts, created.draft]);
    this.isArtifactPopoverOpen = false;
    this.artifactSearchQuery = '';
    this.cdr.markForCheck();
  }

  public moveDraft(draftId: string, direction: 'up' | 'down'): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.disabled) return;
    const next = MoveDraftAttachment(this.drafts, draftId, direction);
    this.draftsChange.emit(next);
    this.cdr.markForCheck();
  }

  public removeDraft(draftId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.disabled) return;
    const next = RemoveDraftAttachment(this.drafts, draftId);
    this.setLocalError(null);
    this.draftsChange.emit(next);
    this.cdr.markForCheck();
  }

  public onCaptionChange(draftId: string, caption: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const result = UpdateDraftAttachmentCaption(this.drafts, draftId, caption);
    this.setLocalError(result.error);
    this.draftsChange.emit(result.drafts);
    this.cdr.markForCheck();
  }

  public onToggleFeatureInLibrary(draftId: string, event: Event): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const checked = event.target instanceof HTMLInputElement ? event.target.checked : undefined;
    const next = ToggleDraftAttachmentFeatureInLibrary(this.drafts, draftId, checked);
    this.draftsChange.emit(next);
    this.cdr.markForCheck();
  }

  public onPinnedVersionChange(draftId: string, selectedValue: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const pinnedVersionId = selectedValue.trim() ? selectedValue.trim() : null;
    const next = UpdateDraftArtifactPinnedVersion(this.drafts, draftId, pinnedVersionId);
    this.draftsChange.emit(next);
    this.cdr.markForCheck();
  }

  private setLocalError(message: string | null): void {
    this.localError = message;
    this.validationError.emit(message);
  }
}
