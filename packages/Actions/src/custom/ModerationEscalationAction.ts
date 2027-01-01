import { CompositeKey, Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { ActionParam, ActionResultSimple, RunActionParams } from '@memberjunction/actions-base';
import { BaseAction } from '@memberjunction/actions';
import { RegisterClass } from '@memberjunction/global';
import {
  BuildModerationPostExcerpt,
  COMMUNITY_APPLICATION_ID,
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  COMMUNITY_NOTIFICATION_TYPE_NAMES,
  ClaimCommunityNotificationDispatchKey,
  ReleaseCommunityNotificationDispatchKey,
  RunWithFlagNotificationSuppressed,
  type CommunityJsonObject,
} from '@mj-biz-apps/community-core';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumPostFlagEntity,
} from '@mj-biz-apps/community-entities';
import { ParseOptionalUUIDParam, ParseRequiredUUIDParam } from './action-id-params.ts';
import {
  CheckUserIsForumModeratorForAction,
  ResolveForumModeratorsForAction,
  SendActionNotification,
  StampActionCompletedOnNotifications,
} from './community-notification-bridge.ts';
import { SaveOrFail } from './save-or-fail.ts';
import {
  EvaluateModerationEscalation,
  NormalizeModerationReasonCategory,
  type ModerationReasonCategory,
} from './moderation-escalation.ts';

interface VisiblePostRow {
  ID: string;
  ForumID?: string | null;
  AuthorUserID?: string | null;
  Title: string | null;
  BodyMarkdown: string;
  Status: string | null;
}

interface ExistingFlagRow {
  ID: string;
  PostID: string;
  ReasonCategory: ModerationReasonCategory;
  ReasonDetails: string | null;
  Status: mjBizAppsCommunityForumPostFlagEntity['Status'];
}

type LoadPostAndFlagsResult =
  | { ok: true; post: VisiblePostRow | null; openFlags: ExistingFlagRow[] }
  | { ok: false; errorMessage: string };

function paramValue(params: RunActionParams, name: string): string | null {
  const value = params.Params.find((p) => p.Name.toLowerCase() === name.toLowerCase())?.Value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return typeof value === 'string' && value.trim() ? value : null;
}

function parseBooleanParam(raw: string | null, defaultValue: boolean): boolean {
  if (!raw) return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return defaultValue;
}

/**
 * Action: Community.ModerationEscalation
 *
 * Least-privilege moderation escalation action for the Community Moderator & Digest Agent.
 * Reads the target `Forum Post` and any open `Forum Post Flags` under the caller's `ContextUser`
 * (relying on native RLS — never bypassing permissions). Produces a structured escalation verdict
 * and optionally files a new `Open` `Forum Post Flag` for human moderator review. Never deletes
 * or silently redacts community content.
 */
@RegisterClass(BaseAction, 'Community.ModerationEscalation')
export class ModerationEscalationAction extends BaseAction {
  protected async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
    const user = params.ContextUser;
    if (!user) {
      return fail('ERROR', 'ContextUser is required');
    }

    const rawPostId = paramValue(params, 'PostID');
    if (!rawPostId) {
      return fail('MISSING_POST', 'PostID is required');
    }

    let postId: string;
    let flagId: string | null;
    let reportedByAgentId: string | null;
    try {
      postId = ParseRequiredUUIDParam(rawPostId, 'PostID');
      flagId = ParseOptionalUUIDParam(paramValue(params, 'FlagID'), 'FlagID');
      reportedByAgentId = ParseOptionalUUIDParam(
        paramValue(params, 'ReportedByAgentID'),
        'ReportedByAgentID',
      );
    } catch (err) {
      return fail('INVALID_PARAM', err instanceof Error ? err.message : 'Invalid UUID parameter');
    }

    const rawReasonCategory = paramValue(params, 'ReasonCategory');
    const normalizedCategory = rawReasonCategory
      ? NormalizeModerationReasonCategory(rawReasonCategory)
      : null;
    if (rawReasonCategory && !normalizedCategory) {
      return fail(
        'INVALID_PARAM',
        `Unsupported ReasonCategory "${rawReasonCategory}". Valid values: Spam, Harassment, Off Topic, Outdated Advice, Needs Redaction, Other.`,
      );
    }

    const reasonDetails = paramValue(params, 'ReasonDetails');
    const rawModeratorNote = paramValue(params, 'ModeratorNote');
    const moderatorNote = rawModeratorNote ? rawModeratorNote.slice(0, 500) : null;
    const escalationSource = paramValue(params, 'EscalationSource')?.trim().toLowerCase() ?? null;
    const isModeratorCardEscalation = escalationSource === 'moderator_card';
    const createFlag = parseBooleanParam(paramValue(params, 'CreateFlag'), false);

    const loadResult = await this.loadPostAndFlags(postId, user);
    if (!loadResult.ok) {
      return fail('ERROR', loadResult.errorMessage);
    }

    const { post, openFlags } = loadResult;
    if (!post) {
      return fail('POST_NOT_FOUND', `Forum Post ${postId} was not found or is not visible to the caller.`);
    }

    if (isModeratorCardEscalation) {
      if (!post.ForumID) {
        return fail('FORBIDDEN', 'Forum context is required to escalate from a moderation card.');
      }
      const isMod = await CheckUserIsForumModeratorForAction(post.ForumID, user.ID, user);
      if (!isMod) {
        return fail(
          'FORBIDDEN',
          'Only active forum moderators or forum admins may escalate a moderation card.',
        );
      }
    }

    const matchedFlag = flagId
      ? openFlags.find((f) => f.ID.toLowerCase() === flagId.toLowerCase()) ?? null
      : null;

    // Prevent stale moderator cards from silently re-opening an already-resolved flag.
    if (isModeratorCardEscalation && flagId && !matchedFlag) {
      return fail(
        'FLAG_ALREADY_RESOLVED',
        `Moderation flag ${flagId} is no longer open and cannot be escalated.`,
      );
    }

    const effectiveCategory: ModerationReasonCategory =
      normalizedCategory ?? matchedFlag?.ReasonCategory ?? openFlags[0]?.ReasonCategory ?? 'Other';
    const baseDetails = reasonDetails ?? matchedFlag?.ReasonDetails ?? openFlags[0]?.ReasonDetails ?? null;
    const mergedDetails = moderatorNote
      ? baseDetails
        ? `${baseDetails}\n[Moderator escalation note]: ${moderatorNote}`
        : `[Moderator escalation note]: ${moderatorNote}`
      : baseDetails;
    const effectiveDetails = mergedDetails ? mergedDetails.slice(0, 1000) : null;

    // For moderator-card escalation, verify recipients BEFORE mutating or stamping anything so a flag can never vanish.
    let preResolvedEscalationTargets: string[] | null = null;
    if (isModeratorCardEscalation && post.ForumID) {
      preResolvedEscalationTargets = await ResolveForumModeratorsForAction(post.ForumID, user, {
        adminsOnly: true,
        excludeUserId: user.ID,
      });
      if (preResolvedEscalationTargets.length === 0) {
        return fail(
          'NO_ESCALATION_TARGETS',
          'No other forum administrators or moderators are available to receive this escalation.',
        );
      }
    }

    let escalatedFlagId: string | null = matchedFlag?.ID ?? openFlags[0]?.ID ?? null;
    let flagCreated = false;
    let effectiveOpenFlagCount = openFlags.length;

    if (createFlag && !matchedFlag) {
      const existingSameCategory = openFlags.find(
        (f) => f.ReasonCategory === effectiveCategory && f.Status === 'Open',
      );
      if (existingSameCategory) {
        escalatedFlagId = existingSameCategory.ID;
      } else {
        const md = new Metadata();
        const flagEntity = await md.GetEntityObject<mjBizAppsCommunityForumPostFlagEntity>(
          COMMUNITY_ENTITY_NAMES.ForumPostFlags,
          user,
        );
        flagEntity.PostID = postId;
        flagEntity.ReportedByUserID = reportedByAgentId ? null : user.ID;
        flagEntity.ReportedByAgentID = reportedByAgentId;
        flagEntity.ReasonCategory = effectiveCategory;
        flagEntity.ReasonDetails = effectiveDetails;
        flagEntity.Status = 'Open';
        const saveFailure = await RunWithFlagNotificationSuppressed(postId, () =>
          SaveOrFail(
            flagEntity,
            'SAVE_FAILED',
            'Failed to persist moderation escalation flag.',
          ),
        );
        if (saveFailure) {
          return saveFailure;
        }
        escalatedFlagId = flagEntity.ID;
        flagCreated = true;
        effectiveOpenFlagCount += 1;
      }
    } else if (isModeratorCardEscalation && moderatorNote && escalatedFlagId) {
      // Persist the moderator's escalation note onto the existing flag record (bounded to 1000 chars).
      const md = new Metadata();
      const existingFlagEntity = await md.GetEntityObject<mjBizAppsCommunityForumPostFlagEntity>(
        COMMUNITY_ENTITY_NAMES.ForumPostFlags,
        CompositeKey.FromID(escalatedFlagId),
        user,
      );
      if (existingFlagEntity) {
        existingFlagEntity.ReasonDetails = effectiveDetails;
        const noteSaveFailure = await SaveOrFail(
          existingFlagEntity,
          'SAVE_FAILED',
          'Failed to append moderator escalation note.',
        );
        if (noteSaveFailure) {
          return noteSaveFailure;
        }
      }
    }

    const decision = EvaluateModerationEscalation({
      reasonCategory: effectiveCategory,
      reasonDetails: effectiveDetails,
      postTitle: post.Title,
      postBodyMarkdown: post.BodyMarkdown,
      openFlagCount: effectiveOpenFlagCount,
      postStatus: post.Status,
    });

    const isEscalated = escalatedFlagId !== null;
    let notifiedModeratorCount = 0;
    let stampedNotificationCount = 0;

    // Emit moderator notifications on moderator-card escalation OR when a brand-new Open flag is filed
    // (avoiding repeated spam when non-card callers re-evaluate an already-open flag).
    const shouldNotifyModerators =
      isEscalated && Boolean(post.ForumID) && (isModeratorCardEscalation || flagCreated);

    if (shouldNotifyModerators && post.ForumID) {
      const moderatorIds =
        preResolvedEscalationTargets ??
        (await ResolveForumModeratorsForAction(post.ForumID, user, {
          adminsOnly: false,
          excludeUserId: null,
        }));

      const isRedactionSensitive =
        effectiveCategory === 'Needs Redaction' ||
        decision.recommendedAction === 'recommend_redaction';
      const postExcerpt = isRedactionSensitive
        ? '[Content withheld from notification preview — flagged for Needs Redaction. Open post in Moderation Queue to review.]'
        : BuildModerationPostExcerpt(post.BodyMarkdown, 220);
      const safeReasonDetails = isRedactionSensitive
        ? 'Flagged for potential sensitive content redaction. Review in Moderation Queue.'
        : effectiveDetails;

      const resourceRecordId = escalatedFlagId ?? postId;
      const resourceConfiguration: CommunityJsonObject = {
        cardKind: 'community-moderation',
        flagId: escalatedFlagId,
        postId,
        forumId: post.ForumID,
        postTitle: post.Title ?? null,
        postExcerpt: postExcerpt || null,
        reasonCategory: effectiveCategory,
        reasonDetails: safeReasonDetails,
        severity: decision.severity,
        recommendedAction: decision.recommendedAction,
        reporterName: reportedByAgentId ? 'Automated Moderation Agent' : user.Name ?? null,
        openFlagCount: effectiveOpenFlagCount,
        status: 'Open',
        escalated: isModeratorCardEscalation,
        escalatedBy: isModeratorCardEscalation ? user.Name ?? null : null,
      };

      const titlePrefix = isModeratorCardEscalation
        ? 'Escalated Moderation Review'
        : 'Moderation Review Needed';
      const title = post.Title?.trim()
        ? `${titlePrefix}: ${post.Title.trim()}`
        : `${titlePrefix} (${effectiveCategory})`;
      const message = isRedactionSensitive
        ? `Post flagged for ${effectiveCategory} (${decision.severity} severity). Review in Moderation Queue.`
        : safeReasonDetails?.trim()
          ? `Flagged for ${effectiveCategory}: ${safeReasonDetails.trim()}`
          : `Post flagged for ${effectiveCategory} (${decision.severity} severity).`;

      const createdNotificationIds: string[] = [];
      for (const modUserId of moderatorIds) {
        const dedupScope = isModeratorCardEscalation
          ? `mod-esc:${resourceRecordId}:${modUserId.toLowerCase()}`
          : `mod-flag:${resourceRecordId}:${modUserId.toLowerCase()}`;
        if (!ClaimCommunityNotificationDispatchKey(dedupScope)) {
          continue;
        }
        const res = await SendActionNotification(
          {
            userId: modUserId,
            typeNameOrId: COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation,
            title,
            message,
            resourceRecordId,
            resourceEntityName: escalatedFlagId
              ? COMMUNITY_ENTITY_NAMES.ForumPostFlags
              : COMMUNITY_ENTITY_NAMES.ForumPosts,
            sourceApplicationId: COMMUNITY_APPLICATION_ID,
            resourceConfiguration,
            priority: 'High',
            needsAction: true,
          },
          user,
        );
        if (res?.success) {
          notifiedModeratorCount += 1;
          if (res.inAppNotificationId) {
            createdNotificationIds.push(res.inAppNotificationId);
          }
        } else {
          ReleaseCommunityNotificationDispatchKey(dedupScope);
        }
      }

      if (isModeratorCardEscalation) {
        if (notifiedModeratorCount === 0) {
          return fail(
            'ESCALATION_DELIVERY_FAILED',
            'Failed to deliver escalation notification to any forum administrator; existing moderation alerts remain open.',
          );
        }
        // Only stamp prior open moderation notifications AFTER escalated delivery succeeded,
        // excluding any newly created escalated notifications.
        const stampIds = [escalatedFlagId, postId].filter((id): id is string => Boolean(id));
        stampedNotificationCount = await StampActionCompletedOnNotifications({
          resourceRecordIds: stampIds,
          notificationTypeId: COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation,
          excludeNotificationIds: createdNotificationIds,
          contextUser: user,
        });
      }
    }

    const outputParams: ActionParam[] = [
      { Name: 'Severity', Value: decision.severity, Type: 'Output' },
      { Name: 'RecommendedAction', Value: decision.recommendedAction, Type: 'Output' },
      {
        Name: 'RequiresHumanModeratorReview',
        Value: decision.requiresHumanModeratorReview,
        Type: 'Output',
      },
      { Name: 'RationaleMarkdown', Value: decision.rationaleMarkdown, Type: 'Output' },
      { Name: 'EscalatedFlagID', Value: escalatedFlagId, Type: 'Output' },
      { Name: 'FlagCreated', Value: flagCreated, Type: 'Output' },
      { Name: 'NotifiedModeratorCount', Value: notifiedModeratorCount, Type: 'Output' },
      { Name: 'StampedNotificationCount', Value: stampedNotificationCount, Type: 'Output' },
    ];

    return {
      Success: true,
      ResultCode: isEscalated ? 'ESCALATED' : 'EVALUATED_NOT_FILED',
      Message: isEscalated
        ? `Escalated post ${postId} (${decision.severity} / ${decision.recommendedAction}) via open flag ${escalatedFlagId} for human moderator review.`
        : `Evaluated post ${postId} (${decision.severity} / ${decision.recommendedAction}). No open moderation flag exists and CreateFlag was not enabled, so no item was added to the human moderator queue.`,
      Params: outputParams,
    };
  }

  private async loadPostAndFlags(
    postId: string,
    user: UserInfo,
  ): Promise<LoadPostAndFlagsResult> {
    const rv = new RunView();
    const results = await rv.RunViews<VisiblePostRow | ExistingFlagRow>(
      [
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumPosts,
          ExtraFilter: `ID = '${postId}'`,
          Fields: ['ID', 'ForumID', 'AuthorUserID', 'Title', 'BodyMarkdown', 'Status'],
          ResultType: 'simple',
          MaxRows: 1,
        },
        {
          EntityName: COMMUNITY_ENTITY_NAMES.ForumPostFlags,
          ExtraFilter: `PostID = '${postId}' AND Status = 'Open'`,
          Fields: ['ID', 'PostID', 'ReasonCategory', 'ReasonDetails', 'Status'],
          ResultType: 'simple',
          MaxRows: 50,
        },
      ],
      user,
    );

    const postResult = results?.[0];
    if (!postResult || !postResult.Success) {
      const detail = postResult?.ErrorMessage?.trim() || 'missing RunViews result';
      return {
        ok: false,
        errorMessage: `Failed to load Forum Post ${postId}: ${detail}`,
      };
    }

    const flagsResult = results?.[1];
    if (!flagsResult || !flagsResult.Success) {
      const detail = flagsResult?.ErrorMessage?.trim() || 'missing RunViews result';
      return {
        ok: false,
        errorMessage: `Failed to load open Forum Post Flags for post ${postId}: ${detail}`,
      };
    }

    const postRows = (postResult.Results ?? []) as VisiblePostRow[];
    const flagRows = (flagsResult.Results ?? []) as ExistingFlagRow[];

    return {
      ok: true,
      post: postRows[0] ?? null,
      openFlags: flagRows,
    };
  }
}

function fail(resultCode: string, message: string): ActionResultSimple {
  return { Success: false, ResultCode: resultCode, Message: message };
}
