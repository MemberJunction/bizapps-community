import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';

export type CommunitySpaceFilterId =
  | 'all'
  | 'architecture-standards'
  | 'product-ideation'
  | 'operations-playbooks'
  | 'governance-rfcs'
  | (string & {});

export interface CommunitySpaceDirectoryItem {
  id: CommunitySpaceFilterId;
  name: string;
  category: string;
  description: string;
  badge?: string;
  imageUrl?: string | null;
  bannerImageUrl?: string | null;
  iconClass?: string | null;
  color?: string | null;
}

export interface MediaLibrarySourceReply {
  authorName: string;
  attachments?: CommunityAttachmentItem[];
}

export interface MediaLibrarySourceItem {
  id: string;
  title: string;
  spaceId: CommunitySpaceFilterId;
  spaceLabel: string;
  authorName: string;
  sourcePostId: string;
  attachments?: CommunityAttachmentItem[];
  replies?: ReadonlyArray<MediaLibrarySourceReply>;
}

/**
 * Pure keyboard focus-trap helper computing the next element in a cyclic Tab / Shift+Tab loop.
 */
export function ComputeNextTrapFocusTarget<T>(
  focusables: ReadonlyArray<T>,
  activeElement: T | null,
  shiftKey: boolean,
): T | null {
  if (focusables.length === 0) {
    return null;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const currentIndex = activeElement ? focusables.indexOf(activeElement) : -1;

  if (shiftKey) {
    if (currentIndex <= 0) {
      return last;
    }
    return focusables[currentIndex - 1];
  }

  if (currentIndex < 0 || currentIndex >= focusables.length - 1) {
    return first;
  }
  return focusables[currentIndex + 1];
}
