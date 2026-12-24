import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import type {
  mjBizAppsCommunityForumAnswerPostEntity,
  mjBizAppsCommunityForumArtifactPostEntity,
  mjBizAppsCommunityForumInteractivePostEntity,
  mjBizAppsCommunityForumPostEntity,
  mjBizAppsCommunityForumPostReactionEntity,
  mjBizAppsCommunityForumPostTagEntity,
  mjBizAppsCommunityForumQuestionPostEntity,
} from '@mj-biz-apps/community-entities';
import type { ResolvedCommunityArtifactMetadata } from './community-artifact-viewer.ts';
import type { DraftCommunityAttachment } from './community-attachment-picker.types.ts';
import type { CommunityGraphQLExecutor } from './community-hub-mutations.ts';
import type { CommunityHubTabKey } from './community-hub-preferences.ts';

export type CommunitySpaceFilterId =
  | 'all'
  | 'architecture-standards'
  | 'product-ideation'
  | 'operations-playbooks'
  | 'governance-rfcs'
  | (string & {});

export type CommunityStreamTypeFilter =
  | 'all'
  | 'post'
  | 'verified-qa'
  | 'ideation'
  | 'living-guide';

export type CommunityCommonsEntryType = 'post' | 'verified-qa' | 'ideation' | 'living-guide';

import type { AskShareEntryType, EntitySaveResultLike } from './community-shared.types.ts';
export type { AskShareEntryType, EntitySaveResultLike };

export type CommunityBadgeTone = 'success' | 'warning' | 'danger' | 'brand' | 'neutral';

export const DEFAULT_COMMUNITY_SPACE_ICON_CLASS = 'fa-solid fa-people-roof' as const;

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

export interface CommunityStreamTypeOption {
  key: CommunityStreamTypeFilter;
  label: string;
  icon: string;
}

export interface CommunityCommonsReply {
  id: string;
  authorName: string;
  authorRole: string;
  authorInitials: string;
  timestampLabel: string;
  bodyMarkdown: string;
  isAccepted: boolean;
  upvotes: number;
  attachments?: CommunityAttachmentItem[];
}

export interface CommunityCommonsItem {
  id: string;
  title: string;
  excerpt: string;
  bodyMarkdown: string;
  spaceId: CommunitySpaceFilterId;
  spaceLabel: string;
  streamType: CommunityCommonsEntryType;
  entryTypeLabel: string;
  statusBadge: string;
  statusTone: CommunityBadgeTone;
  epistemicStatus: string | null;
  confidenceScore: number | null;
  authorName: string;
  authorRole: string;
  authorInitials: string;
  timestampLabel: string;
  tags: string[];
  upvoteCount: number;
  upvotedByMe: boolean;
  replyCount: number;
  replies: CommunityCommonsReply[];
  graduatedToDeliverable: boolean;
  promotedToSpaceId?: string | null;
  deliverableTitle: string | null;
  sourceTab: CommunityHubTabKey;
  sourcePostId: string;
  forumId?: string | null;
  artifactId?: string | null;
  pinnedArtifactVersionId?: string | null;
  pinnedVersionNumber?: number | null;
  artifactModality?: mjBizAppsCommunityForumArtifactPostEntity['ArtifactModality'] | null;
  collaborationMode?: mjBizAppsCommunityForumArtifactPostEntity['CollaborationMode'] | null;
  experienceKind?: mjBizAppsCommunityForumInteractivePostEntity['ExperienceKind'] | null;
  artifactMetadata?: ResolvedCommunityArtifactMetadata | null;
  isArtifactPost?: boolean;
  isInteractiveArtifactPost?: boolean;
  attachments?: CommunityAttachmentItem[];
}

export interface CommunityFeaturedHighlight {
  id: string;
  kind: 'canon-motion' | 'living-playbook' | 'active-graduation';
  badgeText: string;
  badgeTone: CommunityBadgeTone;
  metaText: string;
  title: string;
  summary: string;
  footerMeta: string;
  ctaLabel: string;
  targetTab: CommunityHubTabKey;
  targetItemId: string;
}

export interface CommunitySessionItem {
  id: string;
  title: string;
  scheduleLabel: string;
  groupLabel: string;
  rsvped: boolean;
}

export interface MatchedCanonQuestion {
  id: string;
  questionPostId: string | null;
  title: string;
  answerSummary: string;
  epistemicStatus: string;
  confidenceScore: number | null;
  isAccepted: boolean;
  sourceItemId: string;
}

export interface AskShareDraft {
  entryType: AskShareEntryType;
  title: string;
  spaceId: CommunitySpaceFilterId;
  body: string;
  tagsInput: string;
}

export interface AskShareValidationErrors {
  title?: string;
  body?: string;
}

export interface AskShareValidationResult {
  valid: boolean;
  errors: AskShareValidationErrors;
}

export interface AuthorizedForumOption {
  id: string;
  name: string;
  spaceId: CommunitySpaceFilterId;
  dbSpaceId?: string | null;
  forumTypeCode?: string | null;
  status?: string | null;
  postingPolicy?: string | null;
}

/**
 * Strongly-typed structural projection over `MJ_BizApps_Collaboration: Spaces` and
 * `MJ_BizApps_Community: Community Spaces` rows so `bizapps-community` compiles cleanly both
 * before and after `MJCollaborationSpaceEntity` publishes `ImageURL`.
 */
export interface CommunitySpaceRowProjection {
  ID: string;
  Name?: string | null;
  Slug?: string | null;
  CommunityKind?: string | null;
  Description?: string | null;
  IconClass?: string | null;
  Color?: string | null;
  ImageURL?: string | null;
  BannerImageURL?: string | null;
}

export interface LiveSpaceDirectoryRow {
  ID: string;
  Slug?: string | null;
  CommunityKind?: string | null;
  Name?: string | null;
  Description?: string | null;
  IconClass?: string | null;
  Color?: string | null;
  ImageURL?: string | null;
  BannerImageURL?: string | null;
}

export interface LiveForumDirectoryRow {
  ID: string;
  Name: string;
  SpaceID?: string | null;
  Description?: string | null;
}

export interface LiveForumTopicTagRow {
  ID: string;
  SpaceID?: string | null;
  Slug?: string | null;
  Name: string;
  PostCount?: number | null;
}

export interface AskSharePostEntityLike {
  ID: mjBizAppsCommunityForumPostEntity['ID'];
  ForumID: mjBizAppsCommunityForumPostEntity['ForumID'];
  AuthorUserID: mjBizAppsCommunityForumPostEntity['AuthorUserID'];
  PostTypeID: mjBizAppsCommunityForumPostEntity['PostTypeID'];
  Title: mjBizAppsCommunityForumPostEntity['Title'];
  BodyMarkdown: mjBizAppsCommunityForumPostEntity['BodyMarkdown'];
  Status: mjBizAppsCommunityForumPostEntity['Status'];
  LatestResult?: EntitySaveResultLike | null;
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
}

export interface AskShareQuestionPostEntityLike {
  ID: mjBizAppsCommunityForumQuestionPostEntity['ID'];
  LatestResult?: EntitySaveResultLike | null;
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
}

export interface AskSharePostTagEntityLike {
  ID?: mjBizAppsCommunityForumPostTagEntity['ID'];
  PostID: mjBizAppsCommunityForumPostTagEntity['PostID'];
  TopicTagID: mjBizAppsCommunityForumPostTagEntity['TopicTagID'];
  AssignedByAI: mjBizAppsCommunityForumPostTagEntity['AssignedByAI'];
  LatestResult?: EntitySaveResultLike | null;
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
}

export interface PersistAttachmentsCallbackResult {
  success: boolean;
  errorMessage: string | null;
  persistedAttachments: CommunityAttachmentItem[];
}

export type PersistAttachmentsCallback = (params: {
  postId: string;
  spaceId: string;
  drafts: ReadonlyArray<DraftCommunityAttachment>;
}) => Promise<PersistAttachmentsCallbackResult>;

export interface PersistAskShareParams {
  draft: AskShareDraft;
  isOfflineDemoMode: boolean;
  targetForumId: string | null | undefined;
  allowedForumIDs: ReadonlyArray<string>;
  authorizedForums?: ReadonlyArray<AuthorizedForumOption>;
  postTypeIdByCode: ReadonlyMap<string, string>;
  currentUserId: string | null | undefined;
  authorName: string;
  selectedTopicTagIds?: ReadonlyArray<string>;
  topicTags?: ReadonlyArray<LiveForumTopicTagRow>;
  draftAttachments?: ReadonlyArray<DraftCommunityAttachment>;
  persistAttachments?: PersistAttachmentsCallback | null;
  createForumPostEntity: (() => Promise<AskSharePostEntityLike | null>) | null;
  createQuestionPostEntity?: (() => Promise<AskShareQuestionPostEntityLike | null>) | null;
  createPostTagEntity?: (() => Promise<AskSharePostTagEntityLike | null>) | null;
}

export interface PersistAskShareResult {
  success: boolean;
  validationErrors: AskShareValidationErrors;
  errorMessage: string | null;
  persistedPostId: string | null;
  resolvedForumId: string | null;
  createdItem: CommunityCommonsItem | null;
}

export interface CommonsFilterCriteria {
  spaceFilter: CommunitySpaceFilterId;
  topicFilter: string | null;
  streamTypeFilter: CommunityStreamTypeFilter;
  searchQuery: string;
}

export interface CommonsQAInput {
  id: string;
  questionPostId: string | null;
  forumId?: string | null;
  spaceId?: CommunitySpaceFilterId | null;
  title: string;
  bodyMarkdown: string;
  epistemicStatus: mjBizAppsCommunityForumAnswerPostEntity['AIEpistemicStatus'];
  confidenceScore: number | null;
  isAccepted: boolean;
  authorName?: string | null;
  authorRole?: string | null;
  timestampLabel?: string | null;
  upvoteCount?: number | null;
  upvotedByMe?: boolean;
  replyCount?: number | null;
  replies?: ReadonlyArray<CommunityCommonsReply>;
  tags?: ReadonlyArray<string>;
  promotedToSpaceId?: string | null;
  attachments?: CommunityAttachmentItem[];
}

export interface CommonsIdeaInput {
  id: string;
  campaignId: string;
  spaceId?: CommunitySpaceFilterId | null;
  title: string;
  summary: string;
  totalPointsAllocated: number;
  effectiveQuadraticVotes: number;
  authorName?: string | null;
  authorRole?: string | null;
  timestampLabel?: string | null;
  upvoteCount?: number | null;
  upvotedByMe?: boolean;
  replyCount?: number | null;
  replies?: ReadonlyArray<CommunityCommonsReply>;
  tags?: ReadonlyArray<string>;
  promotedToSpaceId?: string | null;
  attachments?: CommunityAttachmentItem[];
}

export interface CommonsLivingDocInput {
  id: string;
  forumId?: string | null;
  spaceId?: CommunitySpaceFilterId | null;
  title: string;
  bodyMarkdown: string;
  postTypeCode: 'collaborative-doc' | 'collaborative-sheet' | 'collaborative-deck' | 'interactive-experience';
  experienceKind?: mjBizAppsCommunityForumInteractivePostEntity['ExperienceKind'] | null;
  artifactId?: string | null;
  pinnedArtifactVersionId?: string | null;
  pinnedVersionNumber?: number | null;
  artifactModality?: mjBizAppsCommunityForumArtifactPostEntity['ArtifactModality'] | null;
  collaborationMode?: mjBizAppsCommunityForumArtifactPostEntity['CollaborationMode'] | null;
  artifactMetadata?: ResolvedCommunityArtifactMetadata | null;
  isArtifactPost?: boolean;
  authorName?: string | null;
  authorRole?: string | null;
  timestampLabel?: string | null;
  upvoteCount?: number | null;
  upvotedByMe?: boolean;
  replyCount?: number | null;
  replies?: ReadonlyArray<CommunityCommonsReply>;
  tags?: ReadonlyArray<string>;
  promotedToSpaceId?: string | null;
  attachments?: CommunityAttachmentItem[];
}

export interface CommonsFeedPostInput {
  id: string;
  forumId?: string | null;
  title: string;
  bodyMarkdown: string;
  status: mjBizAppsCommunityForumPostEntity['Status'];
  authorName?: string | null;
  authorRole?: string | null;
  timestampLabel?: string | null;
  upvoteCount?: number | null;
  upvotedByMe?: boolean;
  replyCount?: number | null;
  replies?: ReadonlyArray<CommunityCommonsReply>;
  tags?: ReadonlyArray<string>;
  promotedToSpaceId?: string | null;
  spaceId?: CommunitySpaceFilterId | null;
  attachments?: CommunityAttachmentItem[];
}

export interface ReplyForumPostEntityLike {
  ID: mjBizAppsCommunityForumPostEntity['ID'];
  ForumID: mjBizAppsCommunityForumPostEntity['ForumID'];
  PostTypeID: mjBizAppsCommunityForumPostEntity['PostTypeID'];
  RootPostID: mjBizAppsCommunityForumPostEntity['RootPostID'];
  ParentPostID: mjBizAppsCommunityForumPostEntity['ParentPostID'];
  ReplyDepth: mjBizAppsCommunityForumPostEntity['ReplyDepth'];
  AuthorUserID: mjBizAppsCommunityForumPostEntity['AuthorUserID'];
  BodyMarkdown: mjBizAppsCommunityForumPostEntity['BodyMarkdown'];
  Status: mjBizAppsCommunityForumPostEntity['Status'];
  Save(): Promise<boolean>;
  Delete?(): Promise<boolean>;
  LatestResult?: { CompleteMessage?: string | null } | null;
}

export interface PersistDetailReplyParams {
  forumTypeCode?: string | null;
  item: CommunityCommonsItem;
  replyBody: string;
  authorName: string;
  authorRole?: string;
  isOfflineDemoMode: boolean;
  postTypeIdByCode: ReadonlyMap<string, string>;
  currentUserId: string | null | undefined;
  spaceId?: string | null;
  draftAttachments?: ReadonlyArray<DraftCommunityAttachment>;
  persistAttachments?: PersistAttachmentsCallback | null;
  createForumPostEntity: (() => Promise<ReplyForumPostEntityLike | null>) | null;
  reloadThreadReplies: ((rootPostId: string) => Promise<ReadonlyArray<CommunityCommonsReply>>) | null;
}

export interface PersistDetailReplyResult {
  success: boolean;
  offlineFallback: boolean;
  errorMessage: string | null;
  statusMessage: string | null;
  replies: ReadonlyArray<CommunityCommonsReply>;
  replyCount: number;
  persistedReplyId?: string | null;
  persistedAttachments?: CommunityAttachmentItem[];
}

export interface ForumPostReactionEntityLike {
  ID: mjBizAppsCommunityForumPostReactionEntity['ID'];
  PostID: mjBizAppsCommunityForumPostReactionEntity['PostID'];
  UserID: mjBizAppsCommunityForumPostReactionEntity['UserID'];
  ReactionKind: mjBizAppsCommunityForumPostReactionEntity['ReactionKind'];
  Weight: mjBizAppsCommunityForumPostReactionEntity['Weight'];
  Save(): Promise<boolean>;
  Delete(): Promise<boolean>;
  LatestResult?: { CompleteMessage?: string | null } | null;
}

export interface ToggleReactionParams {
  item: CommunityCommonsItem;
  isOfflineDemoMode: boolean;
  currentUserId: string | null | undefined;
  reactionKind?: mjBizAppsCommunityForumPostReactionEntity['ReactionKind'];
  executor?: CommunityGraphQLExecutor | null;
  findExistingReactionId:
    | ((
        postId: string,
        userId: string,
        kind: mjBizAppsCommunityForumPostReactionEntity['ReactionKind'],
      ) => Promise<string | null>)
    | null;
  loadReactionEntityById: ((reactionId: string) => Promise<ForumPostReactionEntityLike | null>) | null;
  createReactionEntity: (() => Promise<ForumPostReactionEntityLike | null>) | null;
  refreshPostReactionScore: ((postId: string) => Promise<number | null>) | null;
}

export interface ToggleReactionResult {
  success: boolean;
  offlineFallback: boolean;
  upvotedByMe: boolean;
  upvoteCount: number;
  errorMessage: string | null;
}
