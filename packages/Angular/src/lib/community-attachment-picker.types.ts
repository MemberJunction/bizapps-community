import type { BaseEntity, RunView, UserInfo } from '@memberjunction/core';
import type {
  CommunityAttachmentItem,
  CommunitySpaceItemFolder,
  CommunityVisibilityBand,
} from '@mj-biz-apps/community-core';
import type { mjBizAppsCommunityForumPostAttachmentEntity } from '@mj-biz-apps/community-entities';
import type { EntitySaveResultLike } from './community-shared.types.ts';

/**
 * Available version entry for an accessible `MJ: Artifacts` record shown in the Artifact Picker.
 */
export interface ArtifactVersionOption {
  versionId: string;
  versionNumber: number;
  name: string | null;
  contentType: string | null;
  previewContent: string | null;
}

/**
 * Accessible `MJ: Artifacts` catalog entry rendered inside the Embed MJ Artifact popover.
 */
export type CommunityArtifactCatalogState = 'idle' | 'loading' | 'ready' | 'error';

export interface AccessibleArtifactCatalogItem {
  filing?: ArtifactFiling;
  artifactId: string;
  name: string;
  typeName: string;
  iconClass: string;
  latestVersionId: string | null;
  latestVersionNumber: number | null;
  contentType: string | null;
  previewContent: string | null;
  versions: ReadonlyArray<ArtifactVersionOption>;
}

/**
 * Draft file or media attachment held in a post or reply composer prior to persistence.
 */
export interface DraftFileAttachment {
  draftId: string;
  kind: 'image' | 'video' | 'audio' | 'file';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  previewUrl: string | null;
  durationSeconds?: number | null;
  fileId?: string | null;
  artifactId?: string | null;
  artifactVersionId?: string | null;
  existingSpaceItemId?: string | null;
  caption: string;
  sequence: number;
  featureInLibrary: boolean;
  featureInLibraryOverridden: boolean;
  folder: CommunitySpaceItemFolder;
  formattedSize: string;
  iconClass: string;
  typeLabel: string;
}

/**
 * Draft embedded MJ Artifact held in a post or reply composer prior to persistence.
 */
export interface DraftArtifactAttachment {
  draftId: string;
  kind: 'artifact';
  artifactId: string;
  artifactName: string;
  artifactTypeName: string;
  iconClass: string;
  latestVersionId: string | null;
  latestVersionNumber: number | null;
  pinnedVersionId: string | null;
  pinnedVersionNumber: number | null;
  availableVersions: ReadonlyArray<ArtifactVersionOption>;
  previewContent: string | null;
  contentType: string | null;
  caption: string;
  sequence: number;
  featureInLibrary: boolean;
  featureInLibraryOverridden: boolean;
  folder: CommunitySpaceItemFolder;
}

/**
 * Unified discriminated union for composer attachment drafts.
 */
export type DraftCommunityAttachment = DraftFileAttachment | DraftArtifactAttachment;

export interface SpaceItemEntityLike {
  ID: string;
  SpaceID: string;
  EntityID: string;
  RecordID: string;
  Band: 'Shared' | 'Team';
  PromotedAt: Date | null;
  PromotedByUserID: string | null;
  Folder: string | null;
  ArtifactVersionID: string | null;
  LatestResult?: EntitySaveResultLike | null;
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
}

/**
 * Strongly-typed `BaseEntity` view of `MJ_BizApps_Collaboration: Space Items` for `Metadata.GetEntityObject`.
 */
export interface CollaborationSpaceItemEntityView extends BaseEntity {
  ID: string;
  SpaceID: string;
  EntityID: string;
  RecordID: string;
  Band: 'Shared' | 'Team';
  PromotedAt: Date | null;
  PromotedByUserID: string | null;
  Folder: string | null;
  ArtifactVersionID: string | null;
}

export interface ForumPostAttachmentEntityLike {
  ID: mjBizAppsCommunityForumPostAttachmentEntity['ID'];
  PostID: mjBizAppsCommunityForumPostAttachmentEntity['PostID'];
  SpaceItemID: mjBizAppsCommunityForumPostAttachmentEntity['SpaceItemID'];
  Caption: mjBizAppsCommunityForumPostAttachmentEntity['Caption'];
  Sequence: mjBizAppsCommunityForumPostAttachmentEntity['Sequence'];
  LatestResult?: EntitySaveResultLike | null;
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
}

export interface MJArtifactEntityLike {
  ID: string;
  Name: string;
  Description: string | null;
  TypeID: string;
  UserID: string;
  Visibility: 'Always' | 'System Only';
  LatestResult?: EntitySaveResultLike | null;
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
}

export interface MJArtifactVersionEntityLike {
  ID: string;
  ArtifactID: string;
  VersionNumber: number;
  Name: string | null;
  UserID: string;
  ContentMode: 'File' | 'Text';
  Content: string | null;
  FileID: string | null;
  FileName: string | null;
  MimeType: string | null;
  ContentSizeBytes: number | null;
  LatestResult?: EntitySaveResultLike | null;
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
}

export interface ClientPostAttachmentAuthorizationResult {
  authorized: boolean;
  spaceId: string;
  band: CommunityVisibilityBand;
  errorMessage: string | null;
}

export type ArtifactFiling = Pick<SpaceItemEntityLike, 'ID' | 'SpaceID' | 'Band' | 'RecordID' | 'ArtifactVersionID'>;

export interface PersistPostAttachmentsFromClientParams {
  loadFilings?: (entityId: string, artifactIds: string[]) => Promise<ReadonlyMap<string, ArtifactFiling>>;
  postId: string;
  spaceId: string;
  drafts: ReadonlyArray<DraftCommunityAttachment>;
  isOfflineDemoMode: boolean;
  currentUserId: string | null | undefined;
  authorName?: string | null;
  band?: CommunityVisibilityBand;
  resolveEntityId: ((entityName: string) => Promise<string | null>) | null;
  createSpaceItemEntity: (() => Promise<SpaceItemEntityLike | null>) | null;
  createForumPostAttachmentEntity: (() => Promise<ForumPostAttachmentEntityLike | null>) | null;
  createArtifactEntity?: (() => Promise<MJArtifactEntityLike | null>) | null;
  createArtifactVersionEntity?: (() => Promise<MJArtifactVersionEntityLike | null>) | null;
  resolveArtifactTypeId?: ((kind: 'image' | 'video' | 'audio' | 'file', mimeType: string) => Promise<string | null>) | null;
  authorizePostWrite?: ((params: {
    postId: string;
    spaceId: string;
    userId: string;
    drafts: ReadonlyArray<DraftCommunityAttachment>;
  }) => Promise<ClientPostAttachmentAuthorizationResult>) | null;
}

export interface PersistPostAttachmentsFromClientResult {
  success: boolean;
  offlineFallback: boolean;
  errorMessage: string | null;
  persistedAttachments: CommunityAttachmentItem[];
}

export type ClientAttachmentRunViewLike = Pick<RunView, 'RunView'> & Partial<Pick<RunView, 'RunViews'>>;

export const PICKER_HELPER_LIBRARY_COPY =
  'All attachments are automatically browsable in Library -> Media & Files. Enable "Feature in Space Library" to highlight key artifacts and playbooks in the curated Space Library.';

export const PICKER_ACCEPTED_FILE_EXTENSIONS =
  'image/*,video/*,audio/*,.pdf,.txt,.md,.csv,.json,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip';
