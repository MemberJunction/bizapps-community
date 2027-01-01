import { UUIDsEqual } from '@memberjunction/global';
import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import {
  ConvertDraftsToCommunityAttachments,
  ValidateDraftAttachmentsForSubmit,
} from './community-attachment-picker.ts';
import {
  IsForumCompatibleWithAskShareEntryType,
  ResolveAskSharePostTypeCode,
  ResolveAuthorizedForumTarget,
} from './community-hub-commons.directory.ts';
import {
  extractEntitySaveError,
  rollbackCreatedEntities,
} from './community-hub-commons.fixtures.ts';
import {
  CreateAskShareStreamItem,
  ValidateAskShareDraft,
} from './community-hub-commons.actions.ts';
import type {
  AskShareDraft,
  AskSharePostEntityLike,
  AskSharePostTagEntityLike,
  AskShareQuestionPostEntityLike,
  LiveForumTopicTagRow,
  PersistAskShareParams,
  PersistAskShareResult,
} from './community-hub-commons.types.ts';

function resolveMatchedTopicTagsForPost(params: {
  tagsInput: string;
  selectedTopicTagIds?: ReadonlyArray<string>;
  topicTags?: ReadonlyArray<LiveForumTopicTagRow>;
  forumSpaceId: string | null;
}): Array<{ id: string; name: string }> {
  const catalog = params.topicTags ?? [];
  const candidates = params.forumSpaceId
    ? catalog.filter((t) => !t.SpaceID || UUIDsEqual(t.SpaceID, params.forumSpaceId!))
    : catalog;
  const resolved = new Map<string, { id: string; name: string }>();

  for (const selectedId of params.selectedTopicTagIds ?? []) {
    const trimmed = selectedId.trim();
    if (!trimmed) continue;
    const match = candidates.find((t) => UUIDsEqual(t.ID, trimmed));
    if (match) {
      resolved.set(match.ID.toLowerCase(), { id: match.ID, name: match.Name });
    }
  }

  const parsedTokens = params.tagsInput
    .split(',')
    .map((t) => t.trim().replace(/^#+/, '').trim())
    .filter(Boolean);
  for (const token of parsedTokens) {
    const lower = token.toLowerCase();
    const normalizedSlug = lower.replace(/\s+/g, '-');
    const match = candidates.find(
      (t) =>
        t.Name.trim().toLowerCase() === lower ||
        (t.Slug?.trim().toLowerCase() ?? '') === lower ||
        (t.Slug?.trim().toLowerCase() ?? '') === normalizedSlug,
    );
    if (match) {
      resolved.set(match.ID.toLowerCase(), { id: match.ID, name: match.Name });
    }
  }

  return Array.from(resolved.values());
}

export async function PersistAskSharePost(params: PersistAskShareParams): Promise<PersistAskShareResult> {
  const validation = ValidateAskShareDraft(params.draft);
  if (!validation.valid) {
    return {
      success: false,
      validationErrors: validation.errors,
      errorMessage: null,
      persistedPostId: null,
      resolvedForumId: null,
      createdItem: null,
    };
  }

  const draftAttachments = params.draftAttachments ?? [];
  if (draftAttachments.length > 0) {
    const attValidation = ValidateDraftAttachmentsForSubmit(draftAttachments);
    if (!attValidation.valid) {
      return {
        success: false,
        validationErrors: {},
        errorMessage: attValidation.errors.join(' '),
        persistedPostId: null,
        resolvedForumId: null,
        createdItem: null,
      };
    }
  }

  const matchedForum = params.authorizedForums?.find(
    (f) => f.id.trim().toLowerCase() === (params.targetForumId ?? '').trim().toLowerCase(),
  );
  const resolvedDraft: AskShareDraft = matchedForum
    ? { ...params.draft, spaceId: matchedForum.dbSpaceId ?? matchedForum.spaceId }
    : params.draft;

  if (params.isOfflineDemoMode) {
    const demoItem = CreateAskShareStreamItem(
      resolvedDraft,
      params.authorName || 'Community Member',
      'Demo Member',
    );
    if (draftAttachments.length > 0) {
      if (params.persistAttachments) {
        const attRes = await params.persistAttachments({
          postId: demoItem.sourcePostId,
          spaceId: resolvedDraft.spaceId,
          drafts: draftAttachments,
        });
        if (!attRes.success) {
          return {
            success: false,
            validationErrors: {},
            errorMessage: attRes.errorMessage ?? 'Failed to attach files in offline demo mode.',
            persistedPostId: null,
            resolvedForumId: null,
            createdItem: null,
          };
        }
        demoItem.attachments = attRes.persistedAttachments;
      } else {
        demoItem.attachments = ConvertDraftsToCommunityAttachments({
          drafts: draftAttachments,
          spaceId: resolvedDraft.spaceId,
          postId: demoItem.sourcePostId,
          authorUserId: params.currentUserId,
          authorName: params.authorName || 'Community Member',
        });
      }
    }
    return {
      success: true,
      validationErrors: {},
      errorMessage: null,
      persistedPostId: null,
      resolvedForumId: null,
      createdItem: demoItem,
    };
  }

  const targetTrimmed = (params.targetForumId ?? '').trim();
  if (!targetTrimmed) {
    return {
      success: false,
      validationErrors: {},
      errorMessage: 'No authorized publication forum is selected — cannot publish post.',
      persistedPostId: null,
      resolvedForumId: null,
      createdItem: null,
    };
  }

  const authorizedForumId = ResolveAuthorizedForumTarget(targetTrimmed, params.allowedForumIDs);
  if (!authorizedForumId) {
    return {
      success: false,
      validationErrors: {},
      errorMessage: 'Selected publication destination is not an authorized forum for this workspace.',
      persistedPostId: null,
      resolvedForumId: null,
      createdItem: null,
    };
  }

  if (matchedForum && !IsForumCompatibleWithAskShareEntryType(matchedForum, params.draft.entryType)) {
    return {
      success: false,
      validationErrors: {},
      errorMessage: `Forum "${matchedForum.name}" does not accept "${params.draft.entryType}" entries. Choose a compatible publication forum.`,
      persistedPostId: null,
      resolvedForumId: authorizedForumId,
      createdItem: null,
    };
  }

  const typeCode = ResolveAskSharePostTypeCode(params.draft.entryType);
  const postTypeId = params.postTypeIdByCode.get(typeCode.toLowerCase()) ?? null;
  if (!postTypeId) {
    return {
      success: false,
      validationErrors: {},
      errorMessage: `PostType "${typeCode}" is not configured — cannot publish entry.`,
      persistedPostId: null,
      resolvedForumId: authorizedForumId,
      createdItem: null,
    };
  }

  if (!params.currentUserId || !params.createForumPostEntity) {
    return {
      success: false,
      validationErrors: {},
      errorMessage: 'Active session user or metadata provider is unavailable — cannot publish post.',
      persistedPostId: null,
      resolvedForumId: authorizedForumId,
      createdItem: null,
    };
  }

  if (params.draft.entryType === 'Question' && !params.createQuestionPostEntity) {
    return {
      success: false,
      validationErrors: {},
      errorMessage: 'Question subtype provider is unavailable — cannot publish question.',
      persistedPostId: null,
      resolvedForumId: authorizedForumId,
      createdItem: null,
    };
  }

  const matchedTopicTags = resolveMatchedTopicTagsForPost({
    tagsInput: params.draft.tagsInput,
    selectedTopicTagIds: params.selectedTopicTagIds,
    topicTags: params.topicTags,
    forumSpaceId: matchedForum?.dbSpaceId?.trim() || null,
  });

  let savedPostId: string | null = null;
  let savedPostEntity: AskSharePostEntityLike | null = null;
  let savedQuestionEntity: AskShareQuestionPostEntityLike | null = null;
  const savedTagEntities: AskSharePostTagEntityLike[] = [];
  let persistedAttachments: CommunityAttachmentItem[] = [];
  try {
    const post = await params.createForumPostEntity();
    if (!post) {
      return {
        success: false,
        validationErrors: {},
        errorMessage: 'Could not instantiate Forum Post entity — draft was preserved.',
        persistedPostId: null,
        resolvedForumId: authorizedForumId,
        createdItem: null,
      };
    }

    post.ForumID = authorizedForumId;
    post.AuthorUserID = params.currentUserId;
    post.PostTypeID = postTypeId;
    post.Title = params.draft.title.trim();
    post.BodyMarkdown = params.draft.body.trim();
    post.Status = 'Published';

    const saved = await post.Save();
    if (!saved) {
      const serverReason = extractEntitySaveError(post);
      return {
        success: false,
        validationErrors: {},
        errorMessage: serverReason
          ? `Failed to save Forum Post: ${serverReason}`
          : 'Failed to save Forum Post on server — draft was preserved so nothing was lost.',
        persistedPostId: null,
        resolvedForumId: authorizedForumId,
        createdItem: null,
      };
    }
    savedPostEntity = post;
    savedPostId = post.ID;

    if (params.draft.entryType === 'Question' && params.createQuestionPostEntity) {
      const qPost = await params.createQuestionPostEntity();
      if (!qPost) {
        await savedPostEntity.Delete?.().catch(() => false);
        return {
          success: false,
          validationErrors: {},
          errorMessage: 'Could not instantiate Question subtype entity — rolled back base post.',
          persistedPostId: null,
          resolvedForumId: authorizedForumId,
          createdItem: null,
        };
      }
      qPost.ID = savedPostId;
      const qSaved = await qPost.Save();
      if (!qSaved) {
        const qReason = extractEntitySaveError(qPost);
        await savedPostEntity.Delete?.().catch(() => false);
        return {
          success: false,
          validationErrors: {},
          errorMessage: qReason
            ? `Failed to save Question subtype: ${qReason} — rolled back base post.`
            : 'Failed to save Question subtype entity — rolled back base post.',
          persistedPostId: null,
          resolvedForumId: authorizedForumId,
          createdItem: null,
        };
      }
      savedQuestionEntity = qPost;
    }

    if (matchedTopicTags.length > 0 && params.createPostTagEntity) {
      for (const topicTag of matchedTopicTags) {
        const postTag = await params.createPostTagEntity();
        if (!postTag) {
          for (const createdTag of savedTagEntities.reverse()) {
            await createdTag.Delete?.().catch(() => false);
          }
          await savedQuestionEntity?.Delete?.().catch(() => false);
          await savedPostEntity.Delete?.().catch(() => false);
          return {
            success: false,
            validationErrors: {},
            errorMessage: `Could not attach topic tag "${topicTag.name}" — rolled back post.`,
            persistedPostId: null,
            resolvedForumId: authorizedForumId,
            createdItem: null,
          };
        }
        postTag.PostID = savedPostId;
        postTag.TopicTagID = topicTag.id;
        postTag.AssignedByAI = false;
        const tagSaved = await postTag.Save();
        if (!tagSaved) {
          const tagReason = extractEntitySaveError(postTag);
          for (const createdTag of savedTagEntities.reverse()) {
            await createdTag.Delete?.().catch(() => false);
          }
          await savedQuestionEntity?.Delete?.().catch(() => false);
          await savedPostEntity.Delete?.().catch(() => false);
          return {
            success: false,
            validationErrors: {},
            errorMessage: tagReason
              ? `Failed saving topic tag "${topicTag.name}": ${tagReason} — rolled back post.`
              : `Failed saving topic tag "${topicTag.name}" — rolled back post.`,
            persistedPostId: null,
            resolvedForumId: authorizedForumId,
            createdItem: null,
          };
        }
        savedTagEntities.push(postTag);
      }
    }

    if (draftAttachments.length > 0) {
      const targetSpaceId = matchedForum?.dbSpaceId?.trim() || '';
      if (!params.persistAttachments || !targetSpaceId) {
        const rollbackFailures = await rollbackCreatedEntities([
          ...[...savedTagEntities].reverse().map((entity, idx) => ({ label: `ForumPostTag[${idx}]`, entity })),
          { label: 'ForumQuestionPost', entity: savedQuestionEntity },
          { label: 'ForumPost', entity: savedPostEntity },
        ]);
        const rollbackSuffix =
          rollbackFailures.length > 0 ? ` (Rollback cleanup failed: ${rollbackFailures.join('; ')})` : '';
        return {
          success: false,
          validationErrors: {},
          errorMessage:
            `Target Space or attachment persistence provider is unavailable — rolled back post so attachments are not dropped.${rollbackSuffix}`,
          persistedPostId: null,
          resolvedForumId: authorizedForumId,
          createdItem: null,
        };
      }

      const attOutcome = await params.persistAttachments({
        postId: savedPostId,
        spaceId: targetSpaceId,
        drafts: draftAttachments,
      });
      if (!attOutcome.success) {
        const rollbackFailures = await rollbackCreatedEntities([
          ...[...savedTagEntities].reverse().map((entity, idx) => ({ label: `ForumPostTag[${idx}]`, entity })),
          { label: 'ForumQuestionPost', entity: savedQuestionEntity },
          { label: 'ForumPost', entity: savedPostEntity },
        ]);
        const rollbackSuffix =
          rollbackFailures.length > 0 ? ` (Rollback cleanup failed: ${rollbackFailures.join('; ')})` : '';
        return {
          success: false,
          validationErrors: {},
          errorMessage: attOutcome.errorMessage
            ? `Failed to save post attachments: ${attOutcome.errorMessage} — rolled back post.${rollbackSuffix}`
            : `Failed to save post attachments — rolled back post.${rollbackSuffix}`,
          persistedPostId: null,
          resolvedForumId: authorizedForumId,
          createdItem: null,
        };
      }
      persistedAttachments = attOutcome.persistedAttachments;
    }
  } catch (err) {
    for (const createdTag of savedTagEntities.reverse()) {
      await createdTag.Delete?.().catch(() => false);
    }
    if (savedQuestionEntity) {
      await savedQuestionEntity.Delete?.().catch(() => false);
    }
    if (savedPostEntity) {
      await savedPostEntity.Delete?.().catch(() => false);
    }
    return {
      success: false,
      validationErrors: {},
      errorMessage: err instanceof Error ? err.message : 'Server error while publishing post — draft was preserved.',
      persistedPostId: null,
      resolvedForumId: authorizedForumId,
      createdItem: null,
    };
  }

  const combinedTagsInput =
    matchedTopicTags.length > 0
      ? Array.from(
          new Set([
            ...matchedTopicTags.map((t) => t.name),
            ...resolvedDraft.tagsInput
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          ]),
        ).join(', ')
      : resolvedDraft.tagsInput;

  const createdItem = CreateAskShareStreamItem(
    { ...resolvedDraft, tagsInput: combinedTagsInput },
    params.authorName || 'Community Member',
    'Member',
  );
  if (matchedForum) {
    createdItem.spaceLabel = matchedForum.name;
    createdItem.spaceId = matchedForum.dbSpaceId ?? matchedForum.spaceId;
  }
  if (savedPostId) {
    createdItem.sourcePostId = savedPostId;
  }
  if (persistedAttachments.length > 0) {
    createdItem.attachments = persistedAttachments;
  }
  createdItem.forumId = authorizedForumId;
  createdItem.promotedToSpaceId = null;

  return {
    success: true,
    validationErrors: {},
    errorMessage: null,
    persistedPostId: savedPostId,
    resolvedForumId: authorizedForumId,
    createdItem,
  };
}
