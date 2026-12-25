import { UUIDsEqual } from '@memberjunction/global';
import {
  AssertValidUUID,
  IsTemporaryOrPlaceholderAttachmentUrl,
  ResolveAttachmentSpaceItemFolder,
  SanitizePersistedAttachmentUrl,
  type CommunityAttachmentItem,
  type CommunityVisibilityBand,
} from '@mj-biz-apps/community-core';
import {
  ConvertDraftsToCommunityAttachments,
  ReindexDraftAttachments,
  ValidateDraftAttachmentsForSubmit,
} from './community-attachment-picker.drafts.ts';
import type {
  ArtifactFiling,
  PersistPostAttachmentsFromClientParams,
  PersistPostAttachmentsFromClientResult,
} from './community-attachment-picker.types.ts';
import type { EntitySaveResultLike } from './community-shared.types.ts';

function extractSaveFailureMessage(
  entity: { LatestResult?: EntitySaveResultLike | null } | null | undefined,
  fallback: string,
): string {
  const msg = entity?.LatestResult?.CompleteMessage?.trim() || entity?.LatestResult?.Message?.trim();
  return msg || fallback;
}

/**
 * Persists composer attachment drafts onto a saved `ForumPost` or reply by creating
 * `MJ: Artifacts` + `MJ: Artifact Versions` (for newly uploaded files), `SpaceItem`, and
 * `ForumPostAttachment` records via MJ `Metadata.GetEntityObject` in live mode, or returning
 * clean in-memory `CommunityAttachmentItem[]` in offline demo mode (`!Metadata.Provider`).
 *
 * Fails closed with compensating rollback of created records (and explicit reporting of any
 * rollback Delete() failures) if authorization, validation, or entity persistence fails.
 */
export async function PersistPostAttachmentsFromClient(
  params: PersistPostAttachmentsFromClientParams,
): Promise<PersistPostAttachmentsFromClientResult> {
  if (params.drafts.length === 0) {
    return {
      success: true,
      offlineFallback: params.isOfflineDemoMode,
      errorMessage: null,
      persistedAttachments: [],
    };
  }

  const validation = ValidateDraftAttachmentsForSubmit(params.drafts);
  if (!validation.valid) {
    return {
      success: false,
      offlineFallback: params.isOfflineDemoMode,
      errorMessage: validation.errors.join(' '),
      persistedAttachments: [],
    };
  }

  const orderedDrafts = ReindexDraftAttachments(params.drafts);

  if (params.isOfflineDemoMode) {
    return {
      success: true,
      offlineFallback: true,
      errorMessage: null,
      persistedAttachments: ConvertDraftsToCommunityAttachments({
        drafts: orderedDrafts,
        spaceId: params.spaceId,
        postId: params.postId,
        authorUserId: params.currentUserId,
        authorName: params.authorName,
        band: params.band,
      }),
    };
  }

  let validPostId: string;
  let validSpaceId: string;
  let validUserId: string;
  try {
    validPostId = AssertValidUUID(params.postId, 'postId');
    validSpaceId = AssertValidUUID(params.spaceId, 'spaceId');
    validUserId = AssertValidUUID(params.currentUserId ?? '', 'currentUserId');
  } catch (err) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage:
        err instanceof Error
          ? err.message
          : 'Valid post, space, and user identifiers are required to persist attachments.',
      persistedAttachments: [],
    };
  }

  let effectiveSpaceId = validSpaceId;
  let band: CommunityVisibilityBand = params.band === 'Team' ? 'Team' : 'Shared';

  if (params.authorizePostWrite) {
    const authResult = await params.authorizePostWrite({
      postId: validPostId,
      spaceId: validSpaceId,
      userId: validUserId,
      drafts: orderedDrafts,
    });
    if (!authResult.authorized) {
      return {
        success: false,
        offlineFallback: false,
        errorMessage: authResult.errorMessage ?? 'Not authorized to attach media to this post.',
        persistedAttachments: [],
      };
    }
    if (authResult.spaceId) {
      effectiveSpaceId = AssertValidUUID(authResult.spaceId, 'authorized spaceId');
    }
    band = authResult.band;
  }

  if (
    !params.resolveEntityId ||
    !params.createSpaceItemEntity ||
    !params.createForumPostAttachmentEntity
  ) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage: 'Metadata entity provider is unavailable — cannot persist attachments.',
      persistedAttachments: [],
    };
  }

  const hasArtifacts = orderedDrafts.some((d) => d.kind === 'artifact');
  const hasFiles = orderedDrafts.some((d) => d.kind !== 'artifact');
  const hasNewUploadsNeedingArtifact = orderedDrafts.some(
    (d) => d.kind !== 'artifact' && !d.fileId && !d.artifactVersionId,
  );

  const artifactsEntityId =
    hasArtifacts || hasNewUploadsNeedingArtifact
      ? await params.resolveEntityId('MJ: Artifacts')
      : null;
  const filesEntityId = hasFiles ? await params.resolveEntityId('MJ: Files') : null;

  if ((hasArtifacts || hasNewUploadsNeedingArtifact) && !artifactsEntityId) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage: 'Could not resolve entity metadata for "MJ: Artifacts" — attachments were not saved.',
      persistedAttachments: [],
    };
  }
  if (hasFiles && !filesEntityId) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage: 'Could not resolve entity metadata for "MJ: Files" — attachments were not saved.',
      persistedAttachments: [],
    };
  }

  if (
    hasNewUploadsNeedingArtifact &&
    (!params.createArtifactEntity || !params.createArtifactVersionEntity || !params.resolveArtifactTypeId)
  ) {
    return {
      success: false,
      offlineFallback: false,
      errorMessage:
        'Metadata entity provider for "MJ: Artifacts" / "MJ: Artifact Versions" is unavailable — cannot durably persist uploaded files.',
      persistedAttachments: [],
    };
  }

  const createdForRollback: Array<{
    label: string;
    entity: { LatestResult?: EntitySaveResultLike | null; Delete?: () => Promise<boolean> };
  }> = [];
  const persistedAttachments: CommunityAttachmentItem[] = [];

  try {
    // Recheck after authorization. Picker data can be stale and is never proof of permission.
    const existing = hasArtifacts && artifactsEntityId && params.loadFilings
      ? await params.loadFilings(artifactsEntityId, orderedDrafts.flatMap((d) => (d.kind === 'artifact' ? [d.artifactId] : [])))
      : new Map<string, ArtifactFiling>();
    for (const draft of orderedDrafts) {
      let targetEntityId = '';
      let targetRecordId = '';
      let resolvedArtifactId: string | null = null;
      let resolvedArtifactVersionId: string | null = null;

      if (draft.kind === 'artifact') {
        targetEntityId = artifactsEntityId!;
        targetRecordId = AssertValidUUID(draft.artifactId, 'artifactId');
        resolvedArtifactId = targetRecordId;
        resolvedArtifactVersionId = draft.pinnedVersionId ?? draft.latestVersionId ?? null;
      } else if (IsTemporaryOrPlaceholderAttachmentUrl(draft.url) || (draft.url && !SanitizePersistedAttachmentUrl(draft.url, draft.kind))) {
        throw new Error(
          `Attachment "${draft.fileName}" has a temporary or unsafe URL (blob:/attachments.local) that cannot be persisted into ArtifactVersion.Content.`,
        );
      } else if (!draft.fileId && !draft.artifactVersionId) {
        if (!draft.url || !SanitizePersistedAttachmentUrl(draft.url, draft.kind)) {
          throw new Error(
            `Attachment "${draft.fileName}" requires a durable data: or http(s): payload before persistence.`,
          );
        }
        const artifactTypeId = await params.resolveArtifactTypeId!(draft.kind, draft.mimeType);
        if (!artifactTypeId) {
          throw new Error(
            `No enabled MJ: Artifact Types record was found to store uploaded file "${draft.fileName}".`,
          );
        }

        const artifact = await params.createArtifactEntity!();
        if (!artifact) {
          throw new Error(`Could not instantiate MJ: Artifacts entity for "${draft.fileName}".`);
        }
        artifact.Name = draft.fileName.slice(0, 255);
        artifact.Description = draft.caption.trim() ? draft.caption.trim().slice(0, 500) : null;
        artifact.TypeID = artifactTypeId;
        artifact.UserID = validUserId;
        artifact.Visibility = 'System Only';
        const artSaved = await artifact.Save();
        if (!artSaved || !artifact.ID) {
          throw new Error(
            extractSaveFailureMessage(artifact, `Failed to persist MJ: Artifacts record for "${draft.fileName}".`),
          );
        }
        createdForRollback.push({ label: `MJ: Artifacts ${artifact.ID}`, entity: artifact });

        const artifactVersion = await params.createArtifactVersionEntity!();
        if (!artifactVersion) {
          throw new Error(`Could not instantiate MJ: Artifact Versions entity for "${draft.fileName}".`);
        }
        artifactVersion.ArtifactID = artifact.ID;
        artifactVersion.VersionNumber = 1;
        artifactVersion.Name = draft.fileName.slice(0, 255);
        artifactVersion.UserID = validUserId;
        artifactVersion.ContentMode = 'File';
        artifactVersion.Content = draft.url;
        artifactVersion.FileID = null;
        artifactVersion.FileName = draft.fileName.slice(0, 500);
        artifactVersion.MimeType = draft.mimeType.slice(0, 200);
        artifactVersion.ContentSizeBytes = draft.sizeBytes;
        const verSaved = await artifactVersion.Save();
        if (!verSaved || !artifactVersion.ID) {
          throw new Error(
            extractSaveFailureMessage(
              artifactVersion,
              `Failed to persist MJ: Artifact Versions record for "${draft.fileName}".`,
            ),
          );
        }
        createdForRollback.push({
          label: `MJ: Artifact Versions ${artifactVersion.ID}`,
          entity: artifactVersion,
        });

        resolvedArtifactId = artifact.ID;
        resolvedArtifactVersionId = artifactVersion.ID;
        targetEntityId = artifactsEntityId!;
        targetRecordId = artifact.ID;
      } else if (draft.fileId) {
        const validFileId = AssertValidUUID(draft.fileId, 'fileId');
        targetEntityId = filesEntityId!;
        targetRecordId = validFileId;
        resolvedArtifactId = draft.artifactId ?? null;
        resolvedArtifactVersionId = draft.artifactVersionId ?? null;
      } else {
        const validVerId = AssertValidUUID(draft.artifactVersionId ?? '', 'artifactVersionId');
        const validArtId = AssertValidUUID(draft.artifactId ?? '', 'artifactId');
        const resolvedArtsEntityId = artifactsEntityId ?? (await params.resolveEntityId('MJ: Artifacts'));
        if (!resolvedArtsEntityId) {
          throw new Error('Could not resolve entity metadata for "MJ: Artifacts".');
        }
        targetEntityId = resolvedArtsEntityId;
        targetRecordId = validArtId;
        resolvedArtifactId = validArtId;
        resolvedArtifactVersionId = validVerId;
      }

      const filing = draft.kind === 'artifact' ? existing.get(`id|${targetRecordId.toLowerCase()}`) : undefined;
      let spaceItemId: string;
      if (filing) {
        if (!UUIDsEqual(filing.SpaceID, effectiveSpaceId) || filing.Band !== band) {
          throw new Error('This document has a different space or audience. Use Insert link to keep its existing access.');
        }
        if (filing.ArtifactVersionID || resolvedArtifactVersionId) {
          if (!UUIDsEqual(filing.ArtifactVersionID, resolvedArtifactVersionId)) {
            throw new Error('The space uses a different document version. Select that version or use Insert link.');
          }
        }
        // Reuse the filing unchanged. It belongs to the space, never to this operation's rollback.
        spaceItemId = AssertValidUUID(filing.ID, 'spaceItemId');
      } else {
        const spaceItem = await params.createSpaceItemEntity();
        if (!spaceItem) {
          throw new Error('Could not instantiate SpaceItem entity for attachment.');
        }

        const folder = ResolveAttachmentSpaceItemFolder(draft.featureInLibrary);
        spaceItem.SpaceID = effectiveSpaceId;
        spaceItem.EntityID = targetEntityId;
        spaceItem.RecordID = `ID|${targetRecordId}`;
        spaceItem.Band = band;
        spaceItem.PromotedAt = band === 'Shared' ? new Date() : null;
        spaceItem.PromotedByUserID = band === 'Shared' ? validUserId : null;
        spaceItem.Folder = folder;
        spaceItem.ArtifactVersionID = resolvedArtifactVersionId;

        const spaceItemSaved = await spaceItem.Save();
        if (!spaceItemSaved || !spaceItem.ID) {
          throw new Error(
            extractSaveFailureMessage(spaceItem, 'Failed to persist SpaceItem record for attachment.'),
          );
        }
        createdForRollback.push({ label: `SpaceItem ${spaceItem.ID}`, entity: spaceItem });
        spaceItemId = spaceItem.ID;
      }

      const postAttachment = await params.createForumPostAttachmentEntity();
      if (!postAttachment) {
        throw new Error('Could not instantiate ForumPostAttachment entity.');
      }
      postAttachment.PostID = validPostId;
      postAttachment.SpaceItemID = spaceItemId;
      postAttachment.Caption = draft.caption.trim() ? draft.caption.trim() : null;
      postAttachment.Sequence = draft.sequence;

      const attSaved = await postAttachment.Save();
      if (!attSaved || !postAttachment.ID) {
        throw new Error(
          extractSaveFailureMessage(postAttachment, 'Failed to persist ForumPostAttachment record.'),
        );
      }
      createdForRollback.push({
        label: `ForumPostAttachment ${postAttachment.ID}`,
        entity: postAttachment,
      });

      const converted = ConvertDraftsToCommunityAttachments({
        drafts: [draft],
        spaceId: effectiveSpaceId,
        postId: validPostId,
        authorUserId: validUserId,
        authorName: params.authorName,
        band,
      })[0];

      if (converted.kind === 'artifact') {
        persistedAttachments.push({
          ...converted,
          id: postAttachment.ID,
          spaceItemId,
          forumPostAttachmentId: postAttachment.ID,
          sequence: draft.sequence,
        });
      } else {
        persistedAttachments.push({
          ...converted,
          id: postAttachment.ID,
          spaceItemId,
          forumPostAttachmentId: postAttachment.ID,
          artifactId: resolvedArtifactId,
          artifactVersionId: resolvedArtifactVersionId,
          sequence: draft.sequence,
        });
      }
    }

    return {
      success: true,
      offlineFallback: false,
      errorMessage: null,
      persistedAttachments,
    };
  } catch (err) {
    const rollbackFailures: string[] = [];
    for (const created of createdForRollback.reverse()) {
      if (typeof created.entity.Delete === 'function') {
        try {
          const deleted = await created.entity.Delete();
          if (!deleted) {
            rollbackFailures.push(
              `${created.label}: ${extractSaveFailureMessage(created.entity, 'Delete() returned false')}`,
            );
          }
        } catch (deleteErr) {
          rollbackFailures.push(
            `${created.label}: ${deleteErr instanceof Error ? deleteErr.message : 'Delete() threw an error'}`,
          );
        }
      }
    }
    const baseMessage = err instanceof Error ? err.message : 'Failed to persist post attachments.';
    const errorMessage =
      rollbackFailures.length > 0
        ? `${baseMessage} (Rollback cleanup failed: ${rollbackFailures.join('; ')})`
        : baseMessage;
    return {
      success: false,
      offlineFallback: false,
      errorMessage,
      persistedAttachments: [],
    };
  }
}
