import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import {
  AssertValidUUID,
  EscapeSqlLiteral,
  NormalizeAttachmentMimeType,
  type AuthoritativeArtifactVersionRowInput,
  type AuthoritativeFileRowInput,
  type CommunityArtifactCollaborationMode,
  type CommunityArtifactModality,
  type CommunityAttachmentEntryType,
  type CommunityAttachmentItem,
  type CommunityAttachmentKind,
  type CommunitySpaceItemFolder,
  type CommunityVisibilityBand,
  type ForumAccessDecision,
  type ForumVisibilityBand,
} from '@mj-biz-apps/community-core';
import type { BaseEntity } from '@memberjunction/core';
import type {
  mjBizAppsCommunityForumEntity,
  mjBizAppsCommunityForumMemberEntity,
  mjBizAppsCommunityForumPostEntity,
  mjBizAppsCommunityForumRoleTypeEntity,
} from '@mj-biz-apps/community-entities';

export const COLLABORATION_SPACES_ENTITY = 'MJ_BizApps_Collaboration: Spaces';
export const COLLABORATION_SPACE_MEMBERS_ENTITY = 'MJ_BizApps_Collaboration: Space Members';
export const COLLABORATION_SPACE_ITEMS_ENTITY = 'MJ_BizApps_Collaboration: Space Items';
export const MJ_ARTIFACTS_ENTITY = 'MJ: Artifacts';
export const MJ_ARTIFACT_VERSIONS_ENTITY = 'MJ: Artifact Versions';
export const MJ_ARTIFACT_TYPES_ENTITY = 'MJ: Artifact Types';
// Note: `MJ: Files` column sets vary across MJ host versions (e.g., `Size` / `ContentSizeBytes` /
// `DownloadURL` / `Url` / `Content` vs. minimal `ID` / `Name` / `ContentType` / `ProviderKey` /
// `Status`), so `MJ: Files` queries omit `Fields` and raw rows / `ProviderKey` are never returned
// to callers directly — only sanitized `ResolveAuthoritativeFileUrl(...)` output is exposed.
export const MJ_FILES_ENTITY = 'MJ: Files';
export const MJ_ENTITIES_ENTITY = 'MJ: Entities';

export const DEFAULT_LIBRARY_PAGE_SIZE = 50;
export const MAX_LIBRARY_PAGE_SIZE = 100;
export const MAX_FORUMS_PER_SPACE = 200;
export const MAX_ATTACHMENTS_SCAN = 500;

export const PUBLICLY_READABLE_POST_STATUSES = new Set<mjBizAppsCommunityForumPostEntity['Status']>([
  'Published',
  'Answered',
  'Resolved',
]);

/**
 * Minimal structural view of `MJ_BizApps_Collaboration: Space Items` to avoid cross-package
 * `BaseEntity` type-identity mismatches in CI while retaining strict field typing.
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

export interface CollaborationSpaceRow {
  ID: string;
  OwnerID: string;
  Name?: string | null;
}

export interface CollaborationSpaceMemberRow {
  ID: string;
  SpaceID: string;
  UserID: string;
  Band: 'Shared' | 'Team';
  Status: 'Active' | 'Invited' | 'Removed';
}

export interface CollaborationSpaceItemRow {
  ID: string;
  SpaceID: string;
  EntityID: string;
  RecordID: string;
  Band: 'Shared' | 'Team';
  Folder: string | null;
  ArtifactVersionID: string | null;
  __mj_CreatedAt?: Date | string | null;
}

export interface ForumRow {
  ID: string;
  SpaceID: string;
  Name: string;
  VisibilityBand: ForumVisibilityBand;
  InheritsSpaceMembers: boolean;
  PostingPolicy: mjBizAppsCommunityForumEntity['PostingPolicy'];
  Status: mjBizAppsCommunityForumEntity['Status'];
}

export interface ForumMemberRow {
  ID: string;
  ForumID: string;
  UserID: string;
  ForumRoleTypeID: string;
  Status: mjBizAppsCommunityForumMemberEntity['Status'];
}

export type ForumRoleCapabilitiesRow = Pick<
  mjBizAppsCommunityForumRoleTypeEntity,
  'ID' | 'CanConfigureForum' | 'CanModerateQueue' | 'CanCreateRootPost' | 'CanReply'
>;

export interface ForumPostRow {
  ID: string;
  ForumID: string;
  ParentPostID: string | null;
  AuthorUserID: string | null;
  AuthorUser?: string | null;
  Title: string | null;
  VisibilityBand: CommunityVisibilityBand;
  Status: mjBizAppsCommunityForumPostEntity['Status'];
  IsLocked: boolean;
  __mj_CreatedAt?: Date | string | null;
}

export interface ForumPostAttachmentRow {
  ID: string;
  PostID: string;
  SpaceItemID: string;
  Caption: string | null;
  Sequence: number;
  __mj_CreatedAt?: Date | string | null;
}

export interface ForumArtifactPostRow {
  ID: string;
  ArtifactID: string;
  PinnedArtifactVersionID: string | null;
  SpaceItemID: string;
  ArtifactModality: CommunityArtifactModality;
  CollaborationMode: CommunityArtifactCollaborationMode;
  ShowInlinePreview: boolean;
}

export interface MJArtifactRow {
  ID: string;
  Name: string;
  TypeID: string;
  Type?: string | null;
}

export interface MJArtifactTypeRow {
  ID: string;
  Name: string;
  ContentType: string | null;
  IsEnabled?: boolean | null;
}

export interface MJArtifactEntityView extends BaseEntity {
  ID: string;
  Name: string;
  Description: string | null;
  TypeID: string;
  UserID: string;
  Visibility: 'Always' | 'System Only';
}

export interface MJArtifactVersionEntityView extends BaseEntity {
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
}

export interface MJArtifactVersionRow extends AuthoritativeArtifactVersionRowInput {
  ID: string;
  ArtifactID: string;
  VersionNumber: number;
  Name: string | null;
  ContentMode: string | null;
  Content: string | null;
  FileID: string | null;
  FileName: string | null;
  MimeType: string | null;
  ContentSizeBytes: number | null;
}

export interface MJFileRow extends AuthoritativeFileRowInput {
  ID: string;
  Name: string;
  ContentType: string | null;
  ProviderKey?: string | null;
  Status?: string | null;
}

export interface MJEntityRow {
  ID: string;
  Name: string;
}

export interface SpaceAccessResolution {
  spaceId: string;
  canReadSpace: boolean;
  canSeeTeamBand: boolean;
  isSpaceOpenForWrites: boolean;
  isOwner: boolean;
}

export interface AuthorizedForumContext {
  forum: ForumRow;
  decision: ForumAccessDecision;
  hasActiveForumMembership: boolean;
}

export interface AuthorizedPostContext {
  post: ForumPostRow;
  forumContext: AuthorizedForumContext;
  spaceAccess: SpaceAccessResolution;
}

export interface PersistArtifactAttachmentInput {
  kind: 'artifact';
  artifactId: string;
  artifactVersionId?: string | null;
  artifactName?: string | null;
  artifactTypeName?: string | null;
  caption?: string | null;
  sequence?: number;
  featureInLibrary?: boolean;
  existingSpaceItemId?: string | null;
  linkAsForumArtifactPost?: boolean;
  modality?: CommunityArtifactModality;
  collaborationMode?: CommunityArtifactCollaborationMode;
  showInlinePreview?: boolean;
}

export interface PersistFileAttachmentInput {
  kind: 'image' | 'video' | 'audio' | 'file';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url?: string | null;
  posterUrl?: string | null;
  durationSeconds?: number | null;
  fileId?: string | null;
  artifactVersionId?: string | null;
  caption?: string | null;
  sequence?: number;
  featureInLibrary?: boolean;
  existingSpaceItemId?: string | null;
}

export type PersistCommunityAttachmentInput =
  | PersistArtifactAttachmentInput
  | PersistFileAttachmentInput;

export interface PersistPostAttachmentsParams {
  postId: string;
  attachments: ReadonlyArray<PersistCommunityAttachmentInput>;
  entryType?: CommunityAttachmentEntryType;
  contextUser: UserInfo;
  /** Deprecated: pre-existing SpaceItems are restored to their snapshot rather than deleted on failure. */
  cleanupSpaceItemOnFailure?: boolean;
  /** Must be explicitly true (alongside Space owner or Forum moderator privileges) to promote a Team SpaceItem to Shared. */
  allowBandPromotion?: boolean;
}

export interface UpdateAttachmentLibraryStateParams {
  postId: string;
  attachmentId: string;
  featureInLibrary?: boolean;
  caption?: string | null;
  sequence?: number;
  contextUser: UserInfo;
}

export interface UpdateAttachmentLibraryStateResult {
  attachmentId: string;
  spaceItemId: string;
  featureInLibrary: boolean;
  folder: CommunitySpaceItemFolder;
  caption: string | null;
  sequence: number;
}

export interface QuerySpaceMediaLibraryParams {
  spaceId: string;
  contextUser: UserInfo;
  folder?: 'Library' | 'Post Media' | 'All';
  kind?: CommunityAttachmentKind;
  forumId?: string;
  searchText?: string;
  maxRows?: number;
  startRow?: number;
}

export interface SpaceMediaLibraryQueryResult {
  items: CommunityAttachmentItem[];
  totalCount: number;
  hasMore: boolean;
}

export interface PreparedArtifactAttachment {
  kind: 'artifact';
  artifactId: string;
  artifactVersionId: string | null;
  artifactName: string;
  artifactTypeName: string;
  previewContent: string | null;
  contentType: string | null;
  versionNumber: number | null;
  sizeBytes: number;
  targetEntityId: string;
  targetRecordId: string;
  existingSpaceItemId: string | null;
  folder: CommunitySpaceItemFolder;
  featureInLibrary: boolean;
  band: CommunityVisibilityBand;
  caption: string | null;
  sequence: number;
  linkAsForumArtifactPost: boolean;
  modality: CommunityArtifactModality;
  collaborationMode: CommunityArtifactCollaborationMode;
  showInlinePreview: boolean;
}

export interface PreparedFileAttachment {
  kind: 'image' | 'video' | 'audio' | 'file';
  fileId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  posterUrl: string | null;
  durationSeconds: number | null;
  artifactId: string | null;
  artifactVersionId: string | null;
  artifactTypeId: string | null;
  needsCreateArtifact: boolean;
  artifactsEntityId: string;
  targetEntityId: string;
  targetRecordId: string;
  existingSpaceItemId: string | null;
  folder: CommunitySpaceItemFolder;
  featureInLibrary: boolean;
  band: CommunityVisibilityBand;
  caption: string | null;
  sequence: number;
}

export type PreparedAttachment = PreparedArtifactAttachment | PreparedFileAttachment;

export function requireValidContextUser(contextUser: UserInfo | null | undefined, actionLabel: string): string {
  if (!contextUser || !contextUser.ID) {
    throw new Error(`${actionLabel} requires an authenticated contextUser.`);
  }
  return AssertValidUUID(contextUser.ID, 'contextUser.ID');
}

export function buildSqlInUuidList(ids: ReadonlyArray<string>, label: string): string {
  const valid = ids.map((id, idx) => AssertValidUUID(id, `${label}[${idx}]`));
  return valid.map((id) => `'${id}'`).join(', ');
}

export function extractRecordUuid(recordId: string): string | null {
  const trimmed = recordId.trim();
  const raw = trimmed.toLowerCase().startsWith('id|') ? trimmed.slice(3).trim() : trimmed;
  try {
    return AssertValidUUID(raw, 'RecordID');
  } catch {
    return null;
  }
}

export async function resolveArtifactTypeIdForKind(
  rv: Pick<RunView, 'RunView'>,
  kind: 'image' | 'video' | 'audio' | 'file',
  mimeType: string,
  contextUser: UserInfo,
): Promise<string> {
  const resolved = await tryResolveArtifactTypeIdForKind(rv, kind, mimeType, contextUser);
  if (!resolved) {
    throw new Error(
      `No enabled MJ: Artifact Types record was found to durably store "${kind}" (${mimeType}) attachment.`,
    );
  }
  return resolved;
}

export async function tryResolveArtifactTypeIdForKind(
  rv: Pick<RunView, 'RunView'>,
  kind: 'image' | 'video' | 'audio' | 'file',
  mimeType: string,
  contextUser: UserInfo,
): Promise<string | null> {
  const res = await rv.RunView<MJArtifactTypeRow>(
    {
      EntityName: MJ_ARTIFACT_TYPES_ENTITY,
      ExtraFilter: 'IsEnabled = 1',
      Fields: ['ID', 'Name', 'ContentType', 'IsEnabled'],
      ResultType: 'simple',
      MaxRows: 100,
    },
    contextUser,
  );
  const rows = res?.Success ? res.Results ?? [] : [];
  if (rows.length === 0) {
    return null;
  }

  const normalizedMime = NormalizeAttachmentMimeType(mimeType);
  const exactMime = rows.find(
    (r) => r.ContentType && NormalizeAttachmentMimeType(r.ContentType) === normalizedMime,
  );
  if (exactMime) return exactMime.ID;

  const preferredNamesByKind: Record<'image' | 'video' | 'audio' | 'file', string[]> = {
    image: ['image'],
    video: ['video', 'video production'],
    audio: ['audio'],
    file: ['generic binary', 'file', 'document'],
  };
  const preferredNames = preferredNamesByKind[kind];
  for (const targetName of preferredNames) {
    const byName = rows.find((r) => r.Name.trim().toLowerCase() === targetName);
    if (byName) return byName.ID;
  }

  const wildcardMime = rows.find(
    (r) => r.ContentType && r.ContentType.trim().toLowerCase() === `${kind}/*`,
  );
  if (wildcardMime) return wildcardMime.ID;

  const genericBinary = rows.find((r) => r.Name.trim().toLowerCase() === 'generic binary');
  return genericBinary?.ID ?? rows[0].ID;
}

export async function resolveEntityId(md: Metadata, entityName: string, contextUser: UserInfo): Promise<string> {
  if (typeof md.EntityByName === 'function') {
    const entityInfo = md.EntityByName(entityName);
    if (entityInfo?.ID) {
      return entityInfo.ID;
    }
  }
  const res = await new RunView().RunView<MJEntityRow>(
    {
      EntityName: MJ_ENTITIES_ENTITY,
      ExtraFilter: `Name = '${EscapeSqlLiteral(entityName)}'`,
      Fields: ['ID', 'Name'],
      ResultType: 'simple',
      MaxRows: 1,
    },
    contextUser,
  );
  const id = res?.Success ? res.Results?.[0]?.ID : null;
  if (!id) {
    throw new Error(`Required entity metadata "${entityName}" could not be resolved.`);
  }
  return id;
}

export async function tryResolveEntityId(
  md: Metadata,
  entityName: string,
  contextUser: UserInfo,
): Promise<string | null> {
  try {
    return await resolveEntityId(md, entityName, contextUser);
  } catch {
    return null;
  }
}
