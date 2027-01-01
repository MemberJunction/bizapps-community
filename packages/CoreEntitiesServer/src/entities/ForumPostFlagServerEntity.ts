import { BaseEntity, type EntitySaveOptions, type ValidationResult } from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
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
 * Security & correctness invariants:
 *   - On create, binds `ReportedByUserID` to the authenticated caller unless an agent or moderator
 *     is filing the flag, preventing reporter spoofing.
 *   - On any update to an existing flag or any resolution status (`Dismissed` / `ActionTaken`),
 *     enforces active moderator authorization (`CanModerateQueue` or `CanConfigureForum`).
 *   - Rejects re-resolving or overwriting an already-resolved (`Dismissed` / `ActionTaken`) flag
 *     so concurrent moderators cannot clobber each other's decision.
 *   - Always binds `ResolvedByUserID` and `ResolvedAt` server-side from `ContextCurrentUser`.
 *   - Emits `Community: Moderation Escalation` notifications on new `Open` flags and stamps
 *     `ActionCompletedAt` on open moderation notifications upon resolution.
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

    const callerUserId = validUuidOrNull(this.ContextCurrentUser?.ID);
    const isOwnerContext = this.ContextCurrentUser?.Type === 'Owner';
    const isResolvingStatus = this.Status === 'Dismissed' || this.Status === 'ActionTaken';
    const previousStatus = this.IsSaved ? getStringOldValue(this, 'Status') : null;
    const touchedResolutionFields =
      isFieldDirty(this, 'ResolutionOutcome') ||
      isFieldDirty(this, 'ResolvedByUserID') ||
      isFieldDirty(this, 'ResolvedAt') ||
      (this.IsSaved && isFieldDirty(this, 'Status'));
    const touchedCoreFields =
      this.IsSaved &&
      (isFieldDirty(this, 'PostID') ||
        isFieldDirty(this, 'ReasonCategory') ||
        isFieldDirty(this, 'ReasonDetails') ||
        isFieldDirty(this, 'ReportedByUserID'));

    // Enforce moderator authorization for ANY update to an existing flag or ANY resolution write
    // (MJ platform Owner/System contexts used by seeders/migrations are permitted to administer flags).
    if (isResolvingStatus || touchedResolutionFields || touchedCoreFields) {
      if (!callerUserId) {
        return failValidation(
          result,
          'Status',
          'An authenticated moderator context is required to update or resolve a moderation flag.',
        );
      }

      const { lookupFailed, member, roleType } = await resolveForumMemberAndRole(
        this,
        postRes.row.ForumID,
        callerUserId,
      );
      const isModerator =
        isOwnerContext ||
        (!lookupFailed &&
          member?.Status === 'Active' &&
          (isModeratorRole(roleType) || roleType?.CanConfigureForum === true));

      if (!isModerator) {
        return failValidation(
          result,
          'Status',
          'Only active forum moderators or forum admins may update or resolve moderation flags.',
        );
      }

      // Guard against concurrent/stale overwrites of already-resolved flags.
      if (
        this.IsSaved &&
        (previousStatus === 'Dismissed' || previousStatus === 'ActionTaken') &&
        (isFieldDirty(this, 'Status') || isFieldDirty(this, 'ResolutionOutcome'))
      ) {
        return failValidation(
          result,
          'Status',
          `This moderation flag has already been resolved (${previousStatus}) and cannot be overwritten.`,
        );
      }

      if (isResolvingStatus && (!this.IsSaved || previousStatus === 'Open')) {
        // Bind ResolvedByUserID and ResolvedAt authoritatively only on initial resolution
        // (preserving original resolver attribution on subsequent moderator note edits).
        this.ResolvedByUserID = callerUserId;
        this.ResolvedAt = new Date();
        if (this.Status === 'Dismissed' && !this.ResolutionOutcome) {
          this.ResolutionOutcome = 'Dismissed';
        }
      }
    } else if (!this.IsSaved && callerUserId && !isOwnerContext) {
      if (this.ReportedByAgentID) {
        // Prevent non-moderator regular users from spoofing agent attribution or combining a fake
        // ReportedByAgentID with a spoofed ReportedByUserID.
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
            'ReportedByAgentID',
            'Only forum moderators or system contexts may attribute a moderation flag to an AI agent.',
          );
        }
        this.ReportedByUserID = null;
      } else if (!this.ReportedByUserID || !UUIDsEqual(this.ReportedByUserID, callerUserId)) {
        // Prevent spoofing ReportedByUserID when a regular user creates a flag.
        this.ReportedByUserID = callerUserId;
      }
    }

    return result;
  }

  public override async Save(options?: EntitySaveOptions): Promise<boolean> {
    const wasNew = !this.IsSaved;
    const previousStatus = this.IsSaved ? getStringOldValue(this, 'Status') : null;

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
      (wasNew || previousStatus === 'Open');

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
