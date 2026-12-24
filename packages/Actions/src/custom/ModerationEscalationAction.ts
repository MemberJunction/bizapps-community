import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { ActionParam, ActionResultSimple, RunActionParams } from '@memberjunction/actions-base';
import { BaseAction } from '@memberjunction/actions';
import { RegisterClass } from '@memberjunction/global';
import {
  COMMUNITY_ENTITY_NAMES,
  type mjBizAppsCommunityForumPostFlagEntity,
} from '@mj-biz-apps/community-entities';
import { ParseOptionalUUIDParam, ParseRequiredUUIDParam } from './action-id-params.ts';
import { SaveOrFail } from './save-or-fail.ts';
import {
  EvaluateModerationEscalation,
  NormalizeModerationReasonCategory,
  type ModerationReasonCategory,
} from './moderation-escalation.ts';

interface VisiblePostRow {
  ID: string;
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
    const createFlag = parseBooleanParam(paramValue(params, 'CreateFlag'), false);

    const loadResult = await this.loadPostAndFlags(postId, user);
    if (!loadResult.ok) {
      return fail('ERROR', loadResult.errorMessage);
    }

    const { post, openFlags } = loadResult;
    if (!post) {
      return fail('POST_NOT_FOUND', `Forum Post ${postId} was not found or is not visible to the caller.`);
    }

    const matchedFlag = flagId
      ? openFlags.find((f) => f.ID.toLowerCase() === flagId.toLowerCase()) ?? null
      : null;
    const effectiveCategory: ModerationReasonCategory =
      normalizedCategory ?? matchedFlag?.ReasonCategory ?? openFlags[0]?.ReasonCategory ?? 'Other';
    const effectiveDetails = reasonDetails ?? matchedFlag?.ReasonDetails ?? openFlags[0]?.ReasonDetails ?? null;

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
        const saveFailure = await SaveOrFail(
          flagEntity,
          'SAVE_FAILED',
          'Failed to persist moderation escalation flag.',
        );
        if (saveFailure) {
          return saveFailure;
        }
        escalatedFlagId = flagEntity.ID;
        flagCreated = true;
        effectiveOpenFlagCount += 1;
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
    ];

    const isEscalated = escalatedFlagId !== null;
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
          Fields: ['ID', 'Title', 'BodyMarkdown', 'Status'],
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
