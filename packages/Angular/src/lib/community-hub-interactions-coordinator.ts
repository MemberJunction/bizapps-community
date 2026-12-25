import { CompositeKey, Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { AssertValidUUID, type CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumPostEntity,
  type mjBizAppsCommunityForumPostReactionEntity,
  type mjBizAppsCommunityForumPostTagEntity,
  type mjBizAppsCommunityForumQuestionPostEntity,
} from '@mj-biz-apps/community-entities';
import type { DraftCommunityAttachment } from './community-attachment-picker.ts';
import { createClientAttachmentPersister } from './community-hub-attachment-persister.ts';
import { loadRepliesForRootPost } from './community-hub-attachments-loader.ts';
import {
  BuildCommonsStreamItems,
  PersistAskSharePost,
  PersistDetailReply,
  ToggleReactionViaProvider,
  type AskShareEntryType,
  type AuthorizedForumOption,
  type CommunityCommonsItem,
  type CommunityCommonsReply,
  type CommunitySpaceFilterId,
  type LiveForumTopicTagRow,
  type PersistAskShareResult,
} from './community-hub-commons.ts';
import type {
  CommunityHubFeedPost,
  CommunityHubIdeaItem,
  CommunityHubLivingDocItem,
  CommunityHubQACanonItem,
} from './community-hub-models.ts';
import {
  CreateForumQuestionPostGraphQLAdapter,
  ResolveCommunityGraphQLExecutor,
} from './community-hub-mutations.ts';
import { ensurePostTypesLoaded } from './community-hub-qa-ideation.ts';

export function buildMergedCommonsItems(params: {
  feedPosts: ReadonlyArray<CommunityHubFeedPost>;
  qaCanonItems: ReadonlyArray<CommunityHubQACanonItem>;
  ideationItems: ReadonlyArray<CommunityHubIdeaItem>;
  livingDocItems: ReadonlyArray<CommunityHubLivingDocItem>;
  userAddedCommonsItems: ReadonlyArray<CommunityCommonsItem>;
  isOfflineDemoMode: boolean;
  upvotedPostIds: ReadonlySet<string>;
  repliesByRootPostId: ReadonlyMap<string, CommunityCommonsReply[]>;
  tagNamesByPostId: ReadonlyMap<string, string[]>;
  attachmentsByPostId: ReadonlyMap<string, CommunityAttachmentItem[]>;
  spaceNameById: ReadonlyMap<string, string>;
  forumSpaceIdByForumId: ReadonlyMap<string, string>;
}): CommunityCommonsItem[] {
  const enrich = (id: string) => {
    const key = id.toLowerCase();
    return {
      upvotedByMe: params.upvotedPostIds.has(key),
      replies: params.repliesByRootPostId.get(key),
      tags: params.isOfflineDemoMode ? undefined : (params.tagNamesByPostId.get(key) ?? []),
      attachments: params.attachmentsByPostId.get(key),
    };
  };

  const feedPosts = params.feedPosts.map((p) => {
    const enriched = enrich(p.id);
    return {
      ...p,
      upvoteCount: p.reactionScore ?? 0,
      replyCount: p.replyCount ?? 0,
      ...enriched,
      attachments: enriched.attachments ?? p.attachments,
    };
  });

  const qaCanonItems = params.qaCanonItems.map((qa) => {
    const enriched = enrich(qa.id);
    return {
      ...qa,
      upvoteCount: qa.reactionScore ?? 0,
      replyCount: qa.replyCount ?? 0,
      ...enriched,
      attachments: enriched.attachments ?? qa.attachments,
    };
  });

  const ideationItems = params.ideationItems.map((idea) => {
    const enriched = enrich(idea.id);
    return {
      ...idea,
      ...enriched,
      attachments: enriched.attachments ?? idea.attachments,
    };
  });

  const livingDocItems = params.livingDocItems.map((doc) => {
    const enriched = enrich(doc.id);
    return {
      ...doc,
      upvoteCount: doc.reactionScore ?? 0,
      replyCount: doc.replyCount ?? 0,
      ...enriched,
      attachments: enriched.attachments ?? doc.attachments,
    };
  });

  const built = BuildCommonsStreamItems({
    feedPosts,
    qaCanonItems,
    ideationItems,
    livingDocItems,
    includeDemoFixtures: params.isOfflineDemoMode,
    spaceNameById: params.isOfflineDemoMode ? undefined : params.spaceNameById,
    forumSpaceIdByForumId: params.isOfflineDemoMode ? undefined : params.forumSpaceIdByForumId,
  });

  const seen = new Set<string>();
  const seenSourcePostIds = new Set<string>();
  return [...params.userAddedCommonsItems, ...built].filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }
    if (item.sourcePostId && seenSourcePostIds.has(item.sourcePostId)) {
      return false;
    }
    seen.add(item.id);
    if (item.sourcePostId) {
      seenSourcePostIds.add(item.sourcePostId);
    }
    return true;
  });
}

export async function toggleCommonsItemUpvote(item: CommunityCommonsItem) {
  const provider = Metadata.Provider;
  const user: UserInfo | undefined = provider?.CurrentUser;
  const hasSession = Boolean(provider && user);

  return ToggleReactionViaProvider({
    item,
    isOfflineDemoMode: !provider,
    currentUserId: user?.ID ?? null,
    findExistingReactionId: hasSession
      ? async (postId, userId, kind) => {
          const res = await RunView.FromMetadataProvider(provider!).RunView<{ ID: string }>(
            {
              EntityName: COMMUNITY_ENTITY_NAMES.ForumPostReactions,
              ExtraFilter:
                `PostID = '${AssertValidUUID(postId, 'postId')}'` +
                ` AND UserID = '${AssertValidUUID(userId, 'userId')}'` +
                ` AND ReactionKind = '${kind}'`,
              Fields: ['ID'],
              ResultType: 'simple',
              MaxRows: 1,
            },
            user,
          );
          if (!res?.Success) {
            throw new Error(res?.ErrorMessage || 'Failed to look up reaction state.');
          }
          return res.Results?.[0]?.ID ?? null;
        }
      : null,
    loadReactionEntityById: hasSession
      ? (reactionId) =>
          new Metadata().GetEntityObject<mjBizAppsCommunityForumPostReactionEntity>(
            COMMUNITY_ENTITY_NAMES.ForumPostReactions,
            CompositeKey.FromID(AssertValidUUID(reactionId, 'reactionId')),
            user,
          )
      : null,
    createReactionEntity: hasSession
      ? () =>
          new Metadata().GetEntityObject<mjBizAppsCommunityForumPostReactionEntity>(
            COMMUNITY_ENTITY_NAMES.ForumPostReactions,
            user,
          )
      : null,
    refreshPostReactionScore: hasSession
      ? async (postId) => {
          const res = await RunView.FromMetadataProvider(provider!).RunView<{
            ReactionScore: number | null;
          }>(
            {
              EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
              ExtraFilter: `ID = '${AssertValidUUID(postId, 'postId')}'`,
              Fields: ['ReactionScore'],
              ResultType: 'simple',
              MaxRows: 1,
            },
            user,
          );
          return res?.Success ? (res.Results?.[0]?.ReactionScore ?? null) : null;
        }
      : null,
  });
}

export async function submitDetailReplyViaHub(params: {
  item: CommunityCommonsItem;
  text: string;
  drafts: ReadonlyArray<DraftCommunityAttachment>;
  authorizedForums: ReadonlyArray<AuthorizedForumOption>;
  forumSpaceIdByForumId: ReadonlyMap<string, string>;
  postTypeIdByCode: Map<string, string>;
  authoredPostIds: Set<string>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
}) {
  const provider = Metadata.Provider;
  const user: UserInfo | undefined = provider?.CurrentUser;
  const offlineOnly = !provider;
  if (!offlineOnly && user) {
    await ensurePostTypesLoaded(params.postTypeIdByCode, user).catch(() => undefined);
  }
  const mappedSpaceId = params.item.forumId
    ? params.forumSpaceIdByForumId.get(params.item.forumId.toLowerCase())
    : null;
  const targetSpaceId = offlineOnly ? params.item.spaceId : (mappedSpaceId ?? params.item.spaceId);
  const rv = provider ? RunView.FromMetadataProvider(provider) : new RunView();
  const forumTypeCode = params.authorizedForums.find((forum) =>
    UUIDsEqual(forum.id, params.item.forumId),
  )?.forumTypeCode;

  return PersistDetailReply({
    forumTypeCode,
    item: params.item,
    replyBody: params.text,
    authorName: user?.Name || 'Community Member',
    isOfflineDemoMode: offlineOnly,
    postTypeIdByCode: params.postTypeIdByCode,
    currentUserId: user?.ID ?? null,
    spaceId: targetSpaceId,
    draftAttachments: params.drafts,
    persistAttachments: createClientAttachmentPersister(user, offlineOnly, params.attachmentsByPostId),
    createForumPostEntity:
      provider && user
        ? () =>
            new Metadata().GetEntityObject<mjBizAppsCommunityForumPostEntity>(
              COMMUNITY_ENTITY_NAMES.ForumPosts,
              user,
            )
        : null,
    reloadThreadReplies:
      provider && user
        ? (rootPostId) =>
            loadRepliesForRootPost({
              rv,
              user,
              rootPostId,
              authoredPostIds: params.authoredPostIds,
              attachmentsByPostId: params.attachmentsByPostId,
            })
        : null,
  });
}

export async function submitAskShareViaHub(params: {
  entryType: AskShareEntryType;
  title: string;
  spaceId: CommunitySpaceFilterId;
  body: string;
  tagsInput: string;
  targetForumId: string;
  allowedForumIDs: ReadonlyArray<string>;
  authorizedForums: ReadonlyArray<AuthorizedForumOption>;
  postTypeIdByCode: Map<string, string>;
  isOfflineDemoMode: boolean;
  selectedTopicTagIds: ReadonlyArray<string>;
  topicTags: ReadonlyArray<LiveForumTopicTagRow>;
  draftAttachments: ReadonlyArray<DraftCommunityAttachment>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
}): Promise<PersistAskShareResult> {
  const provider = Metadata.Provider;
  const user: UserInfo | undefined = provider?.CurrentUser;
  const offlineOnly = !provider;
  if (!params.isOfflineDemoMode && provider && user) {
    await ensurePostTypesLoaded(params.postTypeIdByCode, user).catch(() => undefined);
  }
  return PersistAskSharePost({
    draft: {
      entryType: params.entryType,
      title: params.title,
      spaceId: params.spaceId,
      body: params.body,
      tagsInput: params.tagsInput,
    },
    isOfflineDemoMode: offlineOnly,
    targetForumId: params.targetForumId,
    allowedForumIDs: params.allowedForumIDs,
    authorizedForums: params.authorizedForums,
    postTypeIdByCode: params.postTypeIdByCode,
    currentUserId: user?.ID,
    authorName: user?.Name || 'Community Member',
    selectedTopicTagIds: params.selectedTopicTagIds,
    topicTags: params.topicTags,
    draftAttachments: params.draftAttachments,
    persistAttachments: createClientAttachmentPersister(user, offlineOnly, params.attachmentsByPostId),
    createForumPostEntity:
      provider && user
        ? () =>
            new Metadata().GetEntityObject<mjBizAppsCommunityForumPostEntity>(
              COMMUNITY_ENTITY_NAMES.ForumPosts,
              user,
            )
        : null,
    createQuestionPostEntity:
      provider && user
        ? async () => {
            const gqlExecutor = ResolveCommunityGraphQLExecutor(provider);
            if (gqlExecutor) {
              return CreateForumQuestionPostGraphQLAdapter(gqlExecutor);
            }
            return new Metadata().GetEntityObject<mjBizAppsCommunityForumQuestionPostEntity>(
              COMMUNITY_ENTITY_NAMES.ForumQuestionPosts,
              user,
            );
          }
        : null,
    createPostTagEntity:
      provider && user
        ? () =>
            new Metadata().GetEntityObject<mjBizAppsCommunityForumPostTagEntity>(
              COMMUNITY_ENTITY_NAMES.ForumPostTags,
              user,
            )
        : null,
  });
}

export type TagKeydownAction =
  | { type: 'none' }
  | { type: 'highlight'; index: number }
  | { type: 'select'; tag: LiveForumTopicTagRow }
  | { type: 'close' }
  | { type: 'pop' };

export function resolveTagKeydownAction(params: {
  key: string;
  suggestions: ReadonlyArray<LiveForumTopicTagRow>;
  menuOpen: boolean;
  highlightIndex: number;
  tagsInput: string;
  selectedTagIds: ReadonlyArray<string>;
}): TagKeydownAction {
  const { key, suggestions } = params;
  if ((key === 'ArrowDown' || key === 'ArrowUp') && suggestions.length > 0) {
    const delta = key === 'ArrowDown' ? 1 : -1;
    const next = (params.highlightIndex + delta + suggestions.length) % suggestions.length;
    return { type: 'highlight', index: next };
  }
  if (key === 'Enter' && params.menuOpen) {
    const chosen = suggestions[params.highlightIndex] ?? suggestions[0];
    return chosen ? { type: 'select', tag: chosen } : { type: 'none' };
  }
  if (key === ',' && suggestions.length > 0) {
    const lastCommaIdx = params.tagsInput.lastIndexOf(',');
    const rawToken =
      lastCommaIdx >= 0 ? params.tagsInput.slice(lastCommaIdx + 1) : params.tagsInput;
    const token = rawToken.trim().replace(/^#+/, '').trim().toLowerCase();
    const exact = suggestions.find(
      (t) =>
        t.Name.trim().toLowerCase() === token ||
        (t.Slug?.trim().toLowerCase() ?? '') === token,
    );
    return exact ? { type: 'select', tag: exact } : { type: 'none' };
  }
  if (key === 'Escape' && params.menuOpen) {
    return { type: 'close' };
  }
  if (key === 'Backspace' && params.tagsInput === '' && params.selectedTagIds.length > 0) {
    return { type: 'pop' };
  }
  return { type: 'none' };
}
