import { UUIDsEqual } from '@memberjunction/global';
import { SanitizeCommunityAttachmentUrl } from '@mj-biz-apps/community-core';
import { COMMUNITY_SPACES_DIRECTORY, COMMUNITY_TOPIC_TAGS } from './community-hub-commons.fixtures.ts';
import {
  DEFAULT_COMMUNITY_SPACE_ICON_CLASS,
  type AskShareEntryType,
  type AuthorizedForumOption,
  type CommunitySpaceDirectoryItem,
  type CommunitySpaceFilterId,
  type CommunitySpaceRowProjection,
  type LiveForumDirectoryRow,
  type LiveForumTopicTagRow,
  type LiveSpaceDirectoryRow,
} from './community-hub-commons.types.ts';

export function MapForumNameToSpaceId(forumName: string): CommunitySpaceFilterId {
  const hay = forumName.trim().toLowerCase();
  if (hay.includes('ideation') || hay.includes('roadmap') || hay.includes('product')) {
    return 'product-ideation';
  }
  if (hay.includes('governance') || hay.includes('rfc') || hay.includes('policy')) {
    return 'governance-rfcs';
  }
  if (hay.includes('operation') || hay.includes('playbook') || hay.includes('runbook')) {
    return 'operations-playbooks';
  }
  return 'architecture-standards';
}

export function ResolveAskSharePostTypeCode(entryType: AskShareEntryType): string {
  if (entryType === 'Question') return 'question';
  if (entryType === 'Playbook Note') return 'collaborative-doc';
  return 'discussion';
}

/**
 * Checks whether an authorized Forum accepts root posts for the chosen Ask/Share entry type,
 * matching the authoritative server ForumType drivers.
 */
export function IsForumCompatibleWithAskShareEntryType(
  forum: AuthorizedForumOption,
  entryType: AskShareEntryType,
): boolean {
  if (forum.status && forum.status !== 'Active') {
    return false;
  }
  if (forum.postingPolicy === 'ReadOnly') {
    return false;
  }
  const forumTypeCode = forum.forumTypeCode?.trim().toLowerCase() ?? '';
  if (!forumTypeCode) {
    return true;
  }

  const postTypeCode = ResolveAskSharePostTypeCode(entryType);
  switch (forumTypeCode) {
    case 'qa-knowledge-base':
      return postTypeCode === 'question';
    case 'live-events-and-amas':
      return postTypeCode === 'question' || postTypeCode === 'live-ama';
    case 'playbooks-and-docs':
      return (
        postTypeCode === 'collaborative-doc' ||
        postTypeCode === 'collaborative-sheet' ||
        postTypeCode === 'collaborative-deck'
      );
    case 'peer-case-rounds':
      return postTypeCode === 'case-review';
    case 'ideation-campaign':
      return postTypeCode === 'idea-proposal' || postTypeCode === 'poll-or-form';
    default:
      return true;
  }
}

function getForumTypeRankForEntryType(forumTypeCode: string | null | undefined, entryType: AskShareEntryType): number {
  const code = forumTypeCode?.trim().toLowerCase() ?? '';
  if (entryType === 'Question') {
    if (code === 'qa-knowledge-base') return 0;
    if (code === 'live-events-and-amas') return 1;
    if (code === 'general-discussion' || !code) return 2;
    return 3;
  }
  if (entryType === 'Playbook Note') {
    if (code === 'playbooks-and-docs') return 0;
    if (code === 'general-discussion' || !code) return 1;
    return 2;
  }
  if (code === 'general-discussion' || !code) return 0;
  return 1;
}

/**
 * Filters and ranks authorized forums so the Publication Forum dropdown only shows forums that
 * accept the selected `entryType`, prioritizing the active Space (if any) and best-fit ForumType.
 */
export function FilterForumsForAskShareEntryType(
  forums: ReadonlyArray<AuthorizedForumOption>,
  entryType: AskShareEntryType,
  preferredSpaceId?: CommunitySpaceFilterId | null,
): AuthorizedForumOption[] {
  const normalizedSpace =
    preferredSpaceId && preferredSpaceId !== 'all' ? preferredSpaceId.trim().toLowerCase() : null;

  return forums
    .filter((forum) => IsForumCompatibleWithAskShareEntryType(forum, entryType))
    .sort((a, b) => {
      if (normalizedSpace) {
        const aInSpace =
          a.spaceId.trim().toLowerCase() === normalizedSpace ||
          (a.dbSpaceId?.trim().toLowerCase() ?? '') === normalizedSpace;
        const bInSpace =
          b.spaceId.trim().toLowerCase() === normalizedSpace ||
          (b.dbSpaceId?.trim().toLowerCase() ?? '') === normalizedSpace;
        if (aInSpace !== bInSpace) {
          return aInSpace ? -1 : 1;
        }
      }
      const rankDelta =
        getForumTypeRankForEntryType(a.forumTypeCode, entryType) -
        getForumTypeRankForEntryType(b.forumTypeCode, entryType);
      if (rankDelta !== 0) {
        return rankDelta;
      }
      return a.name.localeCompare(b.name);
    });
}

/**
 * Filters Space-scoped topic tags for the Ask/Share tag typeahead autocomplete.
 */
export function FilterAskShareTopicTagSuggestions(params: {
  availableTags: ReadonlyArray<LiveForumTopicTagRow>;
  query: string;
  selectedTagIds: ReadonlyArray<string>;
  maxResults?: number;
}): LiveForumTopicTagRow[] {
  const lastCommaIdx = params.query.lastIndexOf(',');
  const activeToken = (lastCommaIdx >= 0 ? params.query.slice(lastCommaIdx + 1) : params.query)
    .trim()
    .replace(/^#+/, '')
    .trim()
    .toLowerCase();
  if (!activeToken) {
    return [];
  }

  const maxResults = params.maxResults ?? 8;
  const seenNames = new Set<string>();
  const matched: LiveForumTopicTagRow[] = [];

  for (const tag of params.availableTags) {
    const trimmedName = tag.Name.trim();
    if (!trimmedName) continue;
    if (params.selectedTagIds.some((id) => UUIDsEqual(id, tag.ID))) continue;
    const lowerName = trimmedName.toLowerCase();
    const lowerSlug = (tag.Slug ?? '').trim().toLowerCase();
    if (!lowerName.includes(activeToken) && !lowerSlug.includes(activeToken)) {
      continue;
    }
    if (seenNames.has(lowerName)) continue;
    seenNames.add(lowerName);
    matched.push(tag);
  }

  matched.sort((a, b) => {
    const aStarts = a.Name.trim().toLowerCase().startsWith(activeToken);
    const bStarts = b.Name.trim().toLowerCase().startsWith(activeToken);
    if (aStarts !== bStarts) {
      return aStarts ? -1 : 1;
    }
    const countDelta = (b.PostCount ?? 0) - (a.PostCount ?? 0);
    if (countDelta !== 0) {
      return countDelta;
    }
    return a.Name.localeCompare(b.Name);
  });

  return matched.slice(0, maxResults);
}

export function ResolveAuthorizedForumTarget(
  targetForumId: string | null | undefined,
  allowedForumIDs: ReadonlyArray<string>,
): string | null {
  const normalizedTarget = (targetForumId ?? '').trim().toLowerCase();
  if (!normalizedTarget) {
    return null;
  }
  for (const allowedId of allowedForumIDs) {
    if (allowedId.trim().toLowerCase() === normalizedTarget) {
      return allowedId;
    }
  }
  return null;
}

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

const SAFE_ICON_CLASS_REGEX = /^[a-zA-Z0-9_-]+(?:\s+[a-zA-Z0-9_-]+)*$/;
const SAFE_HEX_COLOR_REGEX = /^[#](?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_ROOT_RELATIVE_IMAGE_PATH_REGEX = /^\/(?!\/)[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/;

/**
 * Sanitizes a Community Space avatar or banner image URL, permitting `https://`, `http://`,
 * `blob:https://...`, validated `data:image/*` URIs (excluding SVG), `/api/files/<uuid>`,
 * and safe root-relative asset paths (e.g. `/assets/...`).
 */
export function SanitizeCommunitySpaceImageUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  const attachmentSafe = SanitizeCommunityAttachmentUrl(trimmed, 'image');
  if (attachmentSafe) {
    return attachmentSafe;
  }
  if (
    SAFE_ROOT_RELATIVE_IMAGE_PATH_REGEX.test(trimmed) &&
    !trimmed.includes('..') &&
    !/[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

/**
 * Sanitizes a FontAwesome icon class string from `Space.IconClass`, rejecting unsafe characters.
 */
export function SanitizeCommunitySpaceIconClass(rawIconClass: string | null | undefined): string | null {
  if (typeof rawIconClass !== 'string') {
    return null;
  }
  const normalized = rawIconClass.trim().replace(/\s+/g, ' ');
  if (!normalized || !SAFE_ICON_CLASS_REGEX.test(normalized)) {
    return null;
  }
  return normalized;
}

/**
 * Sanitizes a hex accent color string from `Space.Color`.
 */
export function SanitizeCommunitySpaceColor(rawColor: string | null | undefined): string | null {
  if (typeof rawColor !== 'string') {
    return null;
  }
  const trimmed = rawColor.trim();
  if (!trimmed || !SAFE_HEX_COLOR_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Merges strongly-typed structural projections from `MJ_BizApps_Collaboration: Spaces` and
 * `MJ_BizApps_Community: Community Spaces` into `LiveSpaceDirectoryRow[]`, threading `ImageURL`,
 * `BannerImageURL`, `IconClass`, `Color`, `Name`, and `Description`.
 */
export function MergeCommunitySpaceProjections(params: {
  collabSpaces: ReadonlyArray<CommunitySpaceRowProjection>;
  communitySpaces: ReadonlyArray<CommunitySpaceRowProjection>;
}): LiveSpaceDirectoryRow[] {
  const collabById = new Map<string, CommunitySpaceRowProjection>();
  for (const space of params.collabSpaces) {
    const id = space.ID?.trim();
    if (id) {
      collabById.set(id.toLowerCase(), space);
    }
  }

  if (params.communitySpaces.length > 0) {
    return params.communitySpaces.map((cs) => {
      const collab = collabById.get(cs.ID.trim().toLowerCase());
      return {
        ID: cs.ID,
        Slug: cs.Slug ?? null,
        CommunityKind: cs.CommunityKind ?? null,
        Name: collab?.Name ?? cs.Name ?? cs.Slug ?? null,
        Description: collab?.Description ?? cs.Description ?? null,
        IconClass: collab?.IconClass ?? cs.IconClass ?? null,
        Color: collab?.Color ?? cs.Color ?? null,
        ImageURL: collab?.ImageURL ?? cs.ImageURL ?? null,
        BannerImageURL: cs.BannerImageURL ?? collab?.BannerImageURL ?? null,
      };
    });
  }

  return params.collabSpaces.map((space) => ({
    ID: space.ID,
    Slug: space.Slug ?? null,
    Name: space.Name ?? null,
    Description: space.Description ?? null,
    CommunityKind: space.CommunityKind ?? 'Community Space',
    IconClass: space.IconClass ?? null,
    Color: space.Color ?? null,
    ImageURL: space.ImageURL ?? null,
    BannerImageURL: space.BannerImageURL ?? null,
  }));
}

/**
 * Builds the Knowledge Stream left-rail Space directory strictly from database `CommunitySpace` /
 * `Space` / `Forum` records in live sessions. Returns `COMMUNITY_SPACES_DIRECTORY` ONLY when
 * `isOfflineDemoMode` is true (`!Metadata.Provider`).
 */
export function BuildDynamicSpaceDirectory(params: {
  isOfflineDemoMode: boolean;
  spaces?: ReadonlyArray<LiveSpaceDirectoryRow>;
  forums?: ReadonlyArray<LiveForumDirectoryRow>;
}): CommunitySpaceDirectoryItem[] {
  if (params.isOfflineDemoMode) {
    return COMMUNITY_SPACES_DIRECTORY.map((s) => ({ ...s }));
  }

  const directory: CommunitySpaceDirectoryItem[] = [
    {
      id: 'all',
      name: 'All Spaces',
      category: 'Commons',
      description: 'Every authorized community space and forum in this workspace.',
      imageUrl: null,
      bannerImageUrl: null,
      iconClass: 'fa-solid fa-layer-group',
      color: null,
    },
  ];

  const seenIds = new Set<string>(['all']);

  for (const space of params.spaces ?? []) {
    const id = space.ID?.trim();
    if (!id) continue;
    const key = id.toLowerCase();
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    directory.push({
      id,
      name: space.Name?.trim() || space.Slug?.trim() || 'Community Space',
      category: space.CommunityKind?.trim() || 'Community Space',
      description: space.Description?.trim() || 'Authorized community space.',
      imageUrl: SanitizeCommunitySpaceImageUrl(space.ImageURL),
      bannerImageUrl: SanitizeCommunitySpaceImageUrl(space.BannerImageURL),
      iconClass: SanitizeCommunitySpaceIconClass(space.IconClass) ?? DEFAULT_COMMUNITY_SPACE_ICON_CLASS,
      color: SanitizeCommunitySpaceColor(space.Color),
    });
  }

  for (const forum of params.forums ?? []) {
    const candidateId = forum.SpaceID?.trim() || forum.ID?.trim();
    if (!candidateId) continue;
    const key = candidateId.toLowerCase();
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    directory.push({
      id: candidateId,
      name: forum.Name?.trim() || 'Community Forum',
      category: forum.SpaceID ? 'Community Space' : 'Forum',
      description: forum.Description?.trim() || 'Authorized community discussion forum.',
      imageUrl: null,
      bannerImageUrl: null,
      iconClass: 'fa-solid fa-comments',
      color: null,
    });
  }

  return directory;
}

/**
 * Builds Knowledge Stream topic filter pills strictly from database `ForumTopicTag` rows in live
 * sessions. Returns `COMMUNITY_TOPIC_TAGS` ONLY when `isOfflineDemoMode` is true.
 */
export function BuildDynamicTopicTags(params: {
  isOfflineDemoMode: boolean;
  topicTags?: ReadonlyArray<LiveForumTopicTagRow>;
}): string[] {
  if (params.isOfflineDemoMode) {
    return [...COMMUNITY_TOPIC_TAGS];
  }

  const seen = new Set<string>();
  const sorted = [...(params.topicTags ?? [])].sort((a, b) => {
    const countDiff = (b.PostCount ?? 0) - (a.PostCount ?? 0);
    if (countDiff !== 0) return countDiff;
    return a.Name.localeCompare(b.Name);
  });

  const tags: string[] = [];
  for (const row of sorted) {
    const name = row.Name?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(name);
  }
  return tags;
}
