import { UUIDsEqual } from '@memberjunction/global';
import {
  COMMUNITY_ATTACHMENT_MAX_AGGREGATE_BYTES_PER_POST,
  COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH,
  COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
  COMMUNITY_ATTACHMENT_MAX_FILE_BYTES,
  ClassifyAttachmentKind,
  IsAllowedAttachmentMimeType,
  NormalizeAttachmentMimeType,
  ResolveAttachmentSpaceItemFolder,
  ResolveDefaultFeatureInLibrary,
  SanitizePersistedAttachmentUrl,
  ValidateAttachmentBatchLimits,
  ValidateCommunityAttachmentInput,
  type CommunityArtifactAttachmentItem,
  type CommunityAttachmentEntryType,
  type CommunityAttachmentItem,
  type CommunityFileAttachmentItem,
  type CommunityVisibilityBand,
} from '@mj-biz-apps/community-core';
import { FormatAttachmentBytes, ResolveArtifactIconClass, ResolveFileAttachmentMeta } from './community-attachment-gallery.ts';
import type {
  AccessibleArtifactCatalogItem,
  DraftArtifactAttachment,
  DraftCommunityAttachment,
  DraftFileAttachment,
} from './community-attachment-picker.types.ts';
import type { AskShareEntryType } from './community-shared.types.ts';

const EXTENSION_MIME_MAP: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  json: 'application/json',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};

/**
 * Maps a composer surface and Ask/Share entry type into the semantic `CommunityAttachmentEntryType`
 * consumed by `ResolveDefaultFeatureInLibrary(kind, entryType)`.
 */
export function ResolveComposerAttachmentEntryType(
  surface: 'post' | 'reply',
  askShareEntryType?: AskShareEntryType | null,
): CommunityAttachmentEntryType {
  if (surface === 'reply') {
    return 'reply';
  }
  if (askShareEntryType === 'Playbook Note') {
    return 'playbook';
  }
  return 'post';
}

/**
 * Resolves a normalized MIME type from a browser file's declared `mimeType` or file extension fallback.
 */
export function InferAttachmentMimeType(mimeType: string | null | undefined, fileName: string): string {
  const normalized = NormalizeAttachmentMimeType(mimeType);
  if (normalized) {
    return normalized;
  }
  const lower = fileName.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx >= 0 && dotIdx < lower.length - 1) {
    const ext = lower.slice(dotIdx + 1);
    return EXTENSION_MIME_MAP[ext] ?? '';
  }
  return '';
}

/**
 * Normalizes `sequence` values sequentially (`1, 2, ..., N`) after reordering or deletion.
 */
export function ReindexDraftAttachments(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
): DraftCommunityAttachment[] {
  return drafts.map((draft, index) => ({
    ...draft,
    sequence: index + 1,
  }));
}

/**
 * Creates a validated `DraftFileAttachment` from file metadata and preview URL.
 */
export function CreateDraftFileAttachment(params: {
  fileName: string;
  mimeType: string | null | undefined;
  sizeBytes: number;
  url: string;
  entryType?: CommunityAttachmentEntryType | null;
  sequence: number;
  durationSeconds?: number | null;
  fileId?: string | null;
  artifactId?: string | null;
  artifactVersionId?: string | null;
  existingSpaceItemId?: string | null;
  caption?: string;
}): { draft?: DraftFileAttachment; error?: string } {
  const trimmedName = params.fileName.trim();
  if (!trimmedName) {
    return { error: 'Attachment file name cannot be empty.' };
  }

  const resolvedMime = InferAttachmentMimeType(params.mimeType, trimmedName);
  if (!IsAllowedAttachmentMimeType(resolvedMime)) {
    return {
      error: `File "${trimmedName}" (${resolvedMime || 'unknown type'}) is not an allowed image, video, audio, or document type.`,
    };
  }

  const kind = ClassifyAttachmentKind(resolvedMime, false);
  if (kind === 'artifact') {
    return { error: `File "${trimmedName}" cannot be classified as a regular file attachment.` };
  }

  const validation = ValidateCommunityAttachmentInput({
    kind,
    fileName: trimmedName,
    mimeType: resolvedMime,
    sizeBytes: params.sizeBytes,
    url: params.url,
    caption: params.caption ?? null,
  });
  if (!validation.valid) {
    return { error: `${trimmedName}: ${validation.errors.join(' ')}` };
  }

  const safeUrl = SanitizePersistedAttachmentUrl(params.url, kind);
  if (!safeUrl) {
    return { error: `${trimmedName}: Attachment URL must be a durable safe data: or http(s): URL (blob: and placeholder URLs are not permitted).` };
  }

  const featureInLibrary = ResolveDefaultFeatureInLibrary(kind, params.entryType ?? 'post');
  const folder = ResolveAttachmentSpaceItemFolder(featureInLibrary);
  const meta = ResolveFileAttachmentMeta(resolvedMime, trimmedName);

  return {
    draft: {
      draftId: `draft-file-${crypto.randomUUID()}`,
      kind,
      fileName: trimmedName,
      mimeType: validation.normalizedMimeType ?? resolvedMime,
      sizeBytes: params.sizeBytes,
      url: safeUrl,
      previewUrl: kind === 'image' ? safeUrl : null,
      durationSeconds: params.durationSeconds ?? null,
      fileId: params.fileId ?? null,
      artifactId: params.artifactId ?? null,
      artifactVersionId: params.artifactVersionId ?? null,
      existingSpaceItemId: params.existingSpaceItemId ?? null,
      caption: params.caption?.trim() ?? '',
      sequence: params.sequence,
      featureInLibrary,
      featureInLibraryOverridden: false,
      folder,
      formattedSize: FormatAttachmentBytes(params.sizeBytes),
      iconClass: kind === 'image' ? 'fa-solid fa-image' : kind === 'video' ? 'fa-solid fa-film' : kind === 'audio' ? 'fa-solid fa-headphones' : meta.iconClass,
      typeLabel: kind === 'image' ? 'Image' : kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : meta.typeLabel,
    },
  };
}

/**
 * Creates a validated `DraftArtifactAttachment` from an accessible `MJ: Artifacts` catalog entry.
 */
export function CreateDraftArtifactAttachment(params: {
  artifact: AccessibleArtifactCatalogItem;
  pinnedVersionId?: string | null;
  entryType?: CommunityAttachmentEntryType | null;
  sequence: number;
  caption?: string;
}): { draft?: DraftArtifactAttachment; error?: string } {
  const validation = ValidateCommunityAttachmentInput({
    kind: 'artifact',
    artifactId: params.artifact.artifactId,
    artifactName: params.artifact.name,
    caption: params.caption ?? null,
  });
  if (!validation.valid) {
    return { error: validation.errors.join(' ') };
  }

  const matchedPinned = params.pinnedVersionId
    ? params.artifact.versions.find((v) => UUIDsEqual(v.versionId, params.pinnedVersionId!)) ?? null
    : null;

  const featureInLibrary = ResolveDefaultFeatureInLibrary('artifact', params.entryType ?? 'post');
  const folder = ResolveAttachmentSpaceItemFolder(featureInLibrary);

  return {
    draft: {
      draftId: `draft-art-${crypto.randomUUID()}`,
      kind: 'artifact',
      artifactId: params.artifact.artifactId,
      artifactName: params.artifact.name,
      artifactTypeName: params.artifact.typeName || 'Artifact',
      iconClass: params.artifact.iconClass || ResolveArtifactIconClass(params.artifact.typeName),
      latestVersionId: params.artifact.latestVersionId,
      latestVersionNumber: params.artifact.latestVersionNumber,
      pinnedVersionId: matchedPinned ? matchedPinned.versionId : null,
      pinnedVersionNumber: matchedPinned ? matchedPinned.versionNumber : null,
      availableVersions: [...params.artifact.versions],
      previewContent: matchedPinned ? matchedPinned.previewContent : params.artifact.previewContent,
      contentType: matchedPinned ? matchedPinned.contentType : params.artifact.contentType,
      caption: params.caption?.trim() ?? '',
      sequence: params.sequence,
      featureInLibrary,
      featureInLibraryOverridden: false,
      folder,
    },
  };
}

/**
 * Validates adding incoming draft attachments against per-post count and aggregate byte ceilings.
 */
export function ValidateDraftAttachmentBatch(
  existing: ReadonlyArray<DraftCommunityAttachment>,
  incoming: ReadonlyArray<DraftCommunityAttachment>,
): { valid: boolean; errors: string[] } {
  const combined = [...existing, ...incoming];
  const entries = combined.map((item) => ({
    sizeBytes: item.kind === 'artifact' ? null : item.sizeBytes,
  }));
  const res = ValidateAttachmentBatchLimits(entries, {
    maxFileBytes: COMMUNITY_ATTACHMENT_MAX_FILE_BYTES,
    maxCountPerPost: COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
    maxAggregateBytesPerPost: COMMUNITY_ATTACHMENT_MAX_AGGREGATE_BYTES_PER_POST,
  });
  return { valid: res.valid, errors: res.errors };
}

/**
 * Moves a draft attachment up or down by one slot and normalizes `sequence` (`1..N`).
 */
export function MoveDraftAttachment(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
  draftId: string,
  direction: 'up' | 'down',
): DraftCommunityAttachment[] {
  const idx = drafts.findIndex((d) => d.draftId === draftId);
  if (idx < 0) {
    return [...drafts];
  }
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= drafts.length) {
    return [...drafts];
  }
  const next = [...drafts];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return ReindexDraftAttachments(next);
}

/**
 * Removes a draft attachment by `draftId` and normalizes remaining `sequence` numbers.
 */
export function RemoveDraftAttachment(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
  draftId: string,
): DraftCommunityAttachment[] {
  const filtered = drafts.filter((d) => d.draftId !== draftId);
  return ReindexDraftAttachments(filtered);
}

/**
 * Updates a draft attachment's editable caption and returns any caption-length validation error.
 */
export function UpdateDraftAttachmentCaption(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
  draftId: string,
  caption: string,
): { drafts: DraftCommunityAttachment[]; error: string | null } {
  const error =
    caption.length > COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH
      ? `Caption exceeds maximum length of ${COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH} characters.`
      : null;
  const updated = drafts.map((d) => (d.draftId === draftId ? { ...d, caption } : d));
  return { drafts: updated, error };
}

/**
 * Toggles or sets `featureInLibrary` on a draft attachment and updates its target `SpaceItem.Folder`.
 */
export function ToggleDraftAttachmentFeatureInLibrary(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
  draftId: string,
  nextValue?: boolean,
): DraftCommunityAttachment[] {
  return drafts.map((d) => {
    if (d.draftId !== draftId) return d;
    const nextFeature = nextValue !== undefined ? nextValue : !d.featureInLibrary;
    return {
      ...d,
      featureInLibrary: nextFeature,
      featureInLibraryOverridden: true,
      folder: ResolveAttachmentSpaceItemFolder(nextFeature),
    };
  });
}

/**
 * Re-applies `ResolveDefaultFeatureInLibrary(kind, entryType)` to attachments whose toggle
 * has not been manually overridden by the author (e.g., switching post type to `Playbook Note`).
 */
export function SyncDraftsForEntryTypeChange(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
  entryType: CommunityAttachmentEntryType,
): DraftCommunityAttachment[] {
  return drafts.map((d) => {
    if (d.featureInLibraryOverridden) {
      return d;
    }
    const nextFeature = ResolveDefaultFeatureInLibrary(d.kind, entryType);
    return {
      ...d,
      featureInLibrary: nextFeature,
      folder: ResolveAttachmentSpaceItemFolder(nextFeature),
    };
  });
}

/**
 * Updates an attached MJ Artifact's optional pinned version (`null` reverts to latest version).
 */
export function UpdateDraftArtifactPinnedVersion(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
  draftId: string,
  pinnedVersionId: string | null,
): DraftCommunityAttachment[] {
  return drafts.map((d) => {
    if (d.draftId !== draftId || d.kind !== 'artifact') {
      return d;
    }
    const matched = pinnedVersionId
      ? d.availableVersions.find((v) => UUIDsEqual(v.versionId, pinnedVersionId)) ?? null
      : null;
    const latest = d.availableVersions[0] ?? null;
    return {
      ...d,
      pinnedVersionId: matched ? matched.versionId : null,
      pinnedVersionNumber: matched ? matched.versionNumber : null,
      previewContent: matched ? matched.previewContent : latest?.previewContent ?? d.previewContent,
      contentType: matched ? matched.contentType : latest?.contentType ?? d.contentType,
    };
  });
}

/**
 * Filters accessible `MJ: Artifacts` by name or type name for the searchable Artifact Picker popover.
 */
export function FilterAccessibleArtifacts(
  catalog: ReadonlyArray<AccessibleArtifactCatalogItem>,
  query: string,
): AccessibleArtifactCatalogItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...catalog];
  }
  return catalog.filter((item) => {
    const hay = `${item.name} ${item.typeName}`.toLowerCase();
    return hay.includes(q);
  });
}

/**
 * Validates every draft attachment prior to post/reply submission so invalid drafts fail visibly.
 */
export function ValidateDraftAttachmentsForSubmit(
  drafts: ReadonlyArray<DraftCommunityAttachment>,
): { valid: boolean; errors: string[] } {
  if (drafts.length === 0) {
    return { valid: true, errors: [] };
  }

  const batchResult = ValidateDraftAttachmentBatch([], drafts);
  const errors: string[] = [...batchResult.errors];

  for (let i = 0; i < drafts.length; i += 1) {
    const draft = drafts[i];
    if (draft.kind === 'artifact') {
      const res = ValidateCommunityAttachmentInput({
        kind: 'artifact',
        artifactId: draft.artifactId,
        artifactName: draft.artifactName,
        caption: draft.caption || null,
      });
      if (!res.valid) {
        errors.push(...res.errors.map((e) => `${draft.artifactName}: ${e}`));
      }
    } else {
      if (!draft.url || !SanitizePersistedAttachmentUrl(draft.url, draft.kind)) {
        errors.push(
          `${draft.fileName}: Attachment URL must be a durable safe data: or http(s): payload (temporary blob: or placeholder URLs cannot be persisted).`,
        );
      }
      const res = ValidateCommunityAttachmentInput({
        kind: draft.kind,
        fileName: draft.fileName,
        mimeType: draft.mimeType,
        sizeBytes: draft.sizeBytes,
        url: draft.url,
        caption: draft.caption || null,
      });
      if (!res.valid) {
        errors.push(...res.errors.map((e) => `${draft.fileName}: ${e}`));
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Converts draft attachments into renderable `CommunityAttachmentItem[]` for immediate UI state
 * and offline demo mode persistence.
 */
export function ConvertDraftsToCommunityAttachments(params: {
  drafts: ReadonlyArray<DraftCommunityAttachment>;
  spaceId: string;
  postId: string;
  authorUserId?: string | null;
  authorName?: string | null;
  band?: CommunityVisibilityBand;
}): CommunityAttachmentItem[] {
  const band = params.band ?? 'Shared';
  return ReindexDraftAttachments(params.drafts).map((draft): CommunityAttachmentItem => {
    const caption = draft.caption.trim() ? draft.caption.trim() : null;
    if (draft.kind === 'artifact') {
      const effectiveVersionNumber = draft.pinnedVersionNumber ?? draft.latestVersionNumber;
      const effectiveVersionId = draft.pinnedVersionId ?? draft.latestVersionId;
      const artifactItem: CommunityArtifactAttachmentItem = {
        id: draft.draftId,
        kind: 'artifact',
        spaceId: params.spaceId,
        postId: params.postId,
        artifactId: draft.artifactId,
        artifactVersionId: effectiveVersionId,
        artifactTypeName: draft.artifactTypeName,
        artifactName: draft.artifactName,
        previewContent: draft.previewContent,
        contentType: draft.contentType,
        versionNumber: effectiveVersionNumber,
        modality: 'Document',
        collaborationMode: 'Suggest',
        showInlinePreview: true,
        caption,
        sequence: draft.sequence,
        featureInLibrary: draft.featureInLibrary,
        folder: ResolveAttachmentSpaceItemFolder(draft.featureInLibrary),
        band,
        authorUserId: params.authorUserId ?? null,
        authorName: params.authorName ?? null,
      };
      return artifactItem;
    }

    const fileItem: CommunityFileAttachmentItem = {
      id: draft.draftId,
      kind: draft.kind,
      spaceId: params.spaceId,
      postId: params.postId,
      fileId: draft.fileId ?? null,
      artifactId: draft.artifactId ?? null,
      artifactVersionId: draft.artifactVersionId ?? null,
      fileName: draft.fileName,
      mimeType: draft.mimeType,
      sizeBytes: draft.sizeBytes,
      url: draft.url,
      durationSeconds: draft.durationSeconds ?? null,
      caption,
      sequence: draft.sequence,
      featureInLibrary: draft.featureInLibrary,
      folder: ResolveAttachmentSpaceItemFolder(draft.featureInLibrary),
      band,
      authorUserId: params.authorUserId ?? null,
      authorName: params.authorName ?? null,
    };
    return fileItem;
  });
}
