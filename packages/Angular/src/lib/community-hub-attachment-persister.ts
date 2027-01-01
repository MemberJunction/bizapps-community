import { Metadata, RunView, type BaseEntity, type UserInfo } from '@memberjunction/core';
import {
  EscapeSqlLiteral,
  type CommunityAttachmentItem,
} from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumPostAttachmentEntity,
} from '@mj-biz-apps/community-entities';
import {
  AuthorizeClientPostAttachmentWrite,
  LoadArtifactFilings,
  PersistPostAttachmentsFromClient,
  ResolveClientArtifactTypeId,
  type CollaborationSpaceItemEntityView,
  type DraftCommunityAttachment,
  type MJArtifactEntityLike,
  type MJArtifactVersionEntityLike,
} from './community-attachment-picker.ts';

export function createClientAttachmentPersister(
  user: UserInfo | undefined,
  isOfflineDemoMode: boolean,
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>,
) {
  const md = new Metadata();
  const rv = Metadata.Provider ? RunView.FromMetadataProvider(Metadata.Provider) : new RunView();
  return async (params: {
    postId: string;
    spaceId: string;
    drafts: ReadonlyArray<DraftCommunityAttachment>;
  }) => {
    const outcome = await PersistPostAttachmentsFromClient({
      postId: params.postId,
      spaceId: params.spaceId,
      drafts: params.drafts,
      isOfflineDemoMode,
      currentUserId: user?.ID ?? null,
      authorName: user?.Name || 'Community Member',
      loadFilings: user ? (entityId, ids) => LoadArtifactFilings(rv, user, entityId, ids) : undefined,
      authorizePostWrite: !isOfflineDemoMode && user
        ? ({ postId, spaceId, drafts }) =>
            AuthorizeClientPostAttachmentWrite({
              rv,
              postId,
              spaceId,
              user,
              incomingDrafts: drafts,
            })
        : null,
      resolveEntityId: !isOfflineDemoMode && user
        ? async (entityName: string) => {
            if (typeof md.EntityByName === 'function') {
              const info = md.EntityByName(entityName);
              if (info?.ID) return info.ID;
            }
            const res = await rv.RunView<{ ID: string }>(
              {
                EntityName: 'MJ: Entities',
                ExtraFilter: `Name = '${EscapeSqlLiteral(entityName)}'`,
                Fields: ['ID'],
                ResultType: 'simple',
                MaxRows: 1,
              },
              user,
            );
            return res?.Success ? res.Results?.[0]?.ID ?? null : null;
          }
        : null,
      resolveArtifactTypeId: !isOfflineDemoMode && user
        ? (kind, mimeType) => ResolveClientArtifactTypeId(rv, kind, mimeType, user)
        : null,
      createArtifactEntity: !isOfflineDemoMode && user
        ? () => md.GetEntityObject<MJArtifactEntityLike & BaseEntity>('MJ: Artifacts', user)
        : null,
      createArtifactVersionEntity: !isOfflineDemoMode && user
        ? () => md.GetEntityObject<MJArtifactVersionEntityLike & BaseEntity>('MJ: Artifact Versions', user)
        : null,
      createSpaceItemEntity: !isOfflineDemoMode && user
        ? () => md.GetEntityObject<CollaborationSpaceItemEntityView>('MJ_BizApps_Collaboration: Space Items', user)
        : null,
      createForumPostAttachmentEntity: !isOfflineDemoMode && user
        ? () => md.GetEntityObject<mjBizAppsCommunityForumPostAttachmentEntity>(COMMUNITY_ENTITY_NAMES.ForumPostAttachments, user)
        : null,
    });

    if (outcome.success && outcome.persistedAttachments.length > 0) {
      attachmentsByPostId.set(params.postId.toLowerCase(), [...outcome.persistedAttachments]);
    }

    return {
      success: outcome.success,
      errorMessage: outcome.errorMessage,
      persistedAttachments: outcome.persistedAttachments,
    };
  };
}
