import {
  BaseEntity,
  LogError,
  RunView,
  type EntityField,
  type RunViewParams,
  type RunViewResult,
  type UserInfo,
} from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
  NotificationEngine,
  type DeliveryChannels,
  type NotificationResult,
  type SendNotificationParams,
} from '@memberjunction/notifications';
import {
  AssertValidUUID,
  BuildModerationPostExcerpt,
  COMMUNITY_APPLICATION_ID,
  COMMUNITY_NOTIFICATION_TYPE_NAMES,
  ClaimCommunityNotificationDispatchKey,
  EscapeSqlLiteral,
  ExtractCommunityMentions,
  PartitionReplyAndMentionRecipients,
  ReleaseCommunityNotificationDispatchKey,
  type CommunityJsonObject,
  type CommunityModerationCardConfig,
  type CommunityNotificationPriority,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES, type IForumRoleTypeDescriptor } from '@mj-biz-apps/community-entities';
import { CommunityEngine } from '../CommunityEngine.ts';
import { validUuidOrNull } from '../entities/server-entity-helpers.ts';

const USER_NOTIFICATIONS_ENTITY_NAME = 'MJ: User Notifications';
const USERS_ENTITY_NAME = 'MJ: Users';
const COLLAB_SPACE_MEMBERS_ENTITY_NAME = 'MJ_BizApps_Collaboration: Space Members';
const COLLAB_SPACE_ROLES_ENTITY_NAME = 'MJ_BizApps_Collaboration: Space Role Types';
const REDACTION_EXCERPT_PLACEHOLDER =
  '[Content withheld from notification preview — flagged for Needs Redaction. Open post in Moderation Queue to review.]';

/**
 * Strongly typed Edge 10 Unified Inbox extension over `SendNotificationParams`.
 * Compiles cleanly against `@memberjunction/notifications@6.3.0-edge.4..8` and
 * passes Edge 10 fields natively at runtime.
 */
export interface ExtendedSendNotificationParams {
  userId: string;
  typeNameOrId: string;
  title: string;
  message: string;
  resourceTypeId?: string;
  resourceRecordId?: string;
  resourceConfiguration?: CommunityJsonObject | string;
  templateData?: CommunityJsonObject;
  forceDeliveryChannels?: DeliveryChannels;
  allowedDeliveryChannels?: Partial<DeliveryChannels>;
  priority?: CommunityNotificationPriority;
  needsAction?: boolean;
  resourceEntityName?: string;
  sourceApplicationId?: string;
  allowFallbackEmail?: boolean;
}

interface UserNotificationStampableEntity extends BaseEntity {
  ID?: string;
  ActionCompletedAt?: Date | null;
}

interface ForumMemberLookupRow {
  UserID: string;
  ForumRoleTypeID: string;
  Status: string;
}

interface ForumRoleLookupRow {
  ID: string;
  CanConfigureForum: boolean;
  CanModerateQueue: boolean;
  IsActive?: boolean;
}

interface SpaceMemberLookupRow {
  UserID: string;
  SpaceRoleTypeID: string;
  Status: string;
}

interface SpaceRoleLookupRow {
  ID: string;
  CanSeeTeamBand: boolean;
  IsActive?: boolean;
}

interface SubscriptionLookupRow {
  UserID: string;
  ForumID: string | null;
  RootPostID: string | null;
  DeliveryLevel: 'Digest Only' | 'Every Post' | 'First Post Only' | 'Muted';
}

interface UserLookupRow {
  ID: string;
  Name: string | null;
  Email: string | null;
}

interface PostLookupRow {
  ID: string;
  ForumID: string;
  RootPostID: string | null;
  ParentPostID: string | null;
  AuthorUserID: string | null;
  Title: string | null;
  BodyMarkdown: string;
  VisibilityBand: 'Shared' | 'Team';
  Status: string;
}

interface ForumVisibilityRow {
  ID: string;
  SpaceID: string;
  Name: string;
  VisibilityBand: string;
  InheritsSpaceMembers?: boolean;
}

/**
 * Ensures `NotificationEngine.Instance` is configured and sends a notification through
 * `NotificationEngine.Instance.SendNotification` (never writing notification records directly).
 * Fails gracefully so notification delivery issues never break primary domain transactions.
 */
export async function SendCommunityNotification(
  params: ExtendedSendNotificationParams,
  contextUser: UserInfo,
): Promise<NotificationResult | null> {
  const validUserId = validUuidOrNull(params.userId);
  if (!validUserId) {
    return null;
  }

  try {
    const engine = NotificationEngine.Instance;
    if (!engine.Loaded) {
      await engine.Config(false, contextUser);
    }
    const payload: ExtendedSendNotificationParams = {
      ...params,
      userId: validUserId,
      sourceApplicationId: params.sourceApplicationId ?? COMMUNITY_APPLICATION_ID,
    };
    return await engine.SendNotification(payload as SendNotificationParams, contextUser);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`SendCommunityNotification failed (${params.typeNameOrId} -> ${validUserId}): ${msg}`);
    return null;
  }
}

export interface StampCommunityNotificationsActionCompletedParams {
  resourceRecordIds: ReadonlyArray<string>;
  contextUser: UserInfo;
  notificationTypeId?: string | null;
  userId?: string | null;
  excludeNotificationIds?: ReadonlyArray<string>;
  completedAt?: Date;
}

function setActionCompletedAtField(row: UserNotificationStampableEntity, completedAt: Date): boolean {
  const fields: ReadonlyArray<EntityField> | undefined = Array.isArray(row.Fields) ? row.Fields : undefined;
  const field = fields?.find((f) => f.Name === 'ActionCompletedAt');
  if (field) {
    field.Value = completedAt;
    return true;
  }
  if ('ActionCompletedAt' in row) {
    row.ActionCompletedAt = completedAt;
    return true;
  }
  return false;
}

/**
 * Stamps `ActionCompletedAt` on all open (`ActionCompletedAt IS NULL`) `MJ: User Notifications`
 * records referencing any of the provided `resourceRecordIds`.
 * Uses `RunView` with `ResultType: 'entity_object'` — never creates notification records directly —
 * and fails gracefully on pre-Edge-10 schemas.
 */
export async function StampCommunityNotificationsActionCompleted(
  params: StampCommunityNotificationsActionCompletedParams,
): Promise<number> {
  const validRecordIds: string[] = [];
  const seen = new Set<string>();
  for (const rawId of params.resourceRecordIds) {
    const valid = validUuidOrNull(rawId);
    if (!valid) continue;
    const key = valid.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      validRecordIds.push(valid);
    }
  }
  if (validRecordIds.length === 0) {
    return 0;
  }

  const excludedIds = new Set(
    (params.excludeNotificationIds ?? []).map((id) => id.trim().toLowerCase()),
  );

  const clauses: string[] = [];
  if (validRecordIds.length === 1) {
    const safeId = EscapeSqlLiteral(AssertValidUUID(validRecordIds[0], 'resourceRecordId'));
    clauses.push(`ResourceRecordID = '${safeId}'`);
  } else {
    const inList = validRecordIds
      .map((id, idx) => `'${EscapeSqlLiteral(AssertValidUUID(id, `resourceRecordIds[${idx}]`))}'`)
      .join(', ');
    clauses.push(`ResourceRecordID IN (${inList})`);
  }
  clauses.push('ActionCompletedAt IS NULL');

  if (params.notificationTypeId) {
    const validTypeId = validUuidOrNull(params.notificationTypeId);
    if (validTypeId) {
      clauses.push(`NotificationTypeID = '${EscapeSqlLiteral(validTypeId)}'`);
    }
  }

  if (params.userId) {
    const validUserId = validUuidOrNull(params.userId);
    if (validUserId) {
      clauses.push(`UserID = '${EscapeSqlLiteral(validUserId)}'`);
    }
  }

  const now = params.completedAt ?? new Date();
  let stampedCount = 0;

  try {
    const rv = new RunView();
    const res = await rv.RunView<UserNotificationStampableEntity>(
      {
        EntityName: USER_NOTIFICATIONS_ENTITY_NAME,
        ExtraFilter: clauses.join(' AND '),
        // Full entity_object load required for Save(); never exposed to callers.
        Fields: undefined,
        ResultType: 'entity_object',
        MaxRows: 500,
      },
      params.contextUser,
    );

    if (!res?.Success || !Array.isArray(res.Results) || res.Results.length === 0) {
      return 0;
    }

    for (const row of res.Results) {
      const rowId = typeof row.ID === 'string' ? row.ID.trim().toLowerCase() : null;
      if (rowId && excludedIds.has(rowId)) {
        continue;
      }
      if (!setActionCompletedAtField(row, now)) {
        continue;
      }
      try {
        const saved = await row.Save();
        if (saved) {
          stampedCount += 1;
        }
      } catch (saveErr) {
        const msg = saveErr instanceof Error ? saveErr.message : String(saveErr);
        LogError(`Failed to save ActionCompletedAt stamp on notification: ${msg}`);
      }
    }
  } catch (err) {
    // Gracefully handle pre-Edge-10 schemas where ActionCompletedAt may not yet exist.
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`StampCommunityNotificationsActionCompleted skipped: ${msg}`);
  }

  return stampedCount;
}

/**
 * Resolves active forum moderator (and optionally forum-admin-only) user IDs for a given `ForumID`.
 * Filters `ForumMembers` directly by moderator/admin `ForumRoleTypeID`s so large forums (>200 members)
 * never truncate moderators.
 */
export async function ResolveForumModeratorUserIds(
  forumId: string,
  contextUser: UserInfo,
  options?: { adminsOnly?: boolean; excludeUserId?: string | null },
): Promise<string[]> {
  const validForumId = validUuidOrNull(forumId);
  if (!validForumId) {
    return [];
  }

  try {
    const rv = new RunView();
    const roleMap = new Map<
      string,
      Pick<IForumRoleTypeDescriptor, 'ID' | 'CanConfigureForum' | 'CanModerateQueue' | 'IsActive'>
    >();

    for (const cached of CommunityEngine.Instance.ForumRoleTypes) {
      if (cached.IsActive !== false && (cached.CanModerateQueue || cached.CanConfigureForum)) {
        roleMap.set(cached.ID.toLowerCase(), cached);
      }
    }

    if (roleMap.size === 0) {
      const roleRes = await rv.RunView<ForumRoleLookupRow>(
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumRoleTypes,
          ExtraFilter: 'IsActive = 1 AND (CanModerateQueue = 1 OR CanConfigureForum = 1)',
          Fields: ['ID', 'CanConfigureForum', 'CanModerateQueue', 'IsActive'],
          ResultType: 'simple',
          MaxRows: 100,
        },
        contextUser,
      );
      if (roleRes?.Success && roleRes.Results) {
        for (const role of roleRes.Results) {
          if (role.IsActive !== false && (role.CanModerateQueue || role.CanConfigureForum)) {
            roleMap.set(role.ID.toLowerCase(), {
              ID: role.ID,
              CanConfigureForum: Boolean(role.CanConfigureForum),
              CanModerateQueue: Boolean(role.CanModerateQueue),
              IsActive: role.IsActive ?? true,
            });
          }
        }
      }
    }

    if (roleMap.size === 0) {
      return [];
    }

    const modRoleIds = Array.from(roleMap.values())
      .map((r) => validUuidOrNull(r.ID))
      .filter((id): id is string => id !== null);
    if (modRoleIds.length === 0) {
      return [];
    }

    const roleInList = modRoleIds.map((id) => `'${EscapeSqlLiteral(id)}'`).join(', ');
    const memberRes = await rv.RunView<ForumMemberLookupRow>(
      {
        EntityName: COMMUNITY_ENTITY_NAMES.ForumMembers,
        ExtraFilter: `ForumID = '${EscapeSqlLiteral(validForumId)}' AND Status = 'Active' AND ForumRoleTypeID IN (${roleInList})`,
        Fields: ['UserID', 'ForumRoleTypeID', 'Status'],
        ResultType: 'simple',
        MaxRows: 500,
      },
      contextUser,
    );
    if (!memberRes?.Success || !memberRes.Results || memberRes.Results.length === 0) {
      return [];
    }

    const excludeKey = options?.excludeUserId?.trim().toLowerCase() ?? null;
    const adminIds = new Map<string, string>();
    const moderatorIds = new Map<string, string>();

    for (const member of memberRes.Results) {
      const validUserId = validUuidOrNull(member.UserID);
      if (!validUserId) continue;
      const userKey = validUserId.toLowerCase();
      if (excludeKey && userKey === excludeKey) continue;

      const role = roleMap.get(member.ForumRoleTypeID.trim().toLowerCase());
      if (!role || role.IsActive === false) continue;

      if (role.CanConfigureForum) {
        adminIds.set(userKey, validUserId);
      }
      if (role.CanModerateQueue || role.CanConfigureForum) {
        moderatorIds.set(userKey, validUserId);
      }
    }

    if (options?.adminsOnly && adminIds.size > 0) {
      return Array.from(adminIds.values());
    }
    return Array.from(moderatorIds.values());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`ResolveForumModeratorUserIds failed for forum ${validForumId}: ${msg}`);
    return [];
  }
}

/**
 * Resolves normalized `@mention` handles to active MemberJunction `MJ: Users` IDs.
 * Matches exact email, email local-part (`handle@%`), or normalized display name safely.
 * Callers MUST further intersect matched IDs with Space/Forum/Band authorization before sending.
 */
export async function ResolveMentionedUserIds(
  mentionHandles: ReadonlyArray<string>,
  contextUser: UserInfo,
): Promise<string[]> {
  if (mentionHandles.length === 0) {
    return [];
  }

  const normalizedHandles = Array.from(
    new Set(
      mentionHandles
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h.length >= 2 && h.length <= 128),
    ),
  ).slice(0, 25);

  if (normalizedHandles.length === 0) {
    return [];
  }

  const predicates: string[] = [];
  for (const handle of normalizedHandles) {
    const escaped = EscapeSqlLiteral(handle);
    if (handle.includes('@')) {
      predicates.push(`LOWER(Email) = '${escaped}'`);
    } else {
      const nameVariant = EscapeSqlLiteral(handle.replace(/[._-]+/g, ' '));
      predicates.push(`LOWER(Email) LIKE '${escaped}@%'`);
      predicates.push(`LOWER(Name) = '${nameVariant}'`);
    }
  }

  try {
    const res = await new RunView().RunView<UserLookupRow>(
      {
        EntityName: USERS_ENTITY_NAME,
        ExtraFilter: `IsActive = 1 AND (${predicates.join(' OR ')})`,
        Fields: ['ID', 'Name', 'Email'],
        ResultType: 'simple',
        MaxRows: 100,
      },
      contextUser,
    );
    if (!res?.Success || !res.Results) {
      return [];
    }

    const seen = new Map<string, string>();
    for (const userRow of res.Results) {
      const validId = validUuidOrNull(userRow.ID);
      if (!validId) continue;
      const emailLower = userRow.Email?.trim().toLowerCase() ?? '';
      const emailLocal = emailLower.includes('@') ? emailLower.split('@')[0] : '';
      const nameLower = userRow.Name?.trim().toLowerCase() ?? '';
      const nameSlug = nameLower.replace(/\s+/g, '.');
      const nameCompact = nameLower.replace(/\s+/g, '');

      const matched = normalizedHandles.some((handle) => {
        if (handle.includes('@')) {
          return emailLower === handle;
        }
        const handleWords = handle.replace(/[._-]+/g, ' ');
        return (
          emailLocal === handle ||
          nameLower === handleWords ||
          nameSlug === handle ||
          nameCompact === handle
        );
      });

      if (matched) {
        seen.set(validId.toLowerCase(), validId);
      }
    }
    return Array.from(seen.values());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`ResolveMentionedUserIds failed: ${msg}`);
    return [];
  }
}

export interface NotifyModerationEscalationInput {
  flagId?: string | null;
  postId: string;
  forumId: string;
  forumName?: string | null;
  postTitle?: string | null;
  postBodyMarkdown?: string | null;
  reasonCategory: string;
  reasonDetails?: string | null;
  severity?: 'low' | 'medium' | 'high' | 'critical' | null;
  recommendedAction?: 'dismiss' | 'needs_review' | 'escalate' | 'recommend_redaction' | null;
  reporterName?: string | null;
  authorName?: string | null;
  openFlagCount?: number | null;
  escalated?: boolean;
  escalatedBy?: string | null;
  adminsOnly?: boolean;
  excludeUserId?: string | null;
  /** Optional explicit recipient override (defaults to active forum moderators). */
  moderatorUserIds?: ReadonlyArray<string>;
}

/**
 * Emits `Community: Moderation Escalation` notifications (`Priority: High`, `NeedsAction: true`,
 * `CardDriverClass: CommunityModerationCard`) to active forum moderators via `NotificationEngine`.
 * Withholds raw post excerpts when `reasonCategory === 'Needs Redaction'` or
 * `recommendedAction === 'recommend_redaction'` so leaked credentials/PII are never copied
 * into notification records or moderator emails.
 */
export async function NotifyModerationEscalation(
  input: NotifyModerationEscalationInput,
  contextUser: UserInfo,
): Promise<number> {
  const validPostId = validUuidOrNull(input.postId);
  const validForumId = validUuidOrNull(input.forumId);
  const validFlagId = validUuidOrNull(input.flagId);
  if (!validPostId || !validForumId) {
    return 0;
  }

  const moderatorIds =
    input.moderatorUserIds && input.moderatorUserIds.length > 0
      ? Array.from(input.moderatorUserIds)
      : await ResolveForumModeratorUserIds(validForumId, contextUser, {
          adminsOnly: input.adminsOnly,
          excludeUserId: input.excludeUserId,
        });

  if (moderatorIds.length === 0) {
    return 0;
  }

  const isRedactionSensitive =
    input.reasonCategory === 'Needs Redaction' ||
    input.recommendedAction === 'recommend_redaction';
  const postExcerpt = isRedactionSensitive
    ? REDACTION_EXCERPT_PLACEHOLDER
    : BuildModerationPostExcerpt(input.postBodyMarkdown, 220);

  const cardConfig: CommunityModerationCardConfig = {
    cardKind: 'community-moderation',
    flagId: validFlagId,
    postId: validPostId,
    forumId: validForumId,
    forumName: input.forumName ?? null,
    postTitle: input.postTitle ?? null,
    postExcerpt: postExcerpt || null,
    reasonCategory: input.reasonCategory,
    reasonDetails: isRedactionSensitive
      ? 'Flagged for potential sensitive content redaction. Review in Moderation Queue.'
      : input.reasonDetails ?? null,
    severity: input.severity ?? null,
    recommendedAction: input.recommendedAction ?? null,
    reporterName: input.reporterName ?? null,
    authorName: input.authorName ?? null,
    openFlagCount: input.openFlagCount ?? 1,
    status: 'Open',
    escalated: Boolean(input.escalated),
    escalatedBy: input.escalatedBy ?? null,
  };

  const resourceConfiguration: CommunityJsonObject = {
    cardKind: 'community-moderation',
    flagId: cardConfig.flagId ?? null,
    postId: cardConfig.postId ?? null,
    forumId: cardConfig.forumId ?? null,
    forumName: cardConfig.forumName ?? null,
    postTitle: cardConfig.postTitle ?? null,
    postExcerpt: cardConfig.postExcerpt ?? null,
    reasonCategory: cardConfig.reasonCategory ?? null,
    reasonDetails: cardConfig.reasonDetails ?? null,
    severity: cardConfig.severity ?? null,
    recommendedAction: cardConfig.recommendedAction ?? null,
    reporterName: cardConfig.reporterName ?? null,
    authorName: cardConfig.authorName ?? null,
    openFlagCount: cardConfig.openFlagCount ?? 1,
    status: 'Open',
    escalated: Boolean(cardConfig.escalated),
    escalatedBy: cardConfig.escalatedBy ?? null,
  };

  const resourceRecordId = validFlagId ?? validPostId;
  const resourceEntityName = validFlagId
    ? COMMUNITY_ENTITY_NAMES.ForumPostFlags
    : COMMUNITY_ENTITY_NAMES.ForumPosts;

  const titlePrefix = input.escalated ? 'Escalated Moderation Review' : 'Moderation Review Needed';
  const title = input.postTitle?.trim()
    ? `${titlePrefix}: ${input.postTitle.trim()}`
    : `${titlePrefix} (${input.reasonCategory})`;
  const message = isRedactionSensitive
    ? `A post in ${input.forumName ?? 'Community'} was flagged for ${input.reasonCategory}. Review in Moderation Queue.`
    : input.reasonDetails?.trim()
      ? `Flagged for ${input.reasonCategory}: ${input.reasonDetails.trim()}`
      : `A post in ${input.forumName ?? 'Community'} was flagged for ${input.reasonCategory}.`;

  let sentCount = 0;
  for (const moderatorUserId of moderatorIds) {
    const dedupScope = input.escalated
      ? `mod-esc:${resourceRecordId}:${moderatorUserId.toLowerCase()}`
      : `mod-flag:${resourceRecordId}:${moderatorUserId.toLowerCase()}`;
    if (!ClaimCommunityNotificationDispatchKey(dedupScope)) {
      continue;
    }

    const result = await SendCommunityNotification(
      {
        userId: moderatorUserId,
        typeNameOrId: COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation,
        title,
        message,
        resourceRecordId,
        resourceEntityName,
        sourceApplicationId: COMMUNITY_APPLICATION_ID,
        resourceConfiguration,
        priority: 'High',
        needsAction: true,
      },
      contextUser,
    );
    if (result?.success) {
      sentCount += 1;
    } else {
      ReleaseCommunityNotificationDispatchKey(dedupScope);
    }
  }

  return sentCount;
}

export interface NotifyPostReplyAndMentionsInput {
  postId: string;
  forumId: string;
  forumSpaceId?: string | null;
  forumName?: string | null;
  forumVisibilityBand?: string | null;
  forumInheritsSpaceMembers?: boolean | null;
  postVisibilityBand?: 'Shared' | 'Team' | null;
  rootPostId?: string | null;
  parentPostId?: string | null;
  authorUserId?: string | null;
  authorName?: string | null;
  title?: string | null;
  bodyMarkdown: string;
  isAnswer?: boolean;
}

export interface NotifyPostReplyAndMentionsResult {
  mentionSentCount: number;
  replySentCount: number;
}

/**
 * Emits `Community: Mention` (for `@mentioned` MJ users) and `Community: Post Reply & Answer`
 * (for parent/root post authors and active thread/forum followers), strictly enforcing:
 *   - Actor exclusion (zero self-notifications)
 *   - Reply vs. Mention deduplication (overlap receives `Community: Mention` only)
 *   - Space/Forum membership, `PrivateForum`, and `Team`-band (`CanSeeTeamBand`) authorization
 *     for every candidate recipient (failing closed if membership queries fail).
 */
export async function NotifyPostReplyAndMentions(
  input: NotifyPostReplyAndMentionsInput,
  contextUser: UserInfo,
): Promise<NotifyPostReplyAndMentionsResult> {
  const validPostId = validUuidOrNull(input.postId);
  const validForumId = validUuidOrNull(input.forumId);
  if (!validPostId || !validForumId) {
    return { mentionSentCount: 0, replySentCount: 0 };
  }

  const actorUserId = validUuidOrNull(input.authorUserId) ?? validUuidOrNull(contextUser.ID);
  const validRootPostId = validUuidOrNull(input.rootPostId);
  const validParentPostId = validUuidOrNull(input.parentPostId);
  const isReply = Boolean(validRootPostId || validParentPostId);

  const mentionHandles = ExtractCommunityMentions(input.bodyMarkdown);
  const mentionUserIdsRaw =
    mentionHandles.length > 0 ? await ResolveMentionedUserIds(mentionHandles, contextUser) : [];

  const replyCandidates: string[] = [];
  let threadTitle = input.title?.trim() || null;
  let forumSpaceId = validUuidOrNull(input.forumSpaceId);
  let forumName = input.forumName ?? null;
  let forumVisibilityBand = input.forumVisibilityBand ?? null;
  let forumInheritsSpaceMembers = input.forumInheritsSpaceMembers ?? null;
  let postVisibilityBand: 'Shared' | 'Team' = input.postVisibilityBand === 'Team' ? 'Team' : 'Shared';

  try {
    const rv = new RunView();
    const queries: RunViewParams[] = [];

    const forumIdx = !forumSpaceId || !forumName || !forumVisibilityBand || forumInheritsSpaceMembers === null ? queries.length : -1;
    if (forumIdx >= 0) {
      queries.push({
        EntityName: COMMUNITY_ENTITY_NAMES.Forums,
        ExtraFilter: `ID = '${EscapeSqlLiteral(validForumId)}'`,
        Fields: ['ID', 'SpaceID', 'Name', 'VisibilityBand', 'InheritsSpaceMembers'],
        ResultType: 'simple',
        MaxRows: 1,
      });
    }

    const postIdsToLoad = Array.from(
      new Set([validRootPostId, validParentPostId].filter((id): id is string => id !== null)),
    );
    const parentPostsIdx = postIdsToLoad.length > 0 ? queries.length : -1;
    if (parentPostsIdx >= 0) {
      const inList = postIdsToLoad.map((id) => `'${EscapeSqlLiteral(id)}'`).join(', ');
      queries.push({
        EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
        ExtraFilter: `ID IN (${inList})`,
        Fields: ['ID', 'ForumID', 'RootPostID', 'ParentPostID', 'AuthorUserID', 'Title', 'BodyMarkdown', 'VisibilityBand', 'Status'],
        ResultType: 'simple',
        MaxRows: 2,
      });
    }

    const subsIdx = isReply ? queries.length : -1;
    if (subsIdx >= 0) {
      const subClauses = [`ForumID = '${EscapeSqlLiteral(validForumId)}'`];
      if (validRootPostId) {
        subClauses.push(`RootPostID = '${EscapeSqlLiteral(validRootPostId)}'`);
      }
      queries.push({
        EntityName: COMMUNITY_ENTITY_NAMES.ForumSubscriptions,
        ExtraFilter: `(${subClauses.join(' OR ')})`,
        Fields: ['UserID', 'ForumID', 'RootPostID', 'DeliveryLevel'],
        ResultType: 'simple',
        MaxRows: 200,
      });
    }

    type ContextBatchRow = ForumVisibilityRow | PostLookupRow | SubscriptionLookupRow;
    const results = queries.length > 0 ? await rv.RunViews<ContextBatchRow>(queries, contextUser) : [];

    if (forumIdx >= 0) {
      const forumRes = results[forumIdx] as RunViewResult<ForumVisibilityRow> | undefined;
      if (!forumRes?.Success || !forumRes.Results?.[0]) {
        return { mentionSentCount: 0, replySentCount: 0 };
      }
      const forumRow = forumRes.Results[0];
      forumSpaceId = forumSpaceId ?? validUuidOrNull(forumRow.SpaceID);
      forumName = forumName ?? forumRow.Name;
      forumVisibilityBand = forumVisibilityBand ?? forumRow.VisibilityBand;
      forumInheritsSpaceMembers = forumInheritsSpaceMembers ?? Boolean(forumRow.InheritsSpaceMembers);
    }

    if (parentPostsIdx >= 0) {
      const postsRes = results[parentPostsIdx] as RunViewResult<PostLookupRow> | undefined;
      for (const row of postsRes?.Success && postsRes.Results ? postsRes.Results : []) {
        if (row.VisibilityBand === 'Team') {
          postVisibilityBand = 'Team';
        }
        if (row.AuthorUserID) {
          replyCandidates.push(row.AuthorUserID);
        }
        if (!threadTitle && row.Title?.trim()) {
          threadTitle = row.Title.trim();
        }
      }
    }

    const mutedSubscriberKeys = new Set<string>();
    if (subsIdx >= 0) {
      const subsRes = results[subsIdx] as RunViewResult<SubscriptionLookupRow> | undefined;
      const subRows = subsRes?.Success && subsRes.Results ? subsRes.Results : [];
      for (const sub of subRows) {
        if (sub.DeliveryLevel === 'Muted' && sub.UserID) {
          mutedSubscriberKeys.add(sub.UserID.trim().toLowerCase());
        }
      }
      for (const sub of subRows) {
        if (sub.DeliveryLevel === 'Every Post' && sub.UserID) {
          const key = sub.UserID.trim().toLowerCase();
          if (!mutedSubscriberKeys.has(key)) {
            replyCandidates.push(sub.UserID);
          }
        }
      }
    }

    // Collect all candidate recipient IDs (excluding actor) and check authoritative membership/band access in ONE batch!
    const prePartition = PartitionReplyAndMentionRecipients({
      replyRecipientIds: replyCandidates.filter(
        (id) => !mutedSubscriberKeys.has(id.trim().toLowerCase()),
      ),
      mentionRecipientIds: mentionUserIdsRaw,
      actorUserId,
    });

    const allCandidateIds = Array.from(
      new Set([...prePartition.mentionUserIds, ...prePartition.replyUserIds]),
    )
      .map((id) => validUuidOrNull(id))
      .filter((id): id is string => id !== null);

    if (allCandidateIds.length === 0) {
      return { mentionSentCount: 0, replySentCount: 0 };
    }

    const isPrivateForum = forumVisibilityBand === 'PrivateForum';
    const requiresTeamBand = postVisibilityBand === 'Team' || forumVisibilityBand === 'Team';
    const requiresExplicitForumMembership = isPrivateForum || forumInheritsSpaceMembers === false;

    const candidateInList = allCandidateIds.map((id) => `'${EscapeSqlLiteral(id)}'`).join(', ');
    const authQueries: RunViewParams[] = [
      {
        EntityName: COMMUNITY_ENTITY_NAMES.ForumMembers,
        ExtraFilter: `ForumID = '${EscapeSqlLiteral(validForumId)}' AND UserID IN (${candidateInList})`,
        Fields: ['UserID', 'ForumRoleTypeID', 'Status'],
        ResultType: 'simple',
        MaxRows: allCandidateIds.length + 10,
      },
    ];
    const spaceMemberIdx = forumSpaceId ? authQueries.length : -1;
    if (forumSpaceId) {
      authQueries.push({
        EntityName: COLLAB_SPACE_MEMBERS_ENTITY_NAME,
        ExtraFilter: `SpaceID = '${EscapeSqlLiteral(forumSpaceId)}' AND UserID IN (${candidateInList})`,
        Fields: ['UserID', 'SpaceRoleTypeID', 'Status'],
        ResultType: 'simple',
        MaxRows: allCandidateIds.length + 10,
      });
    }
    const spaceRolesIdx = requiresTeamBand ? authQueries.length : -1;
    if (requiresTeamBand) {
      authQueries.push({
        EntityName: COLLAB_SPACE_ROLES_ENTITY_NAME,
        ExtraFilter: 'IsActive = 1 AND CanSeeTeamBand = 1',
        Fields: ['ID', 'CanSeeTeamBand', 'IsActive'],
        ResultType: 'simple',
        MaxRows: 100,
      });
    }

    type AuthBatchRow = ForumMemberLookupRow | SpaceMemberLookupRow | SpaceRoleLookupRow;
    const authResults = await rv.RunViews<AuthBatchRow>(authQueries, contextUser);

    const forumMemRes = authResults[0] as RunViewResult<ForumMemberLookupRow> | undefined;
    if (!forumMemRes?.Success) {
      // Fail closed if ForumMembers cannot be verified.
      return { mentionSentCount: 0, replySentCount: 0 };
    }

    const blockedForumKeys = new Set<string>();
    const activeForumKeys = new Set<string>();
    for (const m of forumMemRes.Results ?? []) {
      const key = m.UserID.trim().toLowerCase();
      if (m.Status === 'Active') {
        activeForumKeys.add(key);
      } else {
        blockedForumKeys.add(key);
      }
    }

    const activeSpaceMemberRoleByKey = new Map<string, string>();
    let spaceAuthVerified = false;
    if (spaceMemberIdx >= 0) {
      const spaceMemRes = authResults[spaceMemberIdx] as RunViewResult<SpaceMemberLookupRow> | undefined;
      if (!spaceMemRes?.Success) {
        // Fail closed when Space membership check fails.
        return { mentionSentCount: 0, replySentCount: 0 };
      }
      spaceAuthVerified = true;
      for (const sm of spaceMemRes.Results ?? []) {
        if (sm.Status === 'Active') {
          activeSpaceMemberRoleByKey.set(sm.UserID.trim().toLowerCase(), sm.SpaceRoleTypeID.trim().toLowerCase());
        }
      }
    }

    const teamBandRoleKeys = new Set<string>();
    if (spaceRolesIdx >= 0) {
      const spaceRolesRes = authResults[spaceRolesIdx] as RunViewResult<SpaceRoleLookupRow> | undefined;
      if (!spaceRolesRes?.Success) {
        // Fail closed on Team-band role check failure.
        return { mentionSentCount: 0, replySentCount: 0 };
      }
      for (const sr of spaceRolesRes.Results ?? []) {
        if (sr.CanSeeTeamBand && sr.IsActive !== false) {
          teamBandRoleKeys.add(sr.ID.trim().toLowerCase());
        }
      }
    }

    const canUserReceive = (userId: string): boolean => {
      const key = userId.trim().toLowerCase();
      if (blockedForumKeys.has(key)) {
        return false;
      }
      if (requiresExplicitForumMembership && !activeForumKeys.has(key)) {
        return false;
      }
      if (requiresTeamBand) {
        const spaceRoleId = activeSpaceMemberRoleByKey.get(key);
        if (!spaceRoleId || !teamBandRoleKeys.has(spaceRoleId)) {
          return false;
        }
      } else if (spaceAuthVerified) {
        // Require either active Space membership or explicit active Forum membership.
        if (!activeSpaceMemberRoleByKey.has(key) && !activeForumKeys.has(key)) {
          return false;
        }
      }
      return true;
    };

    const mentionUserIds = prePartition.mentionUserIds.filter(canUserReceive);
    const replyUserIds = prePartition.replyUserIds.filter(canUserReceive);

    const excerpt = BuildModerationPostExcerpt(input.bodyMarkdown, 180);
    const actorLabel = input.authorName?.trim() || contextUser.Name?.trim() || 'A community member';
    const displayThread = threadTitle ?? forumName ?? 'a community discussion';
    const baseResourceConfig: CommunityJsonObject = {
      postId: validPostId,
      rootPostId: validRootPostId ?? validPostId,
      parentPostId: validParentPostId,
      forumId: validForumId,
      forumName: forumName ?? null,
      postTitle: threadTitle,
      postExcerpt: excerpt || null,
      actorUserId,
      actorName: actorLabel,
      isAnswer: Boolean(input.isAnswer),
    };

    let mentionSentCount = 0;
    for (const userId of mentionUserIds) {
      const dedupKey = `post-notify:${validPostId.toLowerCase()}:${userId.toLowerCase()}`;
      if (!ClaimCommunityNotificationDispatchKey(dedupKey)) {
        continue;
      }
      const res = await SendCommunityNotification(
        {
          userId,
          typeNameOrId: COMMUNITY_NOTIFICATION_TYPE_NAMES.Mention,
          title: `${actorLabel} mentioned you in ${displayThread}`,
          message: excerpt || `${actorLabel} mentioned you in a community post.`,
          resourceRecordId: validPostId,
          resourceEntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
          sourceApplicationId: COMMUNITY_APPLICATION_ID,
          resourceConfiguration: { ...baseResourceConfig, kind: 'mention' },
          priority: 'Normal',
          needsAction: true,
        },
        contextUser,
      );
      if (res?.success) {
        mentionSentCount += 1;
      } else {
        ReleaseCommunityNotificationDispatchKey(dedupKey);
      }
    }

    let replySentCount = 0;
    const replyVerb = input.isAnswer ? 'answered' : 'replied to';
    for (const userId of replyUserIds) {
      const dedupKey = `post-notify:${validPostId.toLowerCase()}:${userId.toLowerCase()}`;
      if (!ClaimCommunityNotificationDispatchKey(dedupKey)) {
        continue;
      }
      const res = await SendCommunityNotification(
        {
          userId,
          typeNameOrId: COMMUNITY_NOTIFICATION_TYPE_NAMES.PostReplyAndAnswer,
          title: `${actorLabel} ${replyVerb} ${displayThread}`,
          message: excerpt || `${actorLabel} posted a new ${input.isAnswer ? 'answer' : 'reply'}.`,
          resourceRecordId: validPostId,
          resourceEntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
          sourceApplicationId: COMMUNITY_APPLICATION_ID,
          resourceConfiguration: { ...baseResourceConfig, kind: input.isAnswer ? 'answer' : 'reply' },
          priority: 'Normal',
          needsAction: false,
        },
        contextUser,
      );
      if (res?.success) {
        replySentCount += 1;
      } else {
        ReleaseCommunityNotificationDispatchKey(dedupKey);
      }
    }

    return { mentionSentCount, replySentCount };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`NotifyPostReplyAndMentions failed for post ${validPostId}: ${msg}`);
    return { mentionSentCount: 0, replySentCount: 0 };
  }
}

/**
 * Emits `Community: Post Reply & Answer` to a question's author when a new `ForumAnswerPost`
 * is created (skipping self-answers and deduplicating against any notification already dispatched
 * during the parent `ForumPost` save).
 */
export async function NotifyForumAnswerCreated(
  params: {
    answerPostId: string;
    questionPostId: string;
  },
  contextUser: UserInfo,
): Promise<number> {
  const validAnswerId = validUuidOrNull(params.answerPostId);
  const validQuestionId = validUuidOrNull(params.questionPostId);
  if (!validAnswerId || !validQuestionId) {
    return 0;
  }

  try {
    const rv = new RunView();
    const res = await rv.RunViews<PostLookupRow>(
      [
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
          ExtraFilter: `ID = '${EscapeSqlLiteral(validQuestionId)}'`,
          Fields: ['ID', 'ForumID', 'RootPostID', 'ParentPostID', 'AuthorUserID', 'Title', 'BodyMarkdown', 'VisibilityBand', 'Status'],
          ResultType: 'simple',
          MaxRows: 1,
        },
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
          ExtraFilter: `ID = '${EscapeSqlLiteral(validAnswerId)}'`,
          Fields: ['ID', 'ForumID', 'RootPostID', 'ParentPostID', 'AuthorUserID', 'Title', 'BodyMarkdown', 'VisibilityBand', 'Status'],
          ResultType: 'simple',
          MaxRows: 1,
        },
      ],
      contextUser,
    );

    const question = res?.[0]?.Success ? res[0].Results?.[0] : null;
    const answer = res?.[1]?.Success ? res[1].Results?.[0] : null;
    if (!question || !answer) {
      return 0;
    }

    if (
      answer.Status === 'Draft' ||
      answer.Status === 'PendingModeration' ||
      answer.Status === 'Archived' ||
      answer.Status === 'Redacted'
    ) {
      return 0;
    }

    const questionAuthorId = validUuidOrNull(question.AuthorUserID);
    const answerAuthorId = validUuidOrNull(answer.AuthorUserID) ?? validUuidOrNull(contextUser.ID);
    if (!questionAuthorId || (answerAuthorId && UUIDsEqual(questionAuthorId, answerAuthorId))) {
      return 0;
    }

    const effectiveBand: 'Shared' | 'Team' =
      question.VisibilityBand === 'Team' || answer.VisibilityBand === 'Team' ? 'Team' : 'Shared';

    const result = await NotifyPostReplyAndMentions(
      {
        postId: validAnswerId,
        forumId: question.ForumID,
        postVisibilityBand: effectiveBand,
        rootPostId: validQuestionId,
        parentPostId: validQuestionId,
        authorUserId: answerAuthorId,
        authorName: contextUser.Name,
        title: question.Title,
        bodyMarkdown: answer.BodyMarkdown ?? '',
        isAnswer: true,
      },
      contextUser,
    );
    return result.mentionSentCount + result.replySentCount;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`NotifyForumAnswerCreated failed for answer ${validAnswerId}: ${msg}`);
    return 0;
  }
}
