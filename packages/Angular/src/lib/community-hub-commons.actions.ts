import {
  computeInitials,
  getSpaceLabel,
  toPlainExcerpt,
} from './community-hub-commons.fixtures.ts';
import type {
  AskShareDraft,
  AskShareValidationErrors,
  AskShareValidationResult,
  CommonsLivingDocInput,
  CommonsQAInput,
  CommunityBadgeTone,
  CommunityCommonsEntryType,
  CommunityCommonsItem,
  CommunityCommonsReply,
  CommunityFeaturedHighlight,
  MatchedCanonQuestion,
} from './community-hub-commons.types.ts';

export function FindMatchedCanonQuestion(
  query: string,
  qaCanonItems: ReadonlyArray<CommonsQAInput>,
  commonsItems: ReadonlyArray<CommunityCommonsItem>,
): MatchedCanonQuestion | null {
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 2) {
    return null;
  }

  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) {
    return null;
  }

  let bestQa: CommonsQAInput | null = null;
  let bestScore = 0;

  for (const qa of qaCanonItems) {
    const hay = `${qa.title} ${qa.bodyMarkdown}`.toLowerCase();
    let score = 0;
    if (hay.includes(normalized)) {
      score += 10;
    }
    for (const token of tokens) {
      if (hay.includes(token)) {
        score += 2;
      }
    }
    if (score > 0 && (qa.isAccepted || qa.epistemicStatus === 'Canon Verified')) {
      score += 3;
    }
    if (score > bestScore) {
      bestScore = score;
      bestQa = qa;
    }
  }

  if (!bestQa || bestScore === 0) {
    return null;
  }

  const matchingCommons = commonsItems.find(
    (item) => item.sourcePostId === bestQa!.id || item.title === bestQa!.title,
  );

  return {
    id: bestQa.id,
    questionPostId: bestQa.questionPostId,
    title: bestQa.title,
    answerSummary: bestQa.bodyMarkdown || 'Verified canonical answer available in Q&A Canon Workbench.',
    epistemicStatus: bestQa.epistemicStatus || (bestQa.isAccepted ? 'Canon Verified' : 'Novel Insight'),
    confidenceScore: bestQa.confidenceScore,
    isAccepted: bestQa.isAccepted,
    sourceItemId: matchingCommons?.id ?? `qa-${bestQa.id}`,
  };
}

export function ValidateAskShareDraft(draft: AskShareDraft): AskShareValidationResult {
  const errors: AskShareValidationErrors = {};
  if (!draft.title.trim()) {
    errors.title = 'Please enter a concise headline or question.';
  }
  if (!draft.body.trim()) {
    errors.body = 'Please provide details, context, or steps before publishing.';
  }
  return {
    valid: !errors.title && !errors.body,
    errors,
  };
}

export function CreateAskShareStreamItem(
  draft: AskShareDraft,
  authorName = 'Community Member',
  authorRole = 'Enterprise Member · MemberJunction',
): CommunityCommonsItem {
  const title = draft.title.trim();
  const body = draft.body.trim();
  const parsedTags = draft.tagsInput
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const tags = parsedTags.length > 0 ? parsedTags : [getSpaceLabel(draft.spaceId)];

  const isQuestion = draft.entryType === 'Question';
  const isPlaybook = draft.entryType === 'Playbook Note';

  const streamType: CommunityCommonsEntryType = isQuestion
    ? 'verified-qa'
    : isPlaybook
      ? 'living-guide'
      : 'post';

  const statusBadge = isQuestion
    ? 'Open Question'
    : isPlaybook
      ? 'Living Playbook · v1.0'
      : 'Community Discussion';

  const statusTone: CommunityBadgeTone = isQuestion ? 'warning' : isPlaybook ? 'success' : 'brand';
  const id = `askshare-${crypto.randomUUID()}`;

  return {
    id,
    title,
    excerpt: toPlainExcerpt(body),
    bodyMarkdown: body,
    spaceId: draft.spaceId,
    spaceLabel: getSpaceLabel(draft.spaceId),
    streamType,
    entryTypeLabel: draft.entryType,
    statusBadge,
    statusTone,
    epistemicStatus: isQuestion ? 'Novel Insight' : isPlaybook ? 'Co-Authored Note' : 'Published',
    confidenceScore: null,
    authorName,
    authorRole,
    authorInitials: computeInitials(authorName),
    timestampLabel: 'Just now',
    tags,
    upvoteCount: 0,
    upvotedByMe: false,
    replyCount: 0,
    replies: [],
    graduatedToDeliverable: false,
    deliverableTitle: null,
    sourceTab: isQuestion ? 'qa-canon-workbench' : isPlaybook ? 'living-co-authoring' : 'knowledge-stream',
    sourcePostId: id,
  };
}

export function ToggleStreamItemUpvote(
  items: ReadonlyArray<CommunityCommonsItem>,
  itemId: string,
): CommunityCommonsItem[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    const nextUpvoted = !item.upvotedByMe;
    return {
      ...item,
      upvotedByMe: nextUpvoted,
      upvoteCount: Math.max(0, item.upvoteCount + (nextUpvoted ? 1 : -1)),
    };
  });
}

export function AddStreamItemReply(
  items: ReadonlyArray<CommunityCommonsItem>,
  itemId: string,
  body: string,
  authorName = 'Community Member',
  authorRole = 'Enterprise Member · MemberJunction',
): CommunityCommonsItem[] {
  const trimmed = body.trim();
  if (!trimmed) return [...items];

  return items.map((item) => {
    if (item.id !== itemId) return item;
    const newReply: CommunityCommonsReply = {
      id: `reply-${crypto.randomUUID()}`,
      authorName,
      authorRole,
      authorInitials: computeInitials(authorName),
      timestampLabel: 'Just now',
      bodyMarkdown: trimmed,
      isAccepted: false,
      upvotes: 1,
    };
    const nextReplies = [...item.replies, newReply];
    return {
      ...item,
      replies: nextReplies,
      replyCount: nextReplies.length,
    };
  });
}

export function GraduateStreamItem(
  items: ReadonlyArray<CommunityCommonsItem>,
  itemId: string,
  promotedToSpaceId?: string | null,
): CommunityCommonsItem[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    return {
      ...item,
      graduatedToDeliverable: true,
      promotedToSpaceId: promotedToSpaceId ?? item.promotedToSpaceId ?? null,
      deliverableTitle: `${item.title.slice(0, 64)} — Working Group Deliverable`,
      statusBadge: 'Graduated · Working Group',
      statusTone: 'success',
      epistemicStatus: 'Graduated Deliverable',
    };
  });
}

export function BuildEditorialPorchHighlights(params: {
  commonsItems: ReadonlyArray<CommunityCommonsItem>;
  qaCanonItems: ReadonlyArray<CommonsQAInput>;
  livingDocItems: ReadonlyArray<CommonsLivingDocInput>;
}): ReadonlyArray<CommunityFeaturedHighlight> {
  const motionItem =
    params.commonsItems.find((i) => i.id === 'commons-rfc-2026-08') ??
    params.commonsItems.find((i) => i.streamType === 'verified-qa') ??
    params.commonsItems[0];

  const playbookItem =
    params.commonsItems.find((i) => i.streamType === 'living-guide' && i.id !== 'commons-wg-webhook-telemetry') ??
    params.commonsItems.find((i) => i.sourceTab === 'living-co-authoring') ??
    params.commonsItems[0];

  const graduationItem =
    params.commonsItems.find((i) => i.id === 'commons-wg-webhook-telemetry') ??
    params.commonsItems.find((i) => i.graduatedToDeliverable) ??
    params.commonsItems.find((i) => i.id !== motionItem?.id && i.id !== playbookItem?.id) ??
    params.commonsItems[params.commonsItems.length - 1];

  const firstQa = params.qaCanonItems[0];
  const firstInteractive = params.livingDocItems.find((d) => d.postTypeCode === 'interactive-experience') ?? params.livingDocItems[0];

  return [
    {
      id: 'highlight-canon-motion',
      kind: 'canon-motion',
      badgeText: 'Open Canon · Motion Spotlight',
      badgeTone: 'danger',
      metaText: firstQa?.epistemicStatus ? `${firstQa.epistemicStatus} · Open RFC` : 'Canon Verified · Active Motion',
      title: motionItem?.title ?? 'Verified Canon Entry',
      summary:
        motionItem?.excerpt ??
        'Review verified community canon answers and active engineering guidance.',
      footerMeta: firstQa && typeof firstQa.confidenceScore === 'number'
        ? `Canon Confidence: ${Math.round(firstQa.confidenceScore * 100)}%`
        : 'Open for Inspection',
      ctaLabel: 'Inspect Motion & Canon',
      targetTab: 'qa-canon-workbench',
      targetItemId: motionItem?.id ?? firstQa?.id ?? '',
    },
    {
      id: 'highlight-living-playbook',
      kind: 'living-playbook',
      badgeText: 'Living Playbook · Interactive Preview',
      badgeTone: 'brand',
      metaText: firstInteractive ? `${firstInteractive.postTypeCode} · Sandboxed` : 'Co-Authored Standard',
      title: playbookItem?.title ?? 'Living Playbook Workspace',
      summary:
        playbookItem?.excerpt ??
        'Collaborative runbook paired with an isolated sandboxed mini-app check.',
      footerMeta: `${params.livingDocItems.length} Living Artifacts`,
      ctaLabel: 'Open Playbook Preview',
      targetTab: 'living-co-authoring',
      targetItemId: playbookItem?.id ?? firstInteractive?.id ?? '',
    },
    {
      id: 'highlight-active-graduation',
      kind: 'active-graduation',
      badgeText: 'Active Graduation · Working Group',
      badgeTone: 'success',
      metaText: graduationItem?.graduatedToDeliverable ? 'Graduated Deliverable' : 'Active Community Thread',
      title: graduationItem?.title ?? 'Active Community Deliverable',
      summary:
        graduationItem?.excerpt ??
        'Community knowledge thread curated for peer review and deliverable graduation.',
      footerMeta: `${graduationItem?.upvoteCount ?? 0} Endorsements`,
      ctaLabel: 'Review Deliverable',
      targetTab: graduationItem?.sourceTab ?? 'knowledge-stream',
      targetItemId: graduationItem?.id ?? '',
    },
  ];
}
