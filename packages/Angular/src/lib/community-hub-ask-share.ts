import { UUIDsEqual } from '@memberjunction/global';
import type { CommunityAttachmentEntryType, CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import {
  ResolveComposerAttachmentEntryType,
  SyncDraftsForEntryTypeChange,
  type DraftCommunityAttachment,
} from './community-attachment-picker.ts';
import { computeDeflectionMatches } from './community-hub-actions-service.ts';
import {
  FilterAskShareTopicTagSuggestions,
  FilterForumsForAskShareEntryType,
  type AskShareEntryType,
  type AskShareValidationErrors,
  type AuthorizedForumOption,
  type CommunityCommonsItem,
  type CommunitySpaceFilterId,
  type LiveForumTopicTagRow,
} from './community-hub-commons.ts';
import {
  resolveTagKeydownAction,
  submitAskShareViaHub,
} from './community-hub-interactions-coordinator.ts';
import type {
  CommunityHubFeedPost,
  CommunityHubLivingDocItem,
  CommunityHubQACanonItem,
} from './community-hub-models.ts';
import { buildDeflectionFallbackMatches } from './community-hub-overlay.ts';
import type { AskFirstLiveMatch } from './community-hub-wedge.ts';

export function filterAvailableAskShareTopicTags(params: {
  isOfflineDemoMode: boolean;
  authorizedForums: ReadonlyArray<AuthorizedForumOption>;
  askShareForumId: string;
  loadedTopicTags: ReadonlyArray<LiveForumTopicTagRow>;
}): ReadonlyArray<LiveForumTopicTagRow> {
  if (params.isOfflineDemoMode) {
    return [];
  }
  const matchedForum = params.authorizedForums.find((f) => UUIDsEqual(f.id, params.askShareForumId));
  const targetSpaceId = matchedForum?.dbSpaceId?.trim() || null;
  if (!targetSpaceId) {
    return params.loadedTopicTags;
  }
  return params.loadedTopicTags.filter(
    (t) => !t.SpaceID || UUIDsEqual(t.SpaceID, targetSpaceId),
  );
}

export function resolveSelectedAskShareTopicTags(params: {
  availableTags: ReadonlyArray<LiveForumTopicTagRow>;
  selectedTagIds: ReadonlyArray<string>;
}): ReadonlyArray<LiveForumTopicTagRow> {
  const byId = new Map(params.availableTags.map((t) => [t.ID.toLowerCase(), t]));
  return params.selectedTagIds
    .map((id) => byId.get(id.toLowerCase()))
    .filter((m): m is LiveForumTopicTagRow => Boolean(m));
}

export function getAskShareTagSuggestions(params: {
  availableTags: ReadonlyArray<LiveForumTopicTagRow>;
  query: string;
  selectedTagIds: ReadonlyArray<string>;
}): ReadonlyArray<LiveForumTopicTagRow> {
  return FilterAskShareTopicTagSuggestions({
    availableTags: params.availableTags,
    query: params.query,
    selectedTagIds: params.selectedTagIds,
    maxResults: 8,
  });
}

export function toggleTopicTagSelection(
  selectedTagIds: ReadonlyArray<string>,
  tagId: string,
): string[] {
  const exists = selectedTagIds.some((id) => UUIDsEqual(id, tagId));
  return exists
    ? selectedTagIds.filter((id) => !UUIDsEqual(id, tagId))
    : [...selectedTagIds, tagId];
}

export function applySelectTagSuggestion(params: {
  tag: LiveForumTopicTagRow;
  selectedTagIds: ReadonlyArray<string>;
  tagsInput: string;
}): { selectedTagIds: string[]; tagsInput: string } {
  const alreadySelected = params.selectedTagIds.some((id) => UUIDsEqual(id, params.tag.ID));
  const nextSelected = alreadySelected
    ? [...params.selectedTagIds]
    : [...params.selectedTagIds, params.tag.ID];
  const lastCommaIdx = params.tagsInput.lastIndexOf(',');
  const prefix = lastCommaIdx >= 0 ? params.tagsInput.slice(0, lastCommaIdx).trim() : '';
  const nextTags = prefix ? `${prefix}, ` : '';
  return { selectedTagIds: nextSelected, tagsInput: nextTags };
}

export function resolveEntryTypeChangeState(params: {
  nextType: AskShareEntryType;
  isOfflineDemoMode: boolean;
  currentForumId: string;
  currentSpaceId: CommunitySpaceFilterId;
  activeSpaceFilter: CommunitySpaceFilterId;
  authorizedForums: ReadonlyArray<AuthorizedForumOption>;
  selectedTagIds: ReadonlyArray<string>;
  attachments: ReadonlyArray<DraftCommunityAttachment>;
}): {
  forumId: string;
  spaceId: CommunitySpaceFilterId;
  selectedTagIds: string[];
  attachments: DraftCommunityAttachment[];
} {
  const nextEntryType = ResolveComposerAttachmentEntryType('post', params.nextType);
  const nextAttachments = SyncDraftsForEntryTypeChange([...params.attachments], nextEntryType);
  let forumId = params.currentForumId;
  let spaceId = params.currentSpaceId;
  let selectedTagIds = [...params.selectedTagIds];

  if (!params.isOfflineDemoMode) {
    const prevForum = params.authorizedForums.find((f) => UUIDsEqual(f.id, params.currentForumId));
    const compatible = FilterForumsForAskShareEntryType(
      params.authorizedForums,
      params.nextType,
      params.activeSpaceFilter,
    );
    if (!compatible.some((f) => UUIDsEqual(f.id, params.currentForumId))) {
      const sameSpaceMatch = prevForum?.dbSpaceId
        ? compatible.find((f) => f.dbSpaceId && UUIDsEqual(f.dbSpaceId, prevForum.dbSpaceId!))
        : undefined;
      const nextForum = sameSpaceMatch ?? compatible[0] ?? null;
      forumId = nextForum?.id ?? '';
      if (nextForum) {
        spaceId = nextForum.spaceId;
      }
      const keptSpace =
        Boolean(prevForum?.dbSpaceId) &&
        Boolean(nextForum?.dbSpaceId) &&
        UUIDsEqual(prevForum!.dbSpaceId!, nextForum!.dbSpaceId!);
      if (!keptSpace) {
        selectedTagIds = [];
      }
    }
  }
  return { forumId, spaceId, selectedTagIds, attachments: nextAttachments };
}

export function resolveInitialAskShareSelection(params: {
  isOfflineDemoMode: boolean;
  entryType: AskShareEntryType;
  authorizedForums: ReadonlyArray<AuthorizedForumOption>;
  activeSpaceFilter: CommunitySpaceFilterId;
}): { forumId: string; spaceId: CommunitySpaceFilterId } {
  if (!params.isOfflineDemoMode && params.authorizedForums.length > 0) {
    const compatible = FilterForumsForAskShareEntryType(
      params.authorizedForums,
      params.entryType,
      params.activeSpaceFilter,
    );
    const preferred = compatible[0] ?? params.authorizedForums[0];
    return {
      forumId: preferred?.id ?? '',
      spaceId: preferred?.spaceId ?? 'architecture-standards',
    };
  }
  return {
    forumId: '',
    spaceId: params.activeSpaceFilter !== 'all' ? params.activeSpaceFilter : 'architecture-standards',
  };
}

export function resolveForumChangeState(params: {
  nextForumId: string;
  currentForumId: string;
  authorizedForums: ReadonlyArray<AuthorizedForumOption>;
  currentSpaceId: CommunitySpaceFilterId;
  selectedTagIds: ReadonlyArray<string>;
}): { forumId: string; spaceId: CommunitySpaceFilterId; selectedTagIds: string[] } {
  const prevForum = params.authorizedForums.find((f) => UUIDsEqual(f.id, params.currentForumId));
  const matched = params.authorizedForums.find((f) => UUIDsEqual(f.id, params.nextForumId));
  const sameSpace =
    Boolean(prevForum?.dbSpaceId) &&
    Boolean(matched?.dbSpaceId) &&
    UUIDsEqual(prevForum!.dbSpaceId!, matched!.dbSpaceId!);
  return {
    forumId: params.nextForumId,
    spaceId: matched ? matched.spaceId : params.currentSpaceId,
    selectedTagIds: sameSpace ? [...params.selectedTagIds] : [],
  };
}

export function buildCreatedAskShareEntries(params: {
  entryType: AskShareEntryType;
  newItem: CommunityCommonsItem;
  resolvedForumId: string | null;
}): {
  feedPost: CommunityHubFeedPost;
  qaEntry: CommunityHubQACanonItem | null;
  docEntry: CommunityHubLivingDocItem | null;
} {
  const { newItem, resolvedForumId } = params;
  const feedPost: CommunityHubFeedPost = {
    id: newItem.sourcePostId,
    forumId: resolvedForumId ?? newItem.forumId ?? null,
    title: newItem.title,
    bodyMarkdown: newItem.bodyMarkdown,
    status: 'Published',
    authorName: newItem.authorName,
    authorRole: newItem.authorRole,
    replyCount: 0,
    reactionScore: 0,
    promotedToSpaceId: null,
    attachments: newItem.attachments,
  };
  let qaEntry: CommunityHubQACanonItem | null = null;
  let docEntry: CommunityHubLivingDocItem | null = null;
  if (params.entryType === 'Question') {
    qaEntry = {
      id: newItem.sourcePostId,
      questionPostId: newItem.sourcePostId,
      forumId: resolvedForumId,
      title: newItem.title,
      bodyMarkdown: newItem.bodyMarkdown,
      epistemicStatus: 'Novel Insight',
      confidenceScore: null,
      isAccepted: false,
      reactionScore: 0,
      replyCount: 0,
      promotedToSpaceId: null,
      attachments: newItem.attachments,
    };
  } else if (params.entryType === 'Playbook Note') {
    docEntry = {
      id: newItem.sourcePostId,
      forumId: resolvedForumId,
      title: newItem.title,
      bodyMarkdown: newItem.bodyMarkdown,
      postTypeCode: 'collaborative-doc',
      reactionScore: 0,
      replyCount: 0,
      promotedToSpaceId: null,
      attachments: newItem.attachments,
    };
  }
  return { feedPost, qaEntry, docEntry };
}

export interface AskShareHostContext {
  isOfflineDemoMode: () => boolean;
  authorizedForums: () => ReadonlyArray<AuthorizedForumOption>;
  allowedForumIDs: () => ReadonlyArray<string>;
  loadedTopicTags: () => ReadonlyArray<LiveForumTopicTagRow>;
  activeSpaceFilter: () => CommunitySpaceFilterId;
  qaCanonItems: () => ReadonlyArray<CommunityHubQACanonItem>;
  commonsItems: () => ReadonlyArray<CommunityCommonsItem>;
  postTypeIdByCode: Map<string, string>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  getAttachments: () => DraftCommunityAttachment[];
  setAttachments: (next: DraftCommunityAttachment[]) => void;
  onCreated: (created: {
    entryType: AskShareEntryType;
    newItem: CommunityCommonsItem;
    resolvedForumId: string | null;
  }) => void;
  onInspectDeflection: (qaId: string) => void;
  captureTrigger: () => HTMLElement | null;
  scheduleFocus: () => void;
  restoreFocus: (trigger: HTMLElement | null) => void;
  markForCheck: () => void;
}

export class AskShareComposerController {
  public isOpen = false;
  public entryType: AskShareEntryType = 'Question';
  public title = '';
  public spaceId: CommunitySpaceFilterId = 'architecture-standards';
  public forumId = '';
  public body = '';
  public tags = '';
  public selectedTagIds: string[] = [];
  public tagInputFocused = false;
  public tagHighlightIndex = 0;
  public validationErrors: AskShareValidationErrors = {};
  public error: string | null = null;
  public attachmentError: string | null = null;
  public liveDeflections: AskFirstLiveMatch[] = [];

  private deflectionNonce = 0;
  private lastTrigger: HTMLElement | null = null;
  private readonly host: AskShareHostContext;

  constructor(host: AskShareHostContext) {
    this.host = host;
  }

  public get attachmentEntryType(): CommunityAttachmentEntryType {
    return ResolveComposerAttachmentEntryType('post', this.entryType);
  }

  public get compatibleForums(): ReadonlyArray<AuthorizedForumOption> {
    return FilterForumsForAskShareEntryType(
      this.host.authorizedForums(),
      this.entryType,
      this.host.activeSpaceFilter(),
    );
  }

  public get availableTopicTags(): ReadonlyArray<LiveForumTopicTagRow> {
    return filterAvailableAskShareTopicTags({
      isOfflineDemoMode: this.host.isOfflineDemoMode(),
      authorizedForums: this.host.authorizedForums(),
      askShareForumId: this.forumId,
      loadedTopicTags: this.host.loadedTopicTags(),
    });
  }

  public get selectedTopicTags(): ReadonlyArray<LiveForumTopicTagRow> {
    return resolveSelectedAskShareTopicTags({
      availableTags: this.availableTopicTags,
      selectedTagIds: this.selectedTagIds,
    });
  }

  public get tagSuggestions(): ReadonlyArray<LiveForumTopicTagRow> {
    return getAskShareTagSuggestions({
      availableTags: this.availableTopicTags,
      query: this.tags,
      selectedTagIds: this.selectedTagIds,
    });
  }

  public get isTagMenuOpen(): boolean {
    return this.tagInputFocused && this.tagSuggestions.length > 0;
  }

  public get deflectionMatches(): ReadonlyArray<AskFirstLiveMatch> {
    if (this.liveDeflections.length > 0) {
      return this.liveDeflections;
    }
    return buildDeflectionFallbackMatches(this.title, this.host.qaCanonItems());
  }

  public isTopicTagSelected(tagId: string): boolean {
    return this.selectedTagIds.some((id) => UUIDsEqual(id, tagId));
  }

  public toggleTopicTag(tagId: string): void {
    this.selectedTagIds = toggleTopicTagSelection(this.selectedTagIds, tagId);
    this.host.markForCheck();
  }

  public removeTopicTag(tagId: string): void {
    this.selectedTagIds = this.selectedTagIds.filter((id) => !UUIDsEqual(id, tagId));
    this.host.markForCheck();
  }

  public onTagInputFocus(): void {
    this.tagInputFocused = true;
    this.tagHighlightIndex = 0;
    this.host.markForCheck();
  }

  public onTagInputBlur(): void {
    this.tagInputFocused = false;
    this.host.markForCheck();
  }

  public onTagInputChange(nextValue: string): void {
    this.tags = nextValue;
    this.tagInputFocused = true;
    this.tagHighlightIndex = 0;
    this.host.markForCheck();
  }

  public selectTagSuggestion(tag: LiveForumTopicTagRow): void {
    const next = applySelectTagSuggestion({
      tag,
      selectedTagIds: this.selectedTagIds,
      tagsInput: this.tags,
    });
    this.selectedTagIds = next.selectedTagIds;
    this.tags = next.tagsInput;
    this.tagHighlightIndex = 0;
    this.host.markForCheck();
  }

  public onTagInputKeydown(event: KeyboardEvent): void {
    const action = resolveTagKeydownAction({
      key: event.key,
      suggestions: this.tagSuggestions,
      menuOpen: this.isTagMenuOpen,
      highlightIndex: this.tagHighlightIndex,
      tagsInput: this.tags,
      selectedTagIds: this.selectedTagIds,
    });
    if (action.type === 'none') {
      return;
    }
    if (action.type === 'highlight') {
      event.preventDefault();
      this.tagInputFocused = true;
      this.tagHighlightIndex = action.index;
    } else if (action.type === 'select') {
      event.preventDefault();
      this.selectTagSuggestion(action.tag);
    } else if (action.type === 'close') {
      event.preventDefault();
      event.stopPropagation();
      this.tagInputFocused = false;
    } else if (action.type === 'pop') {
      this.selectedTagIds = this.selectedTagIds.slice(0, -1);
    }
    this.host.markForCheck();
  }

  public onEntryTypeChange(nextType: AskShareEntryType): void {
    this.entryType = nextType;
    this.error = null;
    const next = resolveEntryTypeChangeState({
      nextType,
      isOfflineDemoMode: this.host.isOfflineDemoMode(),
      currentForumId: this.forumId,
      currentSpaceId: this.spaceId,
      activeSpaceFilter: this.host.activeSpaceFilter(),
      authorizedForums: this.host.authorizedForums(),
      selectedTagIds: this.selectedTagIds,
      attachments: this.host.getAttachments(),
    });
    this.forumId = next.forumId;
    this.spaceId = next.spaceId;
    this.selectedTagIds = next.selectedTagIds;
    this.host.setAttachments(next.attachments);
    this.host.markForCheck();
  }

  public open(defaultType: AskShareEntryType = 'Question'): void {
    if (!this.isOpen) {
      this.lastTrigger = this.host.captureTrigger();
    }
    const initial = resolveInitialAskShareSelection({
      isOfflineDemoMode: this.host.isOfflineDemoMode(),
      entryType: defaultType,
      authorizedForums: this.host.authorizedForums(),
      activeSpaceFilter: this.host.activeSpaceFilter(),
    });
    this.isOpen = true;
    this.entryType = defaultType;
    this.title = '';
    this.forumId = initial.forumId;
    this.spaceId = initial.spaceId;
    this.body = '';
    this.tags = '';
    this.selectedTagIds = [];
    this.tagInputFocused = false;
    this.tagHighlightIndex = 0;
    this.validationErrors = {};
    this.error = null;
    this.host.setAttachments([]);
    this.attachmentError = null;
    this.host.markForCheck();
    this.host.scheduleFocus();
  }

  public onForumChange(forumId: string): void {
    const next = resolveForumChangeState({
      nextForumId: forumId,
      currentForumId: this.forumId,
      authorizedForums: this.host.authorizedForums(),
      currentSpaceId: this.spaceId,
      selectedTagIds: this.selectedTagIds,
    });
    this.forumId = next.forumId;
    this.spaceId = next.spaceId;
    this.selectedTagIds = next.selectedTagIds;
    this.tagHighlightIndex = 0;
    this.error = null;
    this.host.markForCheck();
  }

  public async onTitleChange(nextTitle: string): Promise<void> {
    this.title = nextTitle;
    const nonce = ++this.deflectionNonce;
    if (nextTitle.trim().length < 4) {
      this.liveDeflections = [];
      this.host.markForCheck();
      return;
    }
    const matches = await computeDeflectionMatches({
      queryText: nextTitle.trim(),
      qaCanonItems: this.host.qaCanonItems(),
      commonsItems: this.host.commonsItems(),
    });
    if (nonce !== this.deflectionNonce) {
      return;
    }
    this.liveDeflections = matches;
    this.host.markForCheck();
  }

  public close(): void {
    const trigger = this.lastTrigger;
    this.lastTrigger = null;
    this.isOpen = false;
    this.tagInputFocused = false;
    this.tagHighlightIndex = 0;
    this.liveDeflections = [];
    this.validationErrors = {};
    this.error = null;
    this.host.setAttachments([]);
    this.attachmentError = null;
    this.host.markForCheck();
    this.host.restoreFocus(trigger);
  }

  public inspectDeflection(qaId: string): void {
    this.close();
    this.host.onInspectDeflection(qaId);
  }

  public async submit(): Promise<void> {
    this.error = null;
    if (this.attachmentError) {
      this.error = this.attachmentError;
      this.host.markForCheck();
      return;
    }
    const outcome = await submitAskShareViaHub({
      entryType: this.entryType,
      title: this.title,
      spaceId: this.spaceId,
      body: this.body,
      tagsInput: this.tags,
      targetForumId: this.forumId,
      allowedForumIDs: this.host.allowedForumIDs(),
      authorizedForums: this.host.authorizedForums(),
      postTypeIdByCode: this.host.postTypeIdByCode,
      isOfflineDemoMode: this.host.isOfflineDemoMode(),
      selectedTopicTagIds: this.selectedTagIds,
      topicTags: this.host.loadedTopicTags(),
      draftAttachments: this.host.getAttachments(),
      attachmentsByPostId: this.host.attachmentsByPostId,
    });
    if (!outcome.success || !outcome.createdItem) {
      this.validationErrors = outcome.validationErrors;
      this.error = outcome.errorMessage;
      this.host.markForCheck();
      return;
    }
    this.host.onCreated({
      entryType: this.entryType,
      newItem: outcome.createdItem,
      resolvedForumId: outcome.resolvedForumId ?? null,
    });
    this.title = '';
    this.body = '';
    this.tags = '';
    this.selectedTagIds = [];
    this.host.setAttachments([]);
    this.attachmentError = null;
    this.validationErrors = {};
    this.error = null;
    this.close();
  }
}
