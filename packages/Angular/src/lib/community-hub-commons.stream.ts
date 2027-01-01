import {
  SEEDED_SUPPLEMENTAL_COMMONS_ITEMS,
  computeInitials,
  getSpaceLabel,
  toPlainExcerpt,
} from './community-hub-commons.fixtures.ts';
import type {
  CommonsFeedPostInput,
  CommonsFilterCriteria,
  CommonsIdeaInput,
  CommonsLivingDocInput,
  CommonsQAInput,
  CommunityCommonsItem,
  CommunitySpaceFilterId,
} from './community-hub-commons.types.ts';

function inferSpaceAndTags(title: string, body: string, defaultSpace: CommunitySpaceFilterId): {
  spaceId: CommunitySpaceFilterId;
  tags: string[];
} {
  const hay = `${title} ${body}`.toLowerCase();
  const tags: string[] = [];
  if (hay.includes('api') || hay.includes('key') || hay.includes('oauth') || hay.includes('secret') || hay.includes('auth')) {
    tags.push('API Security');
  }
  if (hay.includes('region') || hay.includes('replica') || hay.includes('latency') || hay.includes('failover')) {
    tags.push('Multi-Region');
  }
  if (hay.includes('schema') || hay.includes('migration') || hay.includes('sql') || hay.includes('parity')) {
    tags.push('Schema Parity');
  }
  if (hay.includes('webhook') || hay.includes('telemetry') || hay.includes('retry') || hay.includes('429')) {
    tags.push('Observability');
  }
  if (hay.includes('rfc') || hay.includes('motion') || hay.includes('governance') || hay.includes('policy')) {
    tags.push('Governance');
  }
  if (hay.includes('working group') || hay.includes('onboarding') || hay.includes('playbook')) {
    tags.push('Working Groups');
  }

  let spaceId = defaultSpace;
  if (tags.includes('Governance')) spaceId = 'governance-rfcs';
  else if (tags.includes('API Security') || tags.includes('Observability')) spaceId = 'operations-playbooks';
  else if (tags.includes('Multi-Region') || tags.includes('Schema Parity')) spaceId = 'architecture-standards';

  return {
    spaceId,
    tags: tags.length > 0 ? tags : ['Architecture & Standards'],
  };
}

function resolveItemSpaceInfo(params: {
  explicitSpaceId?: CommunitySpaceFilterId | null;
  forumId?: string | null;
  inferredSpaceId: CommunitySpaceFilterId;
  forumSpaceIdByForumId?: ReadonlyMap<string, string>;
  spaceNameById?: ReadonlyMap<string, string>;
}): { spaceId: CommunitySpaceFilterId; spaceLabel: string } {
  const mappedForumSpace =
    params.forumId && params.forumSpaceIdByForumId
      ? params.forumSpaceIdByForumId.get(params.forumId.trim().toLowerCase())
      : undefined;
  const resolvedSpaceId =
    params.explicitSpaceId && params.explicitSpaceId !== 'all'
      ? params.explicitSpaceId
      : mappedForumSpace ?? params.inferredSpaceId;
  const resolvedLabel =
    params.spaceNameById?.get(resolvedSpaceId.trim().toLowerCase()) ??
    getSpaceLabel(resolvedSpaceId);
  return {
    spaceId: resolvedSpaceId,
    spaceLabel: resolvedLabel,
  };
}

export function BuildCommonsStreamItems(params: {
  feedPosts: ReadonlyArray<CommonsFeedPostInput>;
  qaCanonItems: ReadonlyArray<CommonsQAInput>;
  ideationItems: ReadonlyArray<CommonsIdeaInput>;
  livingDocItems: ReadonlyArray<CommonsLivingDocInput>;
  includeDemoFixtures?: boolean;
  spaceNameById?: ReadonlyMap<string, string>;
  forumSpaceIdByForumId?: ReadonlyMap<string, string>;
}): CommunityCommonsItem[] {
  const items: CommunityCommonsItem[] = [];
  const includeDemo = params.includeDemoFixtures === true;

  for (const post of params.feedPosts) {
    const inferred = inferSpaceAndTags(post.title, post.bodyMarkdown, 'operations-playbooks');
    const resolvedSpace = resolveItemSpaceInfo({
      explicitSpaceId: post.spaceId,
      forumId: post.forumId,
      inferredSpaceId: inferred.spaceId,
      forumSpaceIdByForumId: params.forumSpaceIdByForumId,
      spaceNameById: params.spaceNameById,
    });
    const authorName = post.authorName?.trim() || 'Community Member';
    const authorRole = post.authorRole?.trim() || 'Member';
    const replies = post.replies ? post.replies.map((r) => ({ ...r })) : [];
    const replyCount =
      typeof post.replyCount === 'number' && Number.isFinite(post.replyCount)
        ? Math.max(replies.length, post.replyCount)
        : replies.length;
    const upvoteCount =
      typeof post.upvoteCount === 'number' && Number.isFinite(post.upvoteCount) ? post.upvoteCount : 0;
    const promotedToSpaceId = post.promotedToSpaceId?.trim() || null;
    const graduated = Boolean(promotedToSpaceId);

    items.push({
      id: `post-${post.id}`,
      title: post.title,
      excerpt: toPlainExcerpt(post.bodyMarkdown),
      bodyMarkdown: post.bodyMarkdown,
      spaceId: resolvedSpace.spaceId,
      spaceLabel: resolvedSpace.spaceLabel,
      streamType: 'post',
      entryTypeLabel: 'Discussion Post',
      statusBadge: graduated ? 'Graduated · Working Group' : post.status || 'Published',
      statusTone: graduated ? 'success' : 'brand',
      epistemicStatus: graduated ? 'Graduated Deliverable' : 'Community Thread',
      confidenceScore: null,
      authorName,
      authorRole,
      authorInitials: computeInitials(authorName),
      timestampLabel: post.timestampLabel?.trim() || post.status || 'Published',
      tags: post.tags !== undefined ? [...post.tags] : inferred.tags,
      upvoteCount,
      upvotedByMe: Boolean(post.upvotedByMe),
      replyCount,
      replies,
      graduatedToDeliverable: graduated,
      promotedToSpaceId,
      deliverableTitle: graduated ? `${post.title.slice(0, 64)} — Working Group Deliverable` : null,
      sourceTab: 'knowledge-stream',
      sourcePostId: post.id,
      forumId: post.forumId ?? null,
      attachments: post.attachments ? [...post.attachments] : undefined,
    });
  }

  for (const qa of params.qaCanonItems) {
    const inferred = inferSpaceAndTags(qa.title, qa.bodyMarkdown, 'architecture-standards');
    const resolvedSpace = resolveItemSpaceInfo({
      explicitSpaceId: qa.spaceId,
      forumId: qa.forumId,
      inferredSpaceId: inferred.spaceId,
      forumSpaceIdByForumId: params.forumSpaceIdByForumId,
      spaceNameById: params.spaceNameById,
    });
    const isVerified = qa.isAccepted || qa.epistemicStatus === 'Canon Verified';
    const authorName = qa.authorName?.trim() || 'Community Member';
    const authorRole = qa.authorRole?.trim() || 'Member';
    const replies = qa.replies ? qa.replies.map((r) => ({ ...r })) : [];
    const replyCount =
      typeof qa.replyCount === 'number' && Number.isFinite(qa.replyCount)
        ? Math.max(replies.length, qa.replyCount)
        : replies.length;
    const upvoteCount = typeof qa.upvoteCount === 'number' && Number.isFinite(qa.upvoteCount) ? qa.upvoteCount : 0;
    const promotedToSpaceId = qa.promotedToSpaceId?.trim() || null;
    const graduated = Boolean(promotedToSpaceId);

    items.push({
      id: `qa-${qa.id}`,
      title: qa.title,
      excerpt: toPlainExcerpt(qa.bodyMarkdown),
      bodyMarkdown: qa.bodyMarkdown,
      spaceId: resolvedSpace.spaceId,
      spaceLabel: resolvedSpace.spaceLabel,
      streamType: 'verified-qa',
      entryTypeLabel: 'Verified Q&A',
      statusBadge: graduated
        ? 'Graduated · Working Group'
        : qa.epistemicStatus || (isVerified ? 'Canon Verified' : 'Needs Answer'),
      statusTone: graduated || isVerified ? 'success' : 'warning',
      epistemicStatus: graduated ? 'Graduated Deliverable' : qa.epistemicStatus ?? (isVerified ? 'Canon Verified' : 'Under Review'),
      confidenceScore: qa.confidenceScore,
      authorName,
      authorRole,
      authorInitials: computeInitials(authorName),
      timestampLabel: qa.timestampLabel?.trim() || (isVerified ? 'Verified Canon' : 'Under Review'),
      tags: qa.tags !== undefined ? [...qa.tags] : inferred.tags,
      upvoteCount,
      upvotedByMe: Boolean(qa.upvotedByMe),
      replyCount,
      replies,
      graduatedToDeliverable: graduated,
      promotedToSpaceId,
      deliverableTitle: graduated ? `${qa.title.slice(0, 64)} — Working Group Deliverable` : null,
      sourceTab: 'qa-canon-workbench',
      sourcePostId: qa.id,
      forumId: qa.forumId ?? null,
      attachments: qa.attachments ? [...qa.attachments] : undefined,
    });
  }

  for (const idea of params.ideationItems) {
    const inferred = inferSpaceAndTags(idea.title, idea.summary, 'product-ideation');
    const resolvedSpace = resolveItemSpaceInfo({
      explicitSpaceId: idea.spaceId,
      forumId: idea.campaignId,
      inferredSpaceId: 'product-ideation',
      forumSpaceIdByForumId: params.forumSpaceIdByForumId,
      spaceNameById: params.spaceNameById,
    });
    const authorName = idea.authorName?.trim() || 'Community Member';
    const authorRole = idea.authorRole?.trim() || 'Proposal Author';
    const replies = idea.replies ? idea.replies.map((r) => ({ ...r })) : [];
    const replyCount =
      typeof idea.replyCount === 'number' && Number.isFinite(idea.replyCount)
        ? Math.max(replies.length, idea.replyCount)
        : replies.length;
    const promotedToSpaceId = idea.promotedToSpaceId?.trim() || null;
    const graduated = Boolean(promotedToSpaceId);

    items.push({
      id: `idea-${idea.id}`,
      title: idea.title,
      excerpt: toPlainExcerpt(idea.summary),
      bodyMarkdown: idea.summary,
      spaceId: resolvedSpace.spaceId,
      spaceLabel: resolvedSpace.spaceLabel,
      streamType: 'ideation',
      entryTypeLabel: 'Idea',
      statusBadge: graduated ? 'Graduated · Working Group' : `${idea.effectiveQuadraticVotes} Votes`,
      statusTone: graduated ? 'success' : 'brand',
      epistemicStatus: graduated ? 'Graduated Deliverable' : `${idea.totalPointsAllocated} Points Allocated`,
      confidenceScore: null,
      authorName,
      authorRole,
      authorInitials: computeInitials(authorName),
      timestampLabel: idea.timestampLabel?.trim() || 'Open Campaign',
      tags: idea.tags !== undefined ? [...idea.tags] : Array.from(new Set([...inferred.tags, 'Ideation'])),
      upvoteCount:
        typeof idea.upvoteCount === 'number' && Number.isFinite(idea.upvoteCount)
          ? idea.upvoteCount
          : typeof idea.totalPointsAllocated === 'number'
            ? idea.totalPointsAllocated
            : 0,
      upvotedByMe: Boolean(idea.upvotedByMe),
      replyCount,
      replies,
      graduatedToDeliverable: graduated,
      promotedToSpaceId,
      deliverableTitle: graduated ? `${idea.title.slice(0, 64)} — Working Group Deliverable` : null,
      sourceTab: 'quadratic-ideation-wallet',
      sourcePostId: idea.id,
      forumId: idea.campaignId || null,
      attachments: idea.attachments ? [...idea.attachments] : undefined,
    });
  }

  for (const doc of params.livingDocItems) {
    const inferred = inferSpaceAndTags(doc.title, doc.bodyMarkdown, 'operations-playbooks');
    const resolvedSpace = resolveItemSpaceInfo({
      explicitSpaceId: doc.spaceId,
      forumId: doc.forumId,
      inferredSpaceId: inferred.spaceId,
      forumSpaceIdByForumId: params.forumSpaceIdByForumId,
      spaceNameById: params.spaceNameById,
    });
    const isInteractive = doc.postTypeCode === 'interactive-experience';
    const authorName = doc.authorName?.trim() || 'Community Member';
    const authorRole = doc.authorRole?.trim() || 'Co-Author';
    const replies = doc.replies ? doc.replies.map((r) => ({ ...r })) : [];
    const replyCount =
      typeof doc.replyCount === 'number' && Number.isFinite(doc.replyCount)
        ? Math.max(replies.length, doc.replyCount)
        : replies.length;
    const upvoteCount = typeof doc.upvoteCount === 'number' && Number.isFinite(doc.upvoteCount) ? doc.upvoteCount : 0;
    const promotedToSpaceId = doc.promotedToSpaceId?.trim() || null;
    const graduated = Boolean(promotedToSpaceId);

    items.push({
      id: `doc-${doc.id}`,
      title: doc.title,
      excerpt: toPlainExcerpt(doc.bodyMarkdown),
      bodyMarkdown: doc.bodyMarkdown,
      spaceId: resolvedSpace.spaceId,
      spaceLabel: resolvedSpace.spaceLabel,
      streamType: 'living-guide',
      entryTypeLabel: isInteractive ? 'Interactive Mini-App' : 'Living Guide',
      statusBadge: graduated
        ? 'Graduated · Working Group'
        : isInteractive
          ? `Sandbox · ${doc.experienceKind ?? 'Interactive'}`
          : 'Living Playbook',
      statusTone: 'success',
      epistemicStatus: graduated ? 'Graduated Deliverable' : 'Co-Authored Standard',
      confidenceScore: null,
      authorName,
      authorRole,
      authorInitials: computeInitials(authorName),
      timestampLabel: doc.timestampLabel?.trim() || 'Living revision',
      tags: doc.tags !== undefined ? [...doc.tags] : Array.from(new Set([...inferred.tags, 'Working Groups'])),
      upvoteCount,
      upvotedByMe: Boolean(doc.upvotedByMe),
      replyCount,
      replies,
      graduatedToDeliverable: graduated,
      promotedToSpaceId,
      deliverableTitle: graduated ? `${doc.title.slice(0, 64)} — Working Group Deliverable` : null,
      sourceTab: 'living-co-authoring',
      sourcePostId: doc.id,
      forumId: doc.forumId ?? null,
      artifactId: doc.artifactId ?? null,
      pinnedArtifactVersionId: doc.pinnedArtifactVersionId ?? null,
      pinnedVersionNumber: doc.pinnedVersionNumber ?? null,
      artifactModality: doc.artifactModality ?? null,
      collaborationMode: doc.collaborationMode ?? null,
      experienceKind: doc.experienceKind ?? null,
      artifactMetadata: doc.artifactMetadata ?? null,
      isArtifactPost: Boolean(doc.isArtifactPost || doc.artifactId),
      isInteractiveArtifactPost: isInteractive && Boolean(doc.artifactId),
      attachments: doc.attachments ? [...doc.attachments] : undefined,
    });
  }

  if (includeDemo) {
    for (const supplemental of SEEDED_SUPPLEMENTAL_COMMONS_ITEMS) {
      if (!items.some((existing) => existing.id === supplemental.id)) {
        items.push({
          ...supplemental,
          tags: [...supplemental.tags],
          replies: supplemental.replies.map((r) => ({ ...r })),
          attachments: supplemental.attachments ? [...supplemental.attachments] : undefined,
        });
      }
    }
  }

  return items;
}

export function FilterCommonsStream(
  items: ReadonlyArray<CommunityCommonsItem>,
  criteria: CommonsFilterCriteria,
): CommunityCommonsItem[] {
  const normalizedQuery = criteria.searchQuery.trim().toLowerCase();
  const normalizedTopic = criteria.topicFilter?.trim().toLowerCase() ?? null;

  return items.filter((item) => {
    if (criteria.spaceFilter !== 'all' && item.spaceId !== criteria.spaceFilter) {
      return false;
    }
    if (criteria.streamTypeFilter !== 'all' && item.streamType !== criteria.streamTypeFilter) {
      return false;
    }
    if (normalizedTopic) {
      const matchesTopic = item.tags.some((t) => t.toLowerCase() === normalizedTopic);
      if (!matchesTopic) {
        return false;
      }
    }
    if (normalizedQuery) {
      const haystack = `${item.title} ${item.excerpt} ${item.bodyMarkdown} ${item.spaceLabel} ${item.tags.join(' ')} ${item.authorName}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });
}
