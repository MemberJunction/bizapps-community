import {
  BaseEntity,
  LogError,
  RunView,
  type EntityField,
  type UserInfo,
} from '@memberjunction/core';
import {
  NotificationEngine,
  type DeliveryChannels,
  type NotificationResult,
  type SendNotificationParams,
} from '@memberjunction/notifications';
import {
  AssertValidUUID,
  COMMUNITY_APPLICATION_ID,
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  EscapeSqlLiteral,
  type CommunityJsonObject,
  type CommunityNotificationPriority,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import { CommunityEngineBase } from '@mj-biz-apps/community-engine-base';
import { IsValidUUID } from '@memberjunction/global';

const USER_NOTIFICATIONS_ENTITY_NAME = 'MJ: User Notifications';
const USER_NOTIFICATION_PREFERENCES_ENTITY_NAME = 'MJ: User Notification Preferences';

export interface ExtendedActionNotificationParams {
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

interface StampableNotificationEntity extends BaseEntity {
  ActionCompletedAt?: Date | null;
}

interface PreferenceRow {
  ID?: string;
  Enabled?: boolean;
  InAppEnabled?: boolean | null;
  EmailEnabled?: boolean | null;
}

interface ForumMemberRow {
  UserID: string;
  ForumRoleTypeID: string;
  Status: string;
}

interface ForumRoleRow {
  ID: string;
  CanConfigureForum: boolean;
  CanModerateQueue: boolean;
  IsActive?: boolean;
}

function validUuidOrNull(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return IsValidUUID(trimmed) ? trimmed : null;
}

/**
 * Dispatches a notification through `NotificationEngine.Instance.SendNotification`
 * (never writing directly to `MJ: User Notifications`). Fails gracefully so notification
 * delivery issues never break primary action execution.
 */
export async function SendActionNotification(
  params: ExtendedActionNotificationParams,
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
    const payload: ExtendedActionNotificationParams = {
      ...params,
      userId: validUserId,
      sourceApplicationId: params.sourceApplicationId ?? COMMUNITY_APPLICATION_ID,
    };
    return await engine.SendNotification(payload as SendNotificationParams, contextUser);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`SendActionNotification failed (${params.typeNameOrId} -> ${validUserId}): ${msg}`);
    return null;
  }
}

export interface DigestPreferenceDecision {
  emailEnabled: boolean;
  inAppEnabled: boolean;
}

/**
 * Evaluates a user's `MJ: User Notification Preferences` for `Community: Personalized Digest`
 * (`DefaultInApp: true`, `DefaultEmail: true`). Defaults to both enabled when no explicit
 * user override row exists or when the preference table cannot be queried.
 */
export async function ResolvePersonalizedDigestPreferences(
  recipientUserId: string,
  contextUser: UserInfo,
): Promise<DigestPreferenceDecision> {
  const validUserId = validUuidOrNull(recipientUserId);
  if (!validUserId) {
    return { emailEnabled: true, inAppEnabled: true };
  }

  try {
    const res = await new RunView().RunView<PreferenceRow>(
      {
        EntityName: USER_NOTIFICATION_PREFERENCES_ENTITY_NAME,
        ExtraFilter: `UserID = '${EscapeSqlLiteral(validUserId)}' AND NotificationTypeID = '${COMMUNITY_NOTIFICATION_TYPE_IDS.PersonalizedDigest}'`,
        Fields: ['ID', 'Enabled', 'InAppEnabled', 'EmailEnabled'],
        ResultType: 'simple',
        MaxRows: 1,
      },
      contextUser,
    );

    const pref = res?.Success ? res.Results?.[0] ?? null : null;
    if (!pref) {
      return { emailEnabled: true, inAppEnabled: true };
    }
    if (pref.Enabled === false) {
      return { emailEnabled: false, inAppEnabled: false };
    }
    return {
      emailEnabled: pref.EmailEnabled ?? true,
      inAppEnabled: pref.InAppEnabled ?? true,
    };
  } catch {
    return { emailEnabled: true, inAppEnabled: true };
  }
}

/**
 * Stamps `ActionCompletedAt` on open `MJ: User Notifications` rows matching any of the
 * provided `resourceRecordIds`. Uses `RunView({ ResultType: 'entity_object' })` and never
 * creates notification entities directly.
 */
export async function StampActionCompletedOnNotifications(params: {
  resourceRecordIds: ReadonlyArray<string>;
  contextUser: UserInfo;
  notificationTypeId?: string | null;
  userId?: string | null;
  completedAt?: Date;
}): Promise<number> {
  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of params.resourceRecordIds) {
    const valid = validUuidOrNull(raw);
    if (!valid) continue;
    const key = valid.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueIds.push(valid);
    }
  }
  if (uniqueIds.length === 0) {
    return 0;
  }

  const clauses: string[] = [];
  if (uniqueIds.length === 1) {
    clauses.push(`ResourceRecordID = '${EscapeSqlLiteral(AssertValidUUID(uniqueIds[0], 'resourceRecordId'))}'`);
  } else {
    const inList = uniqueIds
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
  let stamped = 0;

  try {
    const res = await new RunView().RunView<StampableNotificationEntity>(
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
      const fields: ReadonlyArray<EntityField> | undefined = Array.isArray(row.Fields) ? row.Fields : undefined;
      const field = fields?.find((f) => f.Name === 'ActionCompletedAt');
      if (field) {
        field.Value = now;
      } else if ('ActionCompletedAt' in row) {
        row.ActionCompletedAt = now;
      } else {
        continue;
      }
      try {
        if (await row.Save()) {
          stamped += 1;
        }
      } catch (saveErr) {
        const msg = saveErr instanceof Error ? saveErr.message : String(saveErr);
        LogError(`Failed to save ActionCompletedAt stamp from action: ${msg}`);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    LogError(`StampActionCompletedOnNotifications skipped: ${msg}`);
  }

  return stamped;
}

/**
 * Resolves active forum moderators (or forum admins when `adminsOnly: true`) for `forumId`.
 */
export async function ResolveForumModeratorsForAction(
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
    const memberRes = await rv.RunView<ForumMemberRow>(
      {
        EntityName: COMMUNITY_ENTITY_NAMES.ForumMembers,
        ExtraFilter: `ForumID = '${EscapeSqlLiteral(validForumId)}' AND Status = 'Active'`,
        Fields: ['UserID', 'ForumRoleTypeID', 'Status'],
        ResultType: 'simple',
        MaxRows: 200,
      },
      contextUser,
    );
    if (!memberRes?.Success || !memberRes.Results || memberRes.Results.length === 0) {
      return [];
    }

    const roleMap = new Map<string, ForumRoleRow>();
    for (const cached of CommunityEngineBase.Instance.ForumRoleTypes) {
      roleMap.set(cached.ID.toLowerCase(), {
        ID: cached.ID,
        CanConfigureForum: Boolean(cached.CanConfigureForum),
        CanModerateQueue: Boolean(cached.CanModerateQueue),
        IsActive: cached.IsActive,
      });
    }

    const missingRoleIds = Array.from(
      new Set(
        memberRes.Results.map((m) => validUuidOrNull(m.ForumRoleTypeID)).filter(
          (id): id is string => id !== null && !roleMap.has(id.toLowerCase()),
        ),
      ),
    );
    if (missingRoleIds.length > 0) {
      const roleRes = await rv.RunView<ForumRoleRow>(
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumRoleTypes,
          ExtraFilter: `ID IN (${missingRoleIds.map((id) => `'${EscapeSqlLiteral(id)}'`).join(', ')})`,
          Fields: ['ID', 'CanConfigureForum', 'CanModerateQueue', 'IsActive'],
          ResultType: 'simple',
          MaxRows: 100,
        },
        contextUser,
      );
      if (roleRes?.Success && roleRes.Results) {
        for (const role of roleRes.Results) {
          roleMap.set(role.ID.toLowerCase(), role);
        }
      }
    }

    const excludeKey = options?.excludeUserId?.trim().toLowerCase() ?? null;
    const admins = new Map<string, string>();
    const moderators = new Map<string, string>();

    for (const member of memberRes.Results) {
      const validUserId = validUuidOrNull(member.UserID);
      if (!validUserId) continue;
      const key = validUserId.toLowerCase();
      if (excludeKey && key === excludeKey) continue;
      const role = roleMap.get(member.ForumRoleTypeID.trim().toLowerCase());
      if (!role || role.IsActive === false) continue;

      if (role.CanConfigureForum) {
        admins.set(key, validUserId);
      }
      if (role.CanModerateQueue || role.CanConfigureForum) {
        moderators.set(key, validUserId);
      }
    }

    if (options?.adminsOnly && admins.size > 0) {
      return Array.from(admins.values());
    }
    return Array.from(moderators.values());
  } catch {
    return [];
  }
}

/**
 * Verifies authoritatively whether `userId` holds an active forum moderator or forum admin seat
 * (`CanModerateQueue || CanConfigureForum`) in `forumId`. Fails closed on any lookup error.
 */
export async function CheckUserIsForumModeratorForAction(
  forumId: string,
  userId: string,
  contextUser: UserInfo,
): Promise<boolean> {
  const validForumId = validUuidOrNull(forumId);
  const validUserId = validUuidOrNull(userId);
  if (!validForumId || !validUserId) {
    return false;
  }

  try {
    const rv = new RunView();
    const memberRes = await rv.RunView<ForumMemberRow>(
      {
        EntityName: COMMUNITY_ENTITY_NAMES.ForumMembers,
        ExtraFilter: `ForumID = '${EscapeSqlLiteral(validForumId)}' AND UserID = '${EscapeSqlLiteral(validUserId)}' AND Status = 'Active'`,
        Fields: ['UserID', 'ForumRoleTypeID', 'Status'],
        ResultType: 'simple',
        MaxRows: 1,
      },
      contextUser,
    );
    const member = memberRes?.Success ? memberRes.Results?.[0] ?? null : null;
    if (!member) {
      return false;
    }

    const cachedRole = CommunityEngineBase.Instance.GetForumRoleTypeById(member.ForumRoleTypeID);
    if (cachedRole) {
      return cachedRole.IsActive !== false && (cachedRole.CanModerateQueue || cachedRole.CanConfigureForum);
    }

    const validRoleId = validUuidOrNull(member.ForumRoleTypeID);
    if (!validRoleId) return false;

    const roleRes = await rv.RunView<ForumRoleRow>(
      {
        EntityName: COMMUNITY_ENTITY_NAMES.ForumRoleTypes,
        ExtraFilter: `ID = '${EscapeSqlLiteral(validRoleId)}'`,
        Fields: ['ID', 'CanConfigureForum', 'CanModerateQueue', 'IsActive'],
        ResultType: 'simple',
        MaxRows: 1,
      },
      contextUser,
    );
    const role = roleRes?.Success ? roleRes.Results?.[0] ?? null : null;
    return Boolean(role && role.IsActive !== false && (role.CanModerateQueue || role.CanConfigureForum));
  } catch {
    return false;
  }
}
