import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import {
  AssertValidUUID,
  COMMUNITY_ATTACHMENT_MAX_AGGREGATE_BYTES_PER_POST,
  COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
  COMMUNITY_ATTACHMENT_MAX_FILE_BYTES,
  CommunityRules,
  IsTemporaryOrPlaceholderAttachmentUrl,
  NormalizeAttachmentMimeType,
  ResolveAttachmentSpaceItemFolder,
  ResolveDefaultFeatureInLibrary,
  SanitizePersistedAttachmentUrl,
  ValidateAttachmentBatchLimits,
  ValidateAuthoritativeArtifactVersionRecord,
  ValidateAuthoritativeFileRecord,
  ValidateCommunityAttachmentInput,
  type CommunityAttachmentEntryType,
} from '@mj-biz-apps/community-core';
import {
  MJ_ARTIFACT_VERSIONS_ENTITY,
  MJ_ARTIFACTS_ENTITY,
  MJ_FILES_ENTITY,
  resolveArtifactTypeIdForKind,
  resolveEntityId,
  type AuthorizedForumContext,
  type ForumPostRow,
  type ForumRow,
  type MJArtifactRow,
  type MJArtifactVersionRow,
  type MJFileRow,
  type PersistCommunityAttachmentInput,
  type PreparedAttachment,
  type SpaceAccessResolution,
} from './attachments-types.ts';

export interface ValidateAndPrepareAttachmentsParams {
  attachments: ReadonlyArray<PersistCommunityAttachmentInput>;
  post: ForumPostRow;
  forum: ForumRow;
  spaceAccess: SpaceAccessResolution;
  forumContext: AuthorizedForumContext;
  entryType: CommunityAttachmentEntryType;
  existingCount: number;
  existingSizeEntries: ReadonlyArray<{ sizeBytes?: number | null }>;
  allowBandPromotion: boolean;
  md: Metadata;
  contextUser: UserInfo;
}

/**
 * Validates every incoming attachment against `contextUser`-scoped authoritative records
 * (`MJ: Artifacts`, `MJ: Artifact Versions`, `MJ: Files`), resolves target entities and
 * library routing, and enforces combined count + aggregate byte limits before any mutation occurs.
 */
export async function validateAndPrepareAttachments(
  params: ValidateAndPrepareAttachmentsParams,
): Promise<PreparedAttachment[]> {
  const rv = new RunView();
  const resolvedBand = CommunityRules.ResolvePostVisibilityBand({
    forumVisibilityBand: params.forum.VisibilityBand,
    requestedBand: params.post.VisibilityBand,
    authorCanSeeTeamBand: params.spaceAccess.canSeeTeamBand,
  });

  const artifactsEntityId = await resolveEntityId(params.md, MJ_ARTIFACTS_ENTITY, params.contextUser);
  const filesEntityId = await resolveEntityId(params.md, MJ_FILES_ENTITY, params.contextUser);

  const prepared: PreparedAttachment[] = [];

  for (let idx = 0; idx < params.attachments.length; idx += 1) {
    const raw = params.attachments[idx];
    const existingSpaceItemId = raw.existingSpaceItemId
      ? AssertValidUUID(raw.existingSpaceItemId, `attachments[${idx}].existingSpaceItemId`)
      : null;
    const sequence = raw.sequence ?? params.existingCount + idx;
    const caption = raw.caption?.trim() ? raw.caption.trim() : null;

    if (raw.kind === 'artifact') {
      const validArtifactId = AssertValidUUID(raw.artifactId, `attachments[${idx}].artifactId`);
      const artifactRes = await rv.RunView<MJArtifactRow>(
        {
          EntityName: MJ_ARTIFACTS_ENTITY,
          ExtraFilter: `ID = '${validArtifactId}'`,
          Fields: ['ID', 'Name', 'TypeID', 'Type'],
          ResultType: 'simple',
          MaxRows: 1,
        },
        params.contextUser,
      );
      if (!artifactRes?.Success || !artifactRes.Results?.[0]) {
        throw new Error(`Artifact ${validArtifactId} was not found or caller lacks read access.`);
      }
      const artifactRow = artifactRes.Results[0];

      let versionRow: MJArtifactVersionRow | null = null;
      if (raw.artifactVersionId) {
        const validVersionId = AssertValidUUID(raw.artifactVersionId, `attachments[${idx}].artifactVersionId`);
        const verRes = await rv.RunView<MJArtifactVersionRow>(
          {
            EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
            ExtraFilter: `ID = '${validVersionId}' AND ArtifactID = '${validArtifactId}'`,
            Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
            ResultType: 'simple',
            MaxRows: 1,
          },
          params.contextUser,
        );
        if (!verRes?.Success || !verRes.Results?.[0]) {
          throw new Error(`Artifact Version ${validVersionId} for Artifact ${validArtifactId} was not found or access is denied.`);
        }
        versionRow = verRes.Results[0];
      } else {
        const latestRes = await rv.RunView<MJArtifactVersionRow>(
          {
            EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
            ExtraFilter: `ArtifactID = '${validArtifactId}'`,
            Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
            OrderBy: 'VersionNumber DESC',
            ResultType: 'simple',
            MaxRows: 1,
          },
          params.contextUser,
        );
        if (!latestRes?.Success) {
          throw new Error(`Unable to verify versions for Artifact ${validArtifactId}: ${latestRes?.ErrorMessage ?? 'query failed'}.`);
        }
        if (latestRes.Results?.[0]) {
          versionRow = latestRes.Results[0];
        }
      }

      if (!versionRow) {
        throw new Error(
          `attachments[${idx}]: Artifact ${validArtifactId} has no published Artifact Version to resolve authoritative size and content.`,
        );
      }

      let linkedFileForArt: MJFileRow | null = null;
      if (versionRow.FileID) {
        const validVerFileId = AssertValidUUID(versionRow.FileID, 'versionRow.FileID');
        const linkedFileRes = await rv.RunView<MJFileRow>(
          {
            EntityName: MJ_FILES_ENTITY,
            ExtraFilter: `ID = '${validVerFileId}'`,
            ResultType: 'simple',
            MaxRows: 1,
          },
          params.contextUser,
        );
        if (!linkedFileRes?.Success || !linkedFileRes.Results?.[0]) {
          throw new Error(`File ${validVerFileId} for Artifact Version ${versionRow.ID} was not found or access is denied.`);
        }
        linkedFileForArt = linkedFileRes.Results[0];
      }
      const verCheck = ValidateAuthoritativeArtifactVersionRecord(versionRow, {
        targetEntityName: 'MJ: Artifacts',
        targetRecordUuid: validArtifactId,
        expectedKind: 'artifact',
        linkedFileRow: linkedFileForArt,
      });
      if (!verCheck.valid || typeof verCheck.sizeBytes !== 'number' || verCheck.sizeBytes <= 0) {
        throw new Error(`attachments[${idx}]: ${verCheck.error ?? 'Artifact Version lacks a valid positive authoritative byte size.'}`);
      }
      const artifactSizeBytes = verCheck.sizeBytes;

      const artifactName = raw.artifactName?.trim() || artifactRow.Name;
      const validation = ValidateCommunityAttachmentInput({
        kind: 'artifact',
        artifactId: validArtifactId,
        artifactName,
        caption,
      });
      if (!validation.valid) {
        throw new Error(`attachments[${idx}]: ${validation.errors.join(' ')}`);
      }

      const featureInLibrary =
        raw.featureInLibrary ?? ResolveDefaultFeatureInLibrary('artifact', params.entryType);
      const folder = ResolveAttachmentSpaceItemFolder(featureInLibrary);

      prepared.push({
        kind: 'artifact',
        artifactId: validArtifactId,
        artifactVersionId: versionRow.ID,
        artifactName,
        artifactTypeName: raw.artifactTypeName?.trim() || artifactRow.Type?.trim() || 'Artifact',
        previewContent: versionRow.Content ?? null,
        contentType: verCheck.mimeType ?? versionRow.MimeType ?? null,
        versionNumber: versionRow.VersionNumber ?? null,
        sizeBytes: artifactSizeBytes,
        targetEntityId: artifactsEntityId,
        targetRecordId: validArtifactId,
        existingSpaceItemId,
        folder,
        featureInLibrary,
        band: resolvedBand,
        caption,
        sequence,
        linkAsForumArtifactPost: Boolean(raw.linkAsForumArtifactPost),
        modality: raw.modality ?? 'Document',
        collaborationMode: raw.collaborationMode ?? 'Suggest',
        showInlinePreview: raw.showInlinePreview ?? true,
      });
    } else {
      if (IsTemporaryOrPlaceholderAttachmentUrl(raw.url)) {
        throw new Error(
          `attachments[${idx}]: Temporary or placeholder URLs (blob:/attachments.local) cannot be persisted.`,
        );
      }
      if (IsTemporaryOrPlaceholderAttachmentUrl(raw.posterUrl)) {
        throw new Error(
          `attachments[${idx}]: Temporary or placeholder poster URLs (blob:/attachments.local) cannot be persisted.`,
        );
      }
      const validation = ValidateCommunityAttachmentInput({
        kind: raw.kind,
        fileName: raw.fileName,
        mimeType: raw.mimeType,
        sizeBytes: raw.sizeBytes,
        url: raw.url ?? null,
        posterUrl: raw.posterUrl ?? null,
        caption,
      });
      if (!validation.valid) {
        throw new Error(`attachments[${idx}]: ${validation.errors.join(' ')}`);
      }

      const validFileId = raw.fileId
        ? AssertValidUUID(raw.fileId, `attachments[${idx}].fileId`)
        : null;
      let fileRow: MJFileRow | null = null;
      if (validFileId) {
        const fileRes = await rv.RunView<MJFileRow>(
          {
            EntityName: MJ_FILES_ENTITY,
            ExtraFilter: `ID = '${validFileId}'`,
            ResultType: 'simple',
            MaxRows: 1,
          },
          params.contextUser,
        );
        if (!fileRes?.Success || !fileRes.Results?.[0]) {
          throw new Error(`File ${validFileId} was not found or caller lacks read access.`);
        }
        fileRow = fileRes.Results[0];
      }

      const validArtifactVersionId = raw.artifactVersionId
        ? AssertValidUUID(raw.artifactVersionId, `attachments[${idx}].artifactVersionId`)
        : null;

      let effectiveFileName = raw.fileName.trim();
      let effectiveMimeType = validation.normalizedMimeType ?? NormalizeAttachmentMimeType(raw.mimeType);
      let effectiveSizeBytes = raw.sizeBytes;
      let effectiveUrl = validation.sanitizedUrl ?? '';
      let resolvedArtifactId: string | null = null;
      let resolvedArtifactTypeId: string | null = null;
      let needsCreateArtifact = false;

      if (validArtifactVersionId) {
        const verRes = await rv.RunView<MJArtifactVersionRow>(
          {
            EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
            ExtraFilter: `ID = '${validArtifactVersionId}'`,
            Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
            ResultType: 'simple',
            MaxRows: 1,
          },
          params.contextUser,
        );
        if (!verRes?.Success || !verRes.Results?.[0]) {
          throw new Error(
            `Artifact Version ${validArtifactVersionId} was not found or caller lacks read access.`,
          );
        }
        const versionRow = verRes.Results[0];

        const parentArtRes = await rv.RunView<MJArtifactRow>(
          {
            EntityName: MJ_ARTIFACTS_ENTITY,
            ExtraFilter: `ID = '${AssertValidUUID(versionRow.ArtifactID, 'versionRow.ArtifactID')}'`,
            Fields: ['ID', 'Name', 'TypeID', 'Type'],
            ResultType: 'simple',
            MaxRows: 1,
          },
          params.contextUser,
        );
        if (!parentArtRes?.Success || !parentArtRes.Results?.[0]) {
          throw new Error(
            `Parent Artifact ${versionRow.ArtifactID} for Artifact Version ${validArtifactVersionId} was not found or caller lacks read access.`,
          );
        }
        resolvedArtifactId = parentArtRes.Results[0].ID;

        if (versionRow.FileID && !fileRow) {
          const linkedFileId = AssertValidUUID(versionRow.FileID, 'versionRow.FileID');
          const linkedFileRes = await rv.RunView<MJFileRow>(
            {
              EntityName: MJ_FILES_ENTITY,
              ExtraFilter: `ID = '${linkedFileId}'`,
              ResultType: 'simple',
              MaxRows: 1,
            },
            params.contextUser,
          );
          if (!linkedFileRes?.Success || !linkedFileRes.Results?.[0]) {
            throw new Error(`File ${linkedFileId} for Artifact Version ${validArtifactVersionId} was not found or access is denied.`);
          }
          fileRow = linkedFileRes.Results[0];
        }

        const verCheck = ValidateAuthoritativeArtifactVersionRecord(versionRow, {
          targetEntityName: validFileId ? 'MJ: Files' : 'MJ: Artifacts',
          targetRecordUuid: validFileId ?? versionRow.ArtifactID,
          expectedFileId: validFileId,
          expectedKind: raw.kind,
          linkedFileRow: fileRow,
        });
        if (!verCheck.valid) {
          throw new Error(`attachments[${idx}]: ${verCheck.error ?? 'Invalid Artifact Version target.'}`);
        }

        effectiveFileName = verCheck.fileName ?? effectiveFileName;
        effectiveMimeType = verCheck.mimeType ?? effectiveMimeType;
        effectiveSizeBytes = verCheck.sizeBytes ?? effectiveSizeBytes;
        effectiveUrl = verCheck.url ?? '';
      } else if (validFileId) {
        let companionVer: MJArtifactVersionRow | null = null;
        if (fileRow!.ContentSizeBytes == null && fileRow!.Size == null) {
          const compRes = await rv.RunView<MJArtifactVersionRow>(
            {
              EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
              ExtraFilter: `FileID = '${validFileId}'`,
              Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
              OrderBy: 'VersionNumber DESC',
              ResultType: 'simple',
              MaxRows: 1,
            },
            params.contextUser,
          );
          if (!compRes?.Success) {
            throw new Error(`Unable to verify metadata versions for File ${validFileId}: ${compRes?.ErrorMessage ?? 'query failed'}.`);
          }
          companionVer = compRes.Results?.[0] ?? null;
        }
        const fileCheck = ValidateAuthoritativeFileRecord(fileRow!, raw.kind, companionVer);
        if (!fileCheck.valid) {
          throw new Error(`attachments[${idx}]: ${fileCheck.error ?? 'Invalid MJ: Files target.'}`);
        }
        effectiveFileName = fileCheck.fileName ?? effectiveFileName;
        effectiveMimeType = fileCheck.mimeType ?? effectiveMimeType;
        effectiveSizeBytes = fileCheck.sizeBytes ?? effectiveSizeBytes;
        effectiveUrl = fileCheck.url ?? '';
      } else {
        const persistedUrl = SanitizePersistedAttachmentUrl(raw.url ?? null, raw.kind);
        if (!persistedUrl) {
          throw new Error(
            `attachments[${idx}]: Newly uploaded file attachment requires a safe, durable data: or http(s): URL.`,
          );
        }
        effectiveUrl = persistedUrl;
        if (existingSpaceItemId) {
          throw new Error(
            `attachments[${idx}]: existingSpaceItemId cannot be paired with an unpersisted file upload lacking fileId and artifactVersionId.`,
          );
        }
        resolvedArtifactTypeId = await resolveArtifactTypeIdForKind(
          rv,
          raw.kind,
          effectiveMimeType,
          params.contextUser,
        );
        needsCreateArtifact = true;
      }

      const featureInLibrary =
        raw.featureInLibrary ?? ResolveDefaultFeatureInLibrary(raw.kind, params.entryType);
      const folder = ResolveAttachmentSpaceItemFolder(featureInLibrary);

      prepared.push({
        kind: raw.kind,
        fileId: validFileId,
        fileName: effectiveFileName,
        mimeType: effectiveMimeType,
        sizeBytes: effectiveSizeBytes,
        url: effectiveUrl,
        posterUrl: validation.sanitizedPosterUrl ?? null,
        durationSeconds: raw.durationSeconds ?? null,
        artifactId: resolvedArtifactId,
        artifactVersionId: validArtifactVersionId,
        artifactTypeId: resolvedArtifactTypeId,
        needsCreateArtifact,
        artifactsEntityId,
        targetEntityId: validFileId ? filesEntityId : artifactsEntityId,
        targetRecordId: validFileId ?? resolvedArtifactId ?? '',
        existingSpaceItemId,
        folder,
        featureInLibrary,
        band: resolvedBand,
        caption,
        sequence,
      });
    }
  }

  // Re-verify combined post count & aggregate byte limits using authoritative sizes for BOTH artifacts and files
  const preparedSizeEntries: Array<{ sizeBytes: number }> = prepared.map((item) => ({
    sizeBytes: item.sizeBytes,
  }));
  const authoritativeBatchCheck = ValidateAttachmentBatchLimits(
    [...params.existingSizeEntries, ...preparedSizeEntries],
    {
      maxFileBytes: COMMUNITY_ATTACHMENT_MAX_FILE_BYTES,
      maxCountPerPost: COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
      maxAggregateBytesPerPost: COMMUNITY_ATTACHMENT_MAX_AGGREGATE_BYTES_PER_POST,
    },
  );
  if (!authoritativeBatchCheck.valid) {
    throw new Error(authoritativeBatchCheck.errors.join(' '));
  }

  return prepared;
}
