import { RunView, type RunViewParams, type UserInfo } from '@memberjunction/core';
import {
  AssertValidUUID,
  ValidateAuthoritativeArtifactVersionRecord,
  ValidateAuthoritativeFileRecord,
} from '@mj-biz-apps/community-core';
import {
  COLLABORATION_SPACE_ITEMS_ENTITY,
  MAX_ATTACHMENTS_SCAN,
  MJ_ARTIFACT_VERSIONS_ENTITY,
  MJ_ARTIFACTS_ENTITY,
  MJ_ENTITIES_ENTITY,
  MJ_FILES_ENTITY,
  buildSqlInUuidList,
  extractRecordUuid,
  type CollaborationSpaceItemRow,
  type ForumPostAttachmentRow,
  type MJArtifactVersionRow,
  type MJEntityRow,
  type MJFileRow,
} from './attachments-types.ts';

/**
 * Resolves authoritative byte sizes for every attachment already linked to a post so combined
 * aggregate byte limits are enforced strictly against persisted records rather than client hints.
 */
export async function resolveExistingAttachmentSizes(
  existingAttachments: ReadonlyArray<ForumPostAttachmentRow>,
  contextUser: UserInfo,
): Promise<Array<{ sizeBytes: number }>> {
  if (existingAttachments.length === 0) {
    return [];
  }
  const rv = new RunView();
  const spaceItemIds = Array.from(new Set(existingAttachments.map((a) => a.SpaceItemID)));
  const siRes = await rv.RunView<Pick<CollaborationSpaceItemRow, 'ID' | 'EntityID' | 'RecordID' | 'ArtifactVersionID'>>(
    {
      EntityName: COLLABORATION_SPACE_ITEMS_ENTITY,
      ExtraFilter: `ID IN (${buildSqlInUuidList(spaceItemIds, 'existingSpaceItemIds')})`,
      Fields: ['ID', 'EntityID', 'RecordID', 'ArtifactVersionID'],
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    },
    contextUser,
  );
  if (!siRes?.Success) {
    throw new Error(`Unable to resolve existing SpaceItems for attachment size checks: ${siRes?.ErrorMessage ?? 'query failed'}.`);
  }
  const siById = new Map<string, Pick<CollaborationSpaceItemRow, 'ID' | 'EntityID' | 'RecordID' | 'ArtifactVersionID'>>(
    (siRes.Results ?? []).map((si) => [si.ID.toLowerCase(), si]),
  );
  for (const siId of spaceItemIds) {
    if (!siById.has(siId.toLowerCase())) {
      throw new Error(`Existing attachment SpaceItem ${siId} was not found or access is denied.`);
    }
  }

  const entityIds = Array.from(new Set((siRes.Results ?? []).map((si) => si.EntityID)));
  const entRes = await rv.RunView<MJEntityRow>(
    {
      EntityName: MJ_ENTITIES_ENTITY,
      ExtraFilter: `ID IN (${buildSqlInUuidList(entityIds, 'existingEntityIds')})`,
      Fields: ['ID', 'Name'],
      ResultType: 'simple',
      MaxRows: entityIds.length + 5,
    },
    contextUser,
  );
  if (!entRes?.Success) {
    throw new Error(`Unable to resolve Entity metadata for existing attachments: ${entRes?.ErrorMessage ?? 'query failed'}.`);
  }
  const entityNameById = new Map<string, string>(
    (entRes.Results ?? []).map((e) => [e.ID.toLowerCase(), e.Name]),
  );

  const pinnedVersionIds = new Set<string>();
  const unpinnedArtifactIds = new Set<string>();
  const unpinnedFileIds = new Set<string>();
  for (const si of siRes.Results ?? []) {
    const targetEntityName = entityNameById.get(si.EntityID.toLowerCase());
    const recUuid = extractRecordUuid(si.RecordID);
    if ((targetEntityName !== MJ_FILES_ENTITY && targetEntityName !== MJ_ARTIFACTS_ENTITY) || !recUuid) {
      throw new Error(`Existing SpaceItem ${si.ID} has an unsupported or invalid target (${targetEntityName ?? 'unknown'}).`);
    }
    if (si.ArtifactVersionID) {
      pinnedVersionIds.add(AssertValidUUID(si.ArtifactVersionID, 'existingArtifactVersionId'));
    } else if (targetEntityName === MJ_ARTIFACTS_ENTITY) {
      unpinnedArtifactIds.add(recUuid);
    } else {
      unpinnedFileIds.add(recUuid);
    }
  }

  const versionById = new Map<string, MJArtifactVersionRow>();
  const latestVersionByArtifactId = new Map<string, MJArtifactVersionRow>();
  const versionBatchQueries: RunViewParams[] = [];
  const hasPinned = pinnedVersionIds.size > 0;
  if (hasPinned) {
    versionBatchQueries.push({
      EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
      ExtraFilter: `ID IN (${buildSqlInUuidList(Array.from(pinnedVersionIds), 'existingArtifactVersionIds')})`,
      Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
      ResultType: 'simple',
      MaxRows: MAX_ATTACHMENTS_SCAN,
    });
  }
  const unpinnedArtifactList = Array.from(unpinnedArtifactIds);
  for (const artId of unpinnedArtifactList) {
    versionBatchQueries.push({
      EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
      ExtraFilter: `ArtifactID = '${AssertValidUUID(artId, 'existingArtifactId')}'`,
      Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
      OrderBy: 'VersionNumber DESC',
      ResultType: 'simple',
      MaxRows: 1,
    });
  }
  if (versionBatchQueries.length > 0) {
    const versionBatchRes = await rv.RunViews<MJArtifactVersionRow>(versionBatchQueries, contextUser);
    let cursor = 0;
    if (hasPinned) {
      const verRes = versionBatchRes[cursor++];
      if (!verRes?.Success) {
        throw new Error(`Unable to load pinned Artifact Versions for existing attachments: ${verRes?.ErrorMessage ?? 'query failed'}.`);
      }
      for (const v of verRes.Results ?? []) {
        versionById.set(v.ID.toLowerCase(), v);
      }
    }
    for (let i = 0; i < unpinnedArtifactList.length; i += 1) {
      const artVerRes = versionBatchRes[cursor++];
      if (!artVerRes?.Success) {
        throw new Error(`Unable to load Artifact Versions for existing unpinned artifacts: ${artVerRes?.ErrorMessage ?? 'query failed'}.`);
      }
      for (const v of artVerRes.Results ?? []) {
        const key = v.ArtifactID.toLowerCase();
        const existing = latestVersionByArtifactId.get(key);
        if (!existing || (v.VersionNumber ?? 0) > (existing.VersionNumber ?? 0)) {
          latestVersionByArtifactId.set(key, v);
        }
      }
    }
  }

  const allFileIdsToLoad = new Set<string>(unpinnedFileIds);
  for (const v of versionById.values()) {
    if (v.FileID) {
      allFileIdsToLoad.add(AssertValidUUID(v.FileID, 'existingVersion.FileID'));
    }
  }
  for (const v of latestVersionByArtifactId.values()) {
    if (v.FileID) {
      allFileIdsToLoad.add(AssertValidUUID(v.FileID, 'existingLatestVersion.FileID'));
    }
  }

  const fileById = new Map<string, MJFileRow>();
  if (allFileIdsToLoad.size > 0) {
    const fileRes = await rv.RunView<MJFileRow>(
      {
        EntityName: MJ_FILES_ENTITY,
        ExtraFilter: `ID IN (${buildSqlInUuidList(Array.from(allFileIdsToLoad), 'existingFileIds')})`,
        ResultType: 'simple',
        MaxRows: MAX_ATTACHMENTS_SCAN,
      },
      contextUser,
    );
    if (!fileRes?.Success) {
      throw new Error(`Unable to load MJ: Files records for existing attachments: ${fileRes?.ErrorMessage ?? 'query failed'}.`);
    }
    for (const f of fileRes.Results ?? []) {
      fileById.set(f.ID.toLowerCase(), f);
    }
  }

  const filesNeedingCompanion = Array.from(unpinnedFileIds).filter((fid) => {
    const f = fileById.get(fid.toLowerCase());
    return f != null && f.ContentSizeBytes == null && f.Size == null;
  });
  const companionByFileId = new Map<string, MJArtifactVersionRow>();
  if (filesNeedingCompanion.length > 0) {
    const perFileResults = await rv.RunViews<MJArtifactVersionRow>(
      filesNeedingCompanion.map((fid) => ({
        EntityName: MJ_ARTIFACT_VERSIONS_ENTITY,
        ExtraFilter: `FileID = '${AssertValidUUID(fid, 'existingCompanionFileId')}'`,
        Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
        OrderBy: 'VersionNumber DESC',
        ResultType: 'simple',
        MaxRows: 1,
      })),
      contextUser,
    );
    for (const compRes of perFileResults) {
      if (!compRes?.Success) {
        throw new Error(`Unable to load companion Artifact Versions for existing MJ: Files attachments: ${compRes?.ErrorMessage ?? 'query failed'}.`);
      }
      for (const v of compRes.Results ?? []) {
        if (!v.FileID) continue;
        const key = v.FileID.toLowerCase();
        const existing = companionByFileId.get(key);
        if (!existing || (v.VersionNumber ?? 0) > (existing.VersionNumber ?? 0)) {
          companionByFileId.set(key, v);
        }
      }
    }
  }

  const sizeBySpaceItem = new Map<string, number>();
  for (const si of siRes.Results ?? []) {
    const targetEntityName = entityNameById.get(si.EntityID.toLowerCase()) as 'MJ: Files' | 'MJ: Artifacts';
    const recUuid = extractRecordUuid(si.RecordID)!;

    if (si.ArtifactVersionID) {
      const ver = versionById.get(si.ArtifactVersionID.toLowerCase());
      if (!ver) {
        throw new Error(`Existing attachment Artifact Version ${si.ArtifactVersionID} was not found or access is denied.`);
      }
      let linkedFile: MJFileRow | null = null;
      if (targetEntityName === MJ_FILES_ENTITY) {
        linkedFile = fileById.get(recUuid.toLowerCase()) ?? null;
        if (!linkedFile) {
          throw new Error(`Existing attachment File ${recUuid} was not found or access is denied.`);
        }
      } else if (ver.FileID) {
        linkedFile = fileById.get(ver.FileID.toLowerCase()) ?? null;
        if (!linkedFile) {
          throw new Error(`Existing attachment File ${ver.FileID} was not found or access is denied.`);
        }
      }
      const verCheck = ValidateAuthoritativeArtifactVersionRecord(ver, {
        targetEntityName,
        targetRecordUuid: recUuid,
        expectedFileId: targetEntityName === MJ_FILES_ENTITY ? recUuid : null,
        linkedFileRow: linkedFile,
      });
      if (!verCheck.valid || typeof verCheck.sizeBytes !== 'number' || verCheck.sizeBytes <= 0) {
        throw new Error(verCheck.error ?? `Unable to resolve authoritative size for existing SpaceItem ${si.ID}.`);
      }
      sizeBySpaceItem.set(si.ID.toLowerCase(), verCheck.sizeBytes);
    } else if (targetEntityName === MJ_ARTIFACTS_ENTITY) {
      const latestVer = latestVersionByArtifactId.get(recUuid.toLowerCase());
      if (!latestVer) {
        throw new Error(`Existing unpinned Artifact ${recUuid} has no Artifact Version to resolve authoritative size.`);
      }
      let linkedFile: MJFileRow | null = null;
      if (latestVer.FileID) {
        linkedFile = fileById.get(latestVer.FileID.toLowerCase()) ?? null;
        if (!linkedFile) {
          throw new Error(`Existing attachment File ${latestVer.FileID} was not found or access is denied.`);
        }
      }
      const verCheck = ValidateAuthoritativeArtifactVersionRecord(latestVer, {
        targetEntityName: 'MJ: Artifacts',
        targetRecordUuid: recUuid,
        linkedFileRow: linkedFile,
      });
      if (!verCheck.valid || typeof verCheck.sizeBytes !== 'number' || verCheck.sizeBytes <= 0) {
        throw new Error(verCheck.error ?? `Unable to resolve authoritative size for existing Artifact ${recUuid}.`);
      }
      sizeBySpaceItem.set(si.ID.toLowerCase(), verCheck.sizeBytes);
    } else {
      const fileRow = fileById.get(recUuid.toLowerCase());
      if (!fileRow) {
        throw new Error(`Existing attachment File ${recUuid} was not found or access is denied.`);
      }
      const companionVer =
        fileRow.ContentSizeBytes == null && fileRow.Size == null
          ? companionByFileId.get(fileRow.ID.toLowerCase()) ?? null
          : null;
      const fileCheck = ValidateAuthoritativeFileRecord(fileRow, undefined, companionVer);
      if (!fileCheck.valid || typeof fileCheck.sizeBytes !== 'number' || fileCheck.sizeBytes <= 0) {
        throw new Error(fileCheck.error ?? `Unable to resolve authoritative size for existing File ${recUuid}.`);
      }
      sizeBySpaceItem.set(si.ID.toLowerCase(), fileCheck.sizeBytes);
    }
  }

  return existingAttachments.map((a) => {
    const sz = sizeBySpaceItem.get(a.SpaceItemID.toLowerCase());
    if (typeof sz !== 'number' || !Number.isFinite(sz) || sz <= 0) {
      throw new Error(`Unable to resolve authoritative size for existing ForumPostAttachment ${a.ID}.`);
    }
    return { sizeBytes: sz };
  });
}
