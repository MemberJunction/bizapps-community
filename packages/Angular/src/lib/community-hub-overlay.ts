import type { CommunityArtifactViewerRequest } from './community-artifact-viewer.ts';
import type { CommunityCommonsItem } from './community-hub-commons.types.ts';
import type { CommunityHubQACanonItem } from './community-hub-models.ts';
import type { AskFirstLiveMatch } from './community-hub-wedge.ts';

export function getVisibleFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(selector));
  return candidates.filter((el) => {
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
      return false;
    }
    return true;
  });
}

export function scheduleOverlayInitialFocus(
  getDialogEl: () => HTMLElement | undefined,
  doc: Document | null | undefined,
): void {
  const focusEntryControl = (): boolean => {
    const dialogEl = getDialogEl();
    if (!dialogEl) return false;
    const focusables = getVisibleFocusableElements(dialogEl);
    const target = focusables[0] ?? dialogEl;
    target.focus();
    return doc?.activeElement === target;
  };
  queueMicrotask(() => {
    if (!focusEntryControl()) {
      setTimeout(() => {
        focusEntryControl();
      }, 0);
    }
  });
}

export function restoreOverlayTriggerFocus(
  trigger: HTMLElement | null,
  fallbackSelector: string,
  doc: Document | null | undefined,
): void {
  const attemptRestore = (): void => {
    const validTrigger =
      trigger &&
      trigger.isConnected &&
      trigger !== doc?.body &&
      trigger !== doc?.documentElement &&
      !trigger.closest('[inert]')
        ? trigger
        : null;
    const fallback = doc?.querySelector<HTMLElement>(fallbackSelector) ?? null;
    const target = validTrigger ?? (fallback && !fallback.closest('[inert]') ? fallback : null);
    if (target) {
      target.focus();
    }
  };
  setTimeout(() => {
    attemptRestore();
    if (typeof requestAnimationFrame === 'function' && doc?.querySelector('[inert]')) {
      requestAnimationFrame(() => attemptRestore());
    }
  }, 0);
}

export function buildDetailArtifactRequestFromItem(item: CommunityCommonsItem): {
  key: string;
  request: CommunityArtifactViewerRequest;
} {
  const key = [
    item.sourcePostId || item.id,
    item.title,
    item.isInteractiveArtifactPost ? 'interactive-post' : 'artifact-post',
    item.artifactId ?? '',
    item.pinnedArtifactVersionId ?? '',
    item.pinnedVersionNumber ?? '',
    item.artifactModality ?? '',
    item.collaborationMode ?? '',
    item.experienceKind ?? '',
    item.bodyMarkdown ?? '',
    item.spaceLabel ?? '',
    item.authorName ?? '',
  ].join('|');
  const request: CommunityArtifactViewerRequest = {
    postId: item.sourcePostId || item.id,
    postTitle: item.title,
    postKind: item.isInteractiveArtifactPost ? 'interactive-post' : 'artifact-post',
    artifactId: item.artifactId ?? null,
    pinnedArtifactVersionId: item.pinnedArtifactVersionId ?? null,
    pinnedVersionNumber: item.pinnedVersionNumber ?? null,
    artifactModality: item.artifactModality ?? null,
    collaborationMode: item.collaborationMode ?? null,
    experienceKind: item.experienceKind ?? null,
    fallbackSummaryMarkdown: item.bodyMarkdown,
    spaceLabel: item.spaceLabel,
    authorName: item.authorName,
  };
  return { key, request };
}

export function buildDeflectionFallbackMatches(
  title: string,
  qaCanonItems: ReadonlyArray<CommunityHubQACanonItem>,
): AskFirstLiveMatch[] {
  const q = title.trim().toLowerCase();
  if (q.length < 4) return [];
  const words = q.split(/\s+/).filter((w) => w.length > 3);
  if (words.length === 0) return [];
  return qaCanonItems
    .filter((item) => {
      const hay = `${item.title} ${item.bodyMarkdown}`.toLowerCase();
      return words.some((w) => hay.includes(w));
    })
    .slice(0, 2)
    .map((item) => ({
      id: item.id,
      sourcePostId: item.id,
      title: item.title,
      answerSnippet: item.bodyMarkdown.slice(0, 140),
      epistemicStatus: item.epistemicStatus,
      matchPct: Math.round((item.confidenceScore ?? 0.78) * 100),
      isSemanticMatch: false,
    }));
}
