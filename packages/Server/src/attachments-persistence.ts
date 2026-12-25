import { CompositeKey, Metadata, RunView } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
  AssertValidUUID,
  COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH,
  COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST,
  IsFeaturedLibraryFolder,
  ResolveAttachmentSpaceItemFolder,
  type CommunityArtifactAttachmentItem,
  type CommunityAttachmentItem,
  type CommunityFileAttachmentItem,
  type CommunityVisibilityBand,
} from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumArtifactPostEntity,
  type mjBizAppsCommunityForumPostAttachmentEntity,
} from '@mj-biz-apps/community-entities';
import { authorizePostAccess } from './attachments-access.ts';
import { resolveExistingAttachmentSizes } from './attachments-size-resolver.ts';
import {
  COLLABORATION_SPACE_ITEMS_ENTITY,
  MAX_ATTACHMENTS_SCAN,
  MJ_ARTIFACT_VERSIONS_ENTITY,
  MJ_ARTIFACTS_ENTITY,
  extractRecordUuid,
  requireValidContextUser,
  type CollaborationSpaceItemEntityView,
  type ForumPostAttachmentRow,
  type MJArtifactEntityView,
  type MJArtifactVersionEntityView,
  type PersistPostAttachmentsParams,
  type UpdateAttachmentLibraryStateParams,
  type UpdateAttachmentLibraryStateResult,
} from './attachments-types.ts';
import { validateAndPrepareAttachments } from './attachments-validation.ts';
import { SaveOrThrow } from './resolvers.ts';

interface RollbackNewRecord {
  label: string;
  entity: { Delete?: () => Promise<boolean>; LatestResult?: { CompleteMessage?: string | null; Message?: string | null } | null };
}

interface RollbackSnapshot {
  label: string;
  restore: () => Promise<void>;
}

/**
 * Validates and persists one or more post/reply attachments atomically with compensating rollback:
 * creates or links `SpaceItem` (with `'Library'` or `'Post Media'` folder routing), creates
 * `ForumPostAttachment`, and optionally creates/updates `ForumArtifactPost` for primary artifact posts.
 */
export async function persistPostAttachments(
  params: PersistPostAttachmentsParams,
): Promise<CommunityAttachmentItem[]> {
  const validUserId = requireValidContextUser(params.contextUser, 'Persist post attachments');
  if (params.attachments.length === 0) {
    return [];
  }

  const auth = await authorizePostAccess(params.postId, 'write', params.contextUser);
  const { post, forumContext, spaceAccess } = auth;
  const { forum } = forumContext;
  const rv = new RunView();
  const md = new Metadata();

  const existingAttRes = await rv.RunView<ForumPostAttachmentRow>(
    {
      EntityName: COMMUNITY_ENTITY_NAMES.ForumPostAttachments,
      ExtraFilter: `PostID = '${AssertValidUUID(post.ID, 'post.ID')}'`,
      Fields: ['ID', 'PostID', 'SpaceItemID', 'Caption', 'Sequence'],
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    },
    params.contextUser,
  );
  if (!existingAttRes?.Success) {
    throw new Error(`Unable to inspect existing attachments on Post ${post.ID}: ${existingAttRes?.ErrorMessage ?? 'query failed'}.`);
  }
  const existingAttachments = existingAttRes.Results ?? [];
  const existingCount = existingAttachments.length;

  if (existingCount + params.attachments.length > COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST) {
    throw new Error(
      `Attachment count (${existingCount + params.attachments.length}) exceeds the maximum of ${COMMUNITY_ATTACHMENT_MAX_COUNT_PER_POST} attachments per post.`,
    );
  }

  const existingSizeEntries = await resolveExistingAttachmentSizes(existingAttachments, params.contextUser);

  const preparedItems = await validateAndPrepareAttachments({
    attachments: params.attachments,
    post,
    forum,
    spaceAccess,
    forumContext,
    entryType: params.entryType ?? (post.ParentPostID ? 'reply' : 'post'),
    existingCount,
    existingSizeEntries,
    allowBandPromotion: Boolean(params.allowBandPromotion),
    md,
    contextUser: params.contextUser,
  });

  const newlyCreatedForRollback: RollbackNewRecord[] = [];
  const mutatedSnapshotsForRollback: RollbackSnapshot[] = [];
  const persistedResults: CommunityAttachmentItem[] = [];

  try {
    for (const prepared of preparedItems) {
      let resolvedTargetEntityId = prepared.targetEntityId;
      let resolvedTargetRecordId = prepared.targetRecordId;
      let resolvedArtifactVersionId = prepared.artifactVersionId;
      let resolvedArtifactId = prepared.artifactId;

      if (prepared.kind !== 'artifact' && prepared.needsCreateArtifact) {
        const artifact = await md.GetEntityObject<MJArtifactEntityView>(
          MJ_ARTIFACTS_ENTITY,
          params.contextUser,
        );
        if (!artifact) {
          throw new Error('Failed to instantiate MJ: Artifacts entity for uploaded file.');
        }
        artifact.Name = prepared.fileName.slice(0, 255);
        artifact.Description = prepared.caption ? prepared.caption.slice(0, 500) : null;
        artifact.TypeID = prepared.artifactTypeId!;
        artifact.UserID = validUserId;
        artifact.Visibility = 'System Only';
        await SaveOrThrow(artifact, `Failed to persist MJ: Artifacts record for "${prepared.fileName}".`);
        newlyCreatedForRollback.push({ label: `MJ: Artifacts ${artifact.ID}`, entity: artifact });

        const artifactVersion = await md.GetEntityObject<MJArtifactVersionEntityView>(
          MJ_ARTIFACT_VERSIONS_ENTITY,
          params.contextUser,
        );
        if (!artifactVersion) {
          throw new Error('Failed to instantiate MJ: Artifact Versions entity for uploaded file.');
        }
        artifactVersion.ArtifactID = artifact.ID;
        artifactVersion.VersionNumber = 1;
        artifactVersion.Name = prepared.fileName.slice(0, 255);
        artifactVersion.UserID = validUserId;
        artifactVersion.ContentMode = 'File';
        artifactVersion.Content = prepared.url;
        artifactVersion.FileID = prepared.fileId;
        artifactVersion.FileName = prepared.fileName.slice(0, 500);
        artifactVersion.MimeType = prepared.mimeType.slice(0, 200);
        artifactVersion.ContentSizeBytes = prepared.sizeBytes;
        await SaveOrThrow(
          artifactVersion,
          `Failed to persist MJ: Artifact Versions record for "${prepared.fileName}".`,
        );
        newlyCreatedForRollback.push({
          label: `MJ: Artifact Versions ${artifactVersion.ID}`,
          entity: artifactVersion,
        });

        resolvedArtifactId = artifact.ID;
        resolvedArtifactVersionId = artifactVersion.ID;
        if (!prepared.fileId) {
          resolvedTargetEntityId = prepared.artifactsEntityId;
          resolvedTargetRecordId = artifact.ID;
        }
      }

      let spaceItem: CollaborationSpaceItemEntityView | null = null;
      let effectiveBand: CommunityVisibilityBand = prepared.band;

      if (prepared.existingSpaceItemId) {
        spaceItem = await md.GetEntityObject<CollaborationSpaceItemEntityView>(
          COLLABORATION_SPACE_ITEMS_ENTITY,
          CompositeKey.FromID(prepared.existingSpaceItemId),
          params.contextUser,
        );
        if (!spaceItem || !spaceItem.ID) {
          throw new Error(`SpaceItem ${prepared.existingSpaceItemId} was not found or access is denied.`);
        }
        if (!UUIDsEqual(spaceItem.SpaceID, forum.SpaceID)) {
          throw new Error(`SpaceItem ${spaceItem.ID} belongs to a different Space and cannot be attached here.`);
        }
        if (!UUIDsEqual(spaceItem.EntityID, resolvedTargetEntityId)) {
          throw new Error(
            `SpaceItem ${spaceItem.ID} EntityID (${spaceItem.EntityID}) does not match target entity (${resolvedTargetEntityId}).`,
          );
        }
        const existingRecordUuid = extractRecordUuid(spaceItem.RecordID);
        if (!existingRecordUuid || !UUIDsEqual(existingRecordUuid, resolvedTargetRecordId)) {
          throw new Error(
            `SpaceItem ${spaceItem.ID} RecordID (${spaceItem.RecordID}) does not match target record (${resolvedTargetRecordId}).`,
          );
        }
        const versionMismatch =
          (spaceItem.ArtifactVersionID != null) !== (resolvedArtifactVersionId != null) ||
          (spaceItem.ArtifactVersionID != null &&
            resolvedArtifactVersionId != null &&
            !UUIDsEqual(spaceItem.ArtifactVersionID, resolvedArtifactVersionId));
        if (versionMismatch) {
          throw new Error(
            `SpaceItem ${spaceItem.ID} ArtifactVersionID (${spaceItem.ArtifactVersionID ?? 'null'}) does not match validated version (${resolvedArtifactVersionId ?? 'null'}).`,
          );
        }

        if (spaceItem.Band === 'Team' && prepared.band === 'Shared') {
          const canPromote =
            Boolean(params.allowBandPromotion) &&
            (spaceAccess.isOwner || forumContext.decision.canModerateQueue);
          if (!canPromote) {
            throw new Error(
              `SpaceItem ${spaceItem.ID} is in the Team band and cannot be attached to a Shared post without promotion authorization.`,
            );
          }
        }

        const snapshot = {
          SpaceID: spaceItem.SpaceID,
          EntityID: spaceItem.EntityID,
          RecordID: spaceItem.RecordID,
          Band: spaceItem.Band,
          PromotedAt: spaceItem.PromotedAt,
          PromotedByUserID: spaceItem.PromotedByUserID,
          Folder: spaceItem.Folder,
          ArtifactVersionID: spaceItem.ArtifactVersionID,
        };

        const targetBand: CommunityVisibilityBand =
          spaceItem.Band === 'Shared' && prepared.band === 'Team' ? 'Shared' : prepared.band;
        effectiveBand = targetBand;

        spaceItem.Folder = prepared.folder;
        spaceItem.Band = targetBand;
        if (targetBand === 'Shared') {
          spaceItem.PromotedAt = spaceItem.PromotedAt ?? new Date();
          spaceItem.PromotedByUserID = spaceItem.PromotedByUserID ?? validUserId;
        }
        await SaveOrThrow(spaceItem, `Failed to update SpaceItem ${spaceItem.ID} for post attachment.`);
        const capturedSpaceItem = spaceItem;
        mutatedSnapshotsForRollback.push({
          label: `SpaceItem ${capturedSpaceItem.ID}`,
          restore: async () => {
            capturedSpaceItem.SpaceID = snapshot.SpaceID;
            capturedSpaceItem.EntityID = snapshot.EntityID;
            capturedSpaceItem.RecordID = snapshot.RecordID;
            capturedSpaceItem.Band = snapshot.Band;
            capturedSpaceItem.PromotedAt = snapshot.PromotedAt;
            capturedSpaceItem.PromotedByUserID = snapshot.PromotedByUserID;
            capturedSpaceItem.Folder = snapshot.Folder;
            capturedSpaceItem.ArtifactVersionID = snapshot.ArtifactVersionID;
            await SaveOrThrow(
              capturedSpaceItem,
              `Failed to restore SpaceItem ${capturedSpaceItem.ID} to pre-batch snapshot.`,
            );
          },
        });
      } else {
        spaceItem = await md.GetEntityObject<CollaborationSpaceItemEntityView>(
          COLLABORATION_SPACE_ITEMS_ENTITY,
          params.contextUser,
        );
        if (!spaceItem) {
          throw new Error('Failed to instantiate Collaboration SpaceItem entity.');
        }
        spaceItem.SpaceID = forum.SpaceID;
        spaceItem.EntityID = resolvedTargetEntityId;
        spaceItem.RecordID = `ID|${resolvedTargetRecordId}`;
        spaceItem.Band = prepared.band;
        spaceItem.PromotedAt = prepared.band === 'Shared' ? new Date() : null;
        spaceItem.PromotedByUserID = prepared.band === 'Shared' ? validUserId : null;
        spaceItem.Folder = prepared.folder;
        spaceItem.ArtifactVersionID = resolvedArtifactVersionId;
        await SaveOrThrow(spaceItem, `Failed to persist SpaceItem in Space ${forum.SpaceID}.`);
        newlyCreatedForRollback.push({ label: `SpaceItem ${spaceItem.ID}`, entity: spaceItem });
      }

      const postAttachment = await md.GetEntityObject<mjBizAppsCommunityForumPostAttachmentEntity>(
        COMMUNITY_ENTITY_NAMES.ForumPostAttachments,
        params.contextUser,
      );
      if (!postAttachment) {
        throw new Error('Failed to instantiate ForumPostAttachment entity.');
      }
      postAttachment.PostID = post.ID;
      postAttachment.SpaceItemID = spaceItem.ID;
      postAttachment.Caption = prepared.caption;
      postAttachment.Sequence = prepared.sequence;
      await SaveOrThrow(
        postAttachment,
        `Failed to persist ForumPostAttachment linking SpaceItem ${spaceItem.ID} to Post ${post.ID}.`,
      );
      newlyCreatedForRollback.push({
        label: `ForumPostAttachment ${postAttachment.ID}`,
        entity: postAttachment,
      });

      if (prepared.kind === 'artifact' && prepared.linkAsForumArtifactPost) {
        const existingArtifactPost = await md.GetEntityObject<mjBizAppsCommunityForumArtifactPostEntity>(
          COMMUNITY_ENTITY_NAMES.ForumArtifactPosts,
          CompositeKey.FromID(post.ID),
          params.contextUser,
        );
        const artifactPost =
          existingArtifactPost && existingArtifactPost.ID
            ? existingArtifactPost
            : await md.GetEntityObject<mjBizAppsCommunityForumArtifactPostEntity>(
                COMMUNITY_ENTITY_NAMES.ForumArtifactPosts,
                params.contextUser,
              );
        if (!artifactPost) {
          throw new Error(`Failed to instantiate ForumArtifactPost entity for Post ${post.ID}.`);
        }
        const isNewArtifactPost = !artifactPost.IsSaved;
        const apSnapshot = isNewArtifactPost
          ? null
          : {
              ArtifactID: artifactPost.ArtifactID,
              PinnedArtifactVersionID: artifactPost.PinnedArtifactVersionID,
              SpaceItemID: artifactPost.SpaceItemID,
              ArtifactModality: artifactPost.ArtifactModality,
              CollaborationMode: artifactPost.CollaborationMode,
              ShowInlinePreview: artifactPost.ShowInlinePreview,
            };
        artifactPost.ID = post.ID;
        artifactPost.ArtifactID = prepared.artifactId;
        artifactPost.PinnedArtifactVersionID = resolvedArtifactVersionId;
        artifactPost.SpaceItemID = spaceItem.ID;
        artifactPost.ArtifactModality = prepared.modality;
        artifactPost.CollaborationMode = prepared.collaborationMode;
        artifactPost.ShowInlinePreview = prepared.showInlinePreview;
        await SaveOrThrow(artifactPost, `Failed to persist ForumArtifactPost for Post ${post.ID}.`);
        if (isNewArtifactPost) {
          newlyCreatedForRollback.push({ label: `ForumArtifactPost ${artifactPost.ID}`, entity: artifactPost });
        } else if (apSnapshot) {
          const capturedArtifactPost = artifactPost;
          mutatedSnapshotsForRollback.push({
            label: `ForumArtifactPost ${capturedArtifactPost.ID}`,
            restore: async () => {
              capturedArtifactPost.ArtifactID = apSnapshot.ArtifactID;
              capturedArtifactPost.PinnedArtifactVersionID = apSnapshot.PinnedArtifactVersionID;
              capturedArtifactPost.SpaceItemID = apSnapshot.SpaceItemID;
              capturedArtifactPost.ArtifactModality = apSnapshot.ArtifactModality;
              capturedArtifactPost.CollaborationMode = apSnapshot.CollaborationMode;
              capturedArtifactPost.ShowInlinePreview = apSnapshot.ShowInlinePreview;
              await SaveOrThrow(
                capturedArtifactPost,
                `Failed to restore ForumArtifactPost ${capturedArtifactPost.ID} to pre-batch snapshot.`,
              );
            },
          });
        }
      }

      const resolvedItemId = postAttachment.ID || spaceItem.ID;
      if (prepared.kind === 'artifact') {
        const artifactItem: CommunityArtifactAttachmentItem = {
          id: resolvedItemId,
          kind: 'artifact',
          spaceId: forum.SpaceID,
          postId: post.ID,
          spaceItemId: spaceItem.ID,
          forumPostAttachmentId: postAttachment.ID,
          artifactId: prepared.artifactId,
          artifactVersionId: resolvedArtifactVersionId,
          artifactTypeName: prepared.artifactTypeName,
          artifactName: prepared.artifactName,
          previewContent: prepared.previewContent,
          contentType: prepared.contentType,
          versionNumber: prepared.versionNumber,
          modality: prepared.modality,
          collaborationMode: prepared.collaborationMode,
          showInlinePreview: prepared.showInlinePreview,
          caption: prepared.caption,
          sequence: prepared.sequence,
          featureInLibrary: prepared.featureInLibrary,
          folder: prepared.folder,
          band: effectiveBand,
          authorUserId: post.AuthorUserID,
          authorName: post.AuthorUser ?? null,
          postTitle: post.Title,
          forumId: forum.ID,
          forumName: forum.Name,
        };
        persistedResults.push(artifactItem);
      } else {
        const fileItem: CommunityFileAttachmentItem = {
          id: resolvedItemId,
          kind: prepared.kind,
          spaceId: forum.SpaceID,
          postId: post.ID,
          spaceItemId: spaceItem.ID,
          forumPostAttachmentId: postAttachment.ID,
          fileId: prepared.fileId,
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          sizeBytes: prepared.sizeBytes,
          url: prepared.url,
          posterUrl: prepared.posterUrl,
          durationSeconds: prepared.durationSeconds,
          artifactId: resolvedArtifactId,
          artifactVersionId: resolvedArtifactVersionId,
          caption: prepared.caption,
          sequence: prepared.sequence,
          featureInLibrary: prepared.featureInLibrary,
          folder: prepared.folder,
          band: effectiveBand,
          authorUserId: post.AuthorUserID,
          authorName: post.AuthorUser ?? null,
          postTitle: post.Title,
          forumId: forum.ID,
          forumName: forum.Name,
        };
        persistedResults.push(fileItem);
      }
    }
  } catch (err) {
    const compensationFailures: string[] = [];

    for (const snap of mutatedSnapshotsForRollback.reverse()) {
      try {
        await snap.restore();
      } catch (restoreErr) {
        compensationFailures.push(
          `${snap.label}: ${restoreErr instanceof Error ? restoreErr.message : 'restore failed'}`,
        );
      }
    }

    for (const created of newlyCreatedForRollback.reverse()) {
      if (typeof created.entity.Delete === 'function') {
        try {
          const deleted = await created.entity.Delete();
          if (!deleted) {
            const reason =
              created.entity.LatestResult?.CompleteMessage?.trim() ||
              created.entity.LatestResult?.Message?.trim() ||
              'Delete() returned false';
            compensationFailures.push(`${created.label}: ${reason}`);
          }
        } catch (delErr) {
          compensationFailures.push(
            `${created.label}: ${delErr instanceof Error ? delErr.message : 'Delete() threw an error'}`,
          );
        }
      }
    }

    if (compensationFailures.length > 0) {
      const baseMsg = err instanceof Error ? err.message : 'Failed to persist post attachments.';
      throw new Error(`${baseMsg} (Rollback compensation failures: ${compensationFailures.join('; ')})`);
    }
    throw err;
  }

  return persistedResults;
}

/**
 * Updates `Feature in Space Library` (`SpaceItem.Folder`), `Caption`, or `Sequence` for an
 * existing `ForumPostAttachment` after verifying post write authorization and Space ownership.
 */
export async function updateAttachmentLibraryState(
  params: UpdateAttachmentLibraryStateParams,
): Promise<UpdateAttachmentLibraryStateResult> {
  const validUserId = requireValidContextUser(params.contextUser, 'Update attachment library state');
  const validAttachmentId = AssertValidUUID(params.attachmentId, 'attachmentId');
  const auth = await authorizePostAccess(params.postId, 'write', params.contextUser);
  const md = new Metadata();

  if (params.caption && params.caption.length > COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH) {
    throw new Error(`Caption exceeds maximum length of ${COMMUNITY_ATTACHMENT_MAX_CAPTION_LENGTH} characters.`);
  }

  const attachment = await md.GetEntityObject<mjBizAppsCommunityForumPostAttachmentEntity>(
    COMMUNITY_ENTITY_NAMES.ForumPostAttachments,
    CompositeKey.FromID(validAttachmentId),
    params.contextUser,
  );
  if (!attachment || !attachment.ID) {
    throw new Error(`ForumPostAttachment ${validAttachmentId} was not found or access is denied.`);
  }
  if (!UUIDsEqual(attachment.PostID, auth.post.ID)) {
    throw new Error(`ForumPostAttachment ${validAttachmentId} does not belong to Post ${auth.post.ID}.`);
  }

  const spaceItem = await md.GetEntityObject<CollaborationSpaceItemEntityView>(
    COLLABORATION_SPACE_ITEMS_ENTITY,
    CompositeKey.FromID(AssertValidUUID(attachment.SpaceItemID, 'attachment.SpaceItemID')),
    params.contextUser,
  );
  if (!spaceItem || !spaceItem.ID) {
    throw new Error(`SpaceItem ${attachment.SpaceItemID} was not found or access is denied.`);
  }
  if (!UUIDsEqual(spaceItem.SpaceID, auth.forumContext.forum.SpaceID)) {
    throw new Error(`SpaceItem ${spaceItem.ID} does not belong to Space ${auth.forumContext.forum.SpaceID}.`);
  }

  const prevFolder = spaceItem.Folder;
  let spaceItemMutated = false;
  let nextFeature = IsFeaturedLibraryFolder(spaceItem.Folder);

  try {
    if (params.featureInLibrary !== undefined) {
      nextFeature = params.featureInLibrary;
      spaceItem.Folder = ResolveAttachmentSpaceItemFolder(nextFeature);
      await SaveOrThrow(spaceItem, `Failed to update SpaceItem ${spaceItem.ID} folder.`);
      spaceItemMutated = true;
    }

    let attachmentChanged = false;
    if (params.caption !== undefined) {
      attachment.Caption = params.caption?.trim() ? params.caption.trim() : null;
      attachmentChanged = true;
    }
    if (params.sequence !== undefined) {
      attachment.Sequence = params.sequence;
      attachmentChanged = true;
    }
    if (attachmentChanged) {
      await SaveOrThrow(attachment, `Failed to update ForumPostAttachment ${attachment.ID}.`);
    }
  } catch (err) {
    if (spaceItemMutated) {
      try {
        spaceItem.Folder = prevFolder;
        await SaveOrThrow(spaceItem, `Failed to restore SpaceItem ${spaceItem.ID} folder after attachment error.`);
      } catch (restoreErr) {
        const baseMsg = err instanceof Error ? err.message : 'Failed to update attachment library state.';
        const restoreMsg = restoreErr instanceof Error ? restoreErr.message : 'Folder restore failed.';
        throw new Error(`${baseMsg} (Rollback compensation failure: ${restoreMsg})`);
      }
    }
    throw err;
  }

  void validUserId;
  return {
    attachmentId: attachment.ID,
    spaceItemId: spaceItem.ID,
    featureInLibrary: nextFeature,
    folder: ResolveAttachmentSpaceItemFolder(nextFeature),
    caption: attachment.Caption,
    sequence: attachment.Sequence,
  };
}
