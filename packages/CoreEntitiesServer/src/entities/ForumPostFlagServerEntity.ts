import { BaseEntity, type EntitySaveOptions, type ValidationResult } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  EscapeSqlLiteral,
  IsFlagNotificationSuppressed,
} from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  mjBizAppsCommunityForumPostFlagEntity,
} from '@mj-biz-apps/community-entities';
import {
  NotifyModerationEscalation,
  StampCommunityNotificationsActionCompleted,
} from '../notifications/community-notification-service.ts';
import {
  failValidation,
  getStringOldValue,
  isFieldDirty,
  isModeratorRole,
  loadRows,
  loadSingleRow,
  resolveForumMemberAndRole,
  resolveForumRow,
  validUuidOrNull,
} from './server-entity-helpers.ts';

interface FlaggedPostRow {
  ID: string;
  ForumID: string;
  Title: string | null;
  BodyMarkdown: string;
  AuthorUserID: string | null;
  Status: string;
}

interface FlagIdRow {
  ID: string;
}

/**
 * Authoritative server BaseEntity subclass for `MJ_BizApps_Community: Forum Post Flags`.
 *
 * Enforces moderator authorization (`CanModerateQueue` or `CanConfigureForum`) whenever a flag
 * is resolved/dismissed, emits `Community: Moderation Escalation` notifications to forum
 * moderators when a new `Open` flag is filed, and stamps `ActionCompletedAt` on all open
 * moderation notifications referencing the flag (and post when no other open flags remain)
 * upon resolution.
 */
@RegisterClass(BaseEntity, COMMUNITY_ENTITY_NAMES.ForumPostFlags)
export class ForumPostFlagServerEntity extends mjBizAppsCommunityForumPostFlagEntity {
  public override get DefaultSkipAsyncValidation(): boolean {
    return false;
  }

  public override async ValidateAsync(): Promise<ValidationResult> {
    const result = await super.ValidateAsync();

    const validPostId = validUuidOrNull(this.PostID);
    if (!validPostId) {
      return failValidation(result, 'PostID', 'PostID must be a valid UUID.');
    }

    const postRes = await loadSingleRow<FlaggedPostRow>(
      this,
      COMMUNITY_ENTITY_NAMES.ForumPosts,
      `ID = '${EscapeSqlLiteral(validPostId)}'`,
      ['ID', 'ForumID', 'Title', 'BodyMarkdown', 'AuthorUserID', 'Status'],
    );
    if (!postRes.success || !postRes.row) {
      return failValidation(result, 'PostID', `Forum Post ${validPostId} was not found.`);
    }

    const isResolvingStatus = this.Status === 'Dismissed' || this.Status === 'ActionTaken';
    const touchedResolutionFields =
      isFieldDirty(this, 'ResolutionOutcome') ||
      isFieldDirty(this, 'ResolvedByUserID') ||
      isFieldDirty(this, 'ResolvedAt') ||
      (this.IsSaved && isFieldDirty(this, 'Status'));

    if (isResolvingStatus || touchedResolutionFields) {
      const callerUserId = validUuidOrNull(this.ContextCurrentUser?.ID);
      if (!callerUserId) {
        return failValidation(
          result,
          'Status',
          'An authenticated moderator context is required to resolve or update a moderation flag.',
        );
      }

      const { lookupFailed, member, roleType } = await resolveForumMemberAndRole(
        this,
        postRes.row.ForumID,
        callerUserId,
      );
      const isModerator =
        !lookupFailed &&
        member?.Status === 'Active' &&
        (isModeratorRole(roleType) || roleType?.CanConfigureForum === true);

      if (!isModerator) {
        return failValidation(
          result,
          'Status',
          'Only active forum moderators or forum admins may resolve or dismiss moderation flags.',
        );
      }

      if (isResolvingStatus) {
        if (!this.ResolvedByUserID) {
          this.ResolvedByUserID = callerUserId;
        }
        if (!this.ResolvedAt) {
          this.ResolvedAt = new Date();
        }
        if (this.Status === 'Dismissed' && !this.ResolutionOutcome) {
          this.ResolutionOutcome = 'Dismissed';
        }
      }
    }

    return result;
  }

  public override async Save(options?: EntitySaveOptions): Promise<boolean> {
    const wasNew = !this.IsSaved;
    const previousStatus = getStringOldValue(this, 'Status');

    const saved = await super.Save(options);
    if (!saved) return false;

    const contextUser = this.ContextCurrentUser;
    if (!contextUser) return true;

    const validPostId = validUuidOrNull(this.PostID);
    const validFlagId = validUuidOrNull(this.ID);

    if (wasNew && this.Status === 'Open' && validPostId && !IsFlagNotificationSuppressed(validPostId)) {
      const postRes = await loadSingleRow<FlaggedPostRow>(
        this,
        COMMUNITY_ENTITY_NAMES.ForumPosts,
        `ID = '${EscapeSqlLiteral(validPostId)}'`,
        ['ID', 'ForumID', 'Title', 'BodyMarkdown', 'AuthorUserID', 'Status'],
      );
      if (postRes.success && postRes.row) {
        const forum = await resolveForumRow(this, postRes.row.ForumID);
        const openFlagsRes = await loadRows<FlagIdRow>(
          this,
          COMMUNITY_ENTITY_NAMES.ForumPostFlags,
          `PostID = '${EscapeSqlLiteral(validPostId)}' AND Status = 'Open'`,
          ['ID'],
          50,
        );
        const openFlagCount = openFlagsRes.success ? Math.max(1, openFlagsRes.rows.length) : 1;

        await NotifyModerationEscalation(
          {
            flagId: validFlagId,
            postId: validPostId,
            forumId: postRes.row.ForumID,
            forumName: forum?.Name ?? null,
            postTitle: postRes.row.Title,
            postBodyMarkdown: postRes.row.BodyMarkdown,
            reasonCategory: this.ReasonCategory,
            reasonDetails: this.ReasonDetails,
            reporterName: this.ReportedByUser ?? this.ReportedByAgent ?? contextUser.Name ?? null,
            openFlagCount,
          },
          contextUser,
        );
      }
    }

    const transitionedToResolved =
      (this.Status === 'Dismissed' || this.Status === 'ActionTaken') &&
      (wasNew || previousStatus === 'Open' || previousStatus === null);

    if (transitionedToResolved && (validFlagId || validPostId)) {
      const recordIdsToStamp: string[] = [];
      if (validFlagId) {
        recordIdsToStamp.push(validFlagId);
      }
      if (validPostId) {
        const remainingOpenRes = await loadRows<FlagIdRow>(
          this,
          COMMUNITY_ENTITY_NAMES.ForumPostFlags,
          `PostID = '${EscapeSqlLiteral(validPostId)}' AND Status = 'Open'`,
          ['ID'],
          10,
        );
        const remainingOpen = remainingOpenRes.success
          ? remainingOpenRes.rows.filter((r) => !validFlagId || r.ID.toLowerCase() !== validFlagId.toLowerCase())
          : [];
        if (remainingOpen.length === 0) {
          recordIdsToStamp.push(validPostId);
        }
      }

      await StampCommunityNotificationsActionCompleted({
        resourceRecordIds: recordIdsToStamp,
        notificationTypeId: COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation,
        contextUser,
      });
    }

    return true;
  }
}

export function LoadForumPostFlagServerEntity(): void {
  void ForumPostFlagServerEntity;
}
