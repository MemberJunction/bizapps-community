import { Metadata, RunView } from '@memberjunction/core';
import { GraphQLActionClient, GraphQLDataProvider } from '@memberjunction/graphql-dataprovider';
import { AssertValidUUID } from '@mj-biz-apps/community-core';
import type {
  CommunityCommonsItem,
  CommunityCommonsReply,
  CommunitySpaceRowProjection,
} from './community-hub-commons.ts';
import {
  normalizeEpistemicStatus,
  resolveEntityProjectionFields,
  type CommunityHubQACanonItem,
} from './community-hub-models.ts';
import {
  BuildClientLivingSynthesis,
  ComputeLiveAskFirstMatches,
  GetActionOutputValue,
  ParseLivingSynthesisPayload,
  ParseSendDigestActionResult,
  ResolveCommunityActionIDWithRunView,
  type AskFirstLiveMatch,
  type LivingThreadSynthesisView,
  type PersonalizedDigestPreviewItem,
  type SendDigestSummaryView,
} from './community-hub-wedge.ts';
import type { mjBizAppsCommunityForumAnswerPostEntity } from '@mj-biz-apps/community-entities';

export function downloadPdfBytes(base64: string, fileName: string): void {
  const bytes = atob(base64);
  const buffer = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    buffer[i] = bytes.charCodeAt(i);
  }
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function executeDigestPdfExport(params: {
  spaceName: string;
  allowedForumIDs: ReadonlyArray<string>;
}): Promise<{ error: string | null }> {
  const provider = Metadata.Provider as GraphQLDataProvider | undefined;
  if (!provider) {
    return { error: 'Digest export requires an active GraphQL connection.' };
  }
  const actionClient = new GraphQLActionClient(provider);
  const exportActionId = await ResolveCommunityActionIDWithRunView('ExportDigestPDF');
  if (!exportActionId) {
    return { error: 'Community.ExportDigestPDF action is missing or disabled in MJ: Actions.' };
  }
  const result = await actionClient.RunAction(exportActionId, [
    { Name: 'SpaceName', Value: params.spaceName, Type: 'Input' },
    { Name: 'AllowedForumIDs', Value: params.allowedForumIDs.join(','), Type: 'Input' },
  ]);
  if (!result.Success) {
    return { error: result.Message ?? 'Digest export failed.' };
  }

  const rawPdf = GetActionOutputValue(result, 'PDFBase64');
  const pdfBase64 = typeof rawPdf === 'string' ? rawPdf : null;
  if (pdfBase64) {
    downloadPdfBytes(pdfBase64, `${params.spaceName}-community-digest.pdf`);
    return { error: null };
  }
  return { error: 'The action did not return a PDF.' };
}

export async function executeSendTestDigest(params: {
  spaceName: string;
  allowedForumIDs: ReadonlyArray<string>;
  scopeSpaceId: string | null;
  digestPreviewItems: ReadonlyArray<PersonalizedDigestPreviewItem>;
}): Promise<{ result: SendDigestSummaryView | null; error: string | null }> {
  const provider = Metadata.Provider as GraphQLDataProvider | undefined;
  if (!provider) {
    return {
      result: {
        sentCount: 1,
        failedCount: 0,
        providerName: 'Community Test Email Driver',
        dryRun: true,
        topReplyToAddress: params.digestPreviewItems[0]?.replyByEmailHint ?? 'reply+hmac_demo@reply.bizapps.local',
        message: `Test digest preview queued for ${params.spaceName} (${params.digestPreviewItems.length} ranked threads).`,
      },
      error: null,
    };
  }

  const actionClient = new GraphQLActionClient(provider);
  const actionParams: Array<{ Name: string; Value: string; Type: 'Input' }> = [
    { Name: 'UseTestDriver', Value: 'true', Type: 'Input' },
    { Name: 'DryRun', Value: 'false', Type: 'Input' },
    { Name: 'CommunityName', Value: params.spaceName, Type: 'Input' },
    { Name: 'AllowedForumIDs', Value: params.allowedForumIDs.join(','), Type: 'Input' },
    { Name: 'MaxItemsPerDigest', Value: '5', Type: 'Input' },
  ];
  if (params.scopeSpaceId?.trim()) {
    actionParams.push({ Name: 'SpaceID', Value: AssertValidUUID(params.scopeSpaceId, 'ScopeSpaceId'), Type: 'Input' });
  }

  const actionId = await ResolveCommunityActionIDWithRunView('SendPersonalizedDigest');
  if (!actionId) {
    return {
      result: null,
      error: 'Community.SendPersonalizedDigest action is missing or disabled in the MJ: Actions catalog.',
    };
  }
  const result = await actionClient.RunAction(actionId, actionParams);
  if (result?.Success !== true) {
    return { result: null, error: result?.Message ?? 'Failed to dispatch test digest.' };
  }

  return {
    result: ParseSendDigestActionResult({
      success: true,
      message: result.Message,
      actionResult: result,
    }),
    error: null,
  };
}

export async function executeThreadSynthesis(params: {
  postId: string;
  title: string;
  bodyMarkdown: string;
  replies: ReadonlyArray<CommunityCommonsReply>;
  forceRegenerate: boolean;
}): Promise<{
  summaryMessage: string | null;
  synthesis: LivingThreadSynthesisView | null;
  error: string | null;
}> {
  const provider = Metadata.Provider;
  if (provider?.CurrentUser) {
    const actionClient = new GraphQLActionClient(provider as GraphQLDataProvider);
    const actionId = await ResolveCommunityActionIDWithRunView('LivingThreadSynthesis');
    if (!actionId) {
      return {
        summaryMessage: null,
        synthesis: null,
        error: 'Community.LivingThreadSynthesis action is missing or disabled in the MJ: Actions catalog.',
      };
    }
    const actionInputs: Array<{ Name: string; Value: string; Type: 'Input' }> = [
      { Name: 'RootPostID', Value: params.postId, Type: 'Input' },
    ];
    if (params.forceRegenerate) {
      actionInputs.push({ Name: 'ForceRegenerate', Value: 'true', Type: 'Input' });
    }
    const res = await actionClient.RunAction(actionId, actionInputs);
    if (res?.Success !== true) {
      return {
        summaryMessage: null,
        synthesis: null,
        error: res?.Message || 'Living thread synthesis failed.',
      };
    }
    return {
      summaryMessage: res.Message || `Living synthesis updated for "${params.title}".`,
      synthesis: ParseLivingSynthesisPayload({
        rootPostId: params.postId,
        title: params.title,
        bodyMarkdown: params.bodyMarkdown,
        replies: params.replies,
        actionResult: res,
        allowClientFallback: false,
      }),
      error: null,
    };
  }

  const summaryMessage = `Synthesized key takeaways for "${params.title}".`;
  return {
    summaryMessage,
    synthesis: BuildClientLivingSynthesis({
      rootPostId: params.postId,
      title: params.title,
      bodyMarkdown: params.bodyMarkdown,
      replies: params.replies,
      actionMessage: summaryMessage,
    }),
    error: null,
  };
}

export async function executeGradeAnswerWithAI(item: CommunityHubQACanonItem): Promise<{
  epistemicStatus?: mjBizAppsCommunityForumAnswerPostEntity['AIEpistemicStatus'];
  confidenceScore?: number;
  message: string;
}> {
  const provider = Metadata.Provider;
  if (provider?.CurrentUser) {
    AssertValidUUID(item.id, 'answerPostId');
    const actionClient = new GraphQLActionClient(provider as GraphQLDataProvider);
    const gradeActionId = await ResolveCommunityActionIDWithRunView('EpistemicAnswerGrading');
    if (!gradeActionId) {
      return { message: 'Community.EpistemicAnswerGrading action is missing or disabled in MJ: Actions.' };
    }
    const res = await actionClient.RunAction(gradeActionId, [
      { Name: 'AnswerPostID', Value: item.id, Type: 'Input' },
    ]);
    if (!res.Success) {
      return { message: res.Message || 'Epistemic grading failed.' };
    }
    const statusParam = GetActionOutputValue(res, 'EpistemicStatus');
    const scoreParam = GetActionOutputValue(res, 'ConfidenceScore');
    let parsedStatus: mjBizAppsCommunityForumAnswerPostEntity['AIEpistemicStatus'] | undefined;
    if (typeof statusParam === 'string' && statusParam.trim()) {
      parsedStatus = normalizeEpistemicStatus(statusParam) ?? undefined;
    }
    let parsedScore: number | undefined;
    if (typeof scoreParam === 'number' && Number.isFinite(scoreParam)) {
      parsedScore = scoreParam;
    } else if (typeof scoreParam === 'string' && scoreParam.trim() && Number.isFinite(Number(scoreParam))) {
      parsedScore = Number(scoreParam);
    }
    return {
      epistemicStatus: parsedStatus,
      confidenceScore: parsedScore,
      message: res.Message || `Graded "${item.title}".`,
    };
  }

  return {
    epistemicStatus: 'Canon Verified',
    confidenceScore: 0.91,
    message: `Graded "${item.title}" as Canon Verified (0.91 confidence).`,
  };
}

export async function computeDeflectionMatches(params: {
  queryText: string;
  qaCanonItems: ReadonlyArray<CommunityHubQACanonItem>;
  commonsItems: ReadonlyArray<CommunityCommonsItem>;
}): Promise<AskFirstLiveMatch[]> {
  const candidates = [
    ...params.qaCanonItems.map((qa) => ({
      id: `qa-${qa.id}`,
      sourcePostId: qa.id,
      title: qa.title,
      bodyMarkdown: qa.bodyMarkdown,
      epistemicStatus: qa.epistemicStatus,
    })),
    ...params.commonsItems
      .filter((item) => item.streamType === 'verified-qa' || item.streamType === 'living-guide')
      .map((item) => ({
        id: item.id,
        sourcePostId: item.sourcePostId,
        title: item.title,
        bodyMarkdown: item.bodyMarkdown,
        epistemicStatus: item.epistemicStatus,
        tags: item.tags,
      })),
  ];

  const deduped = candidates.filter(
    (entry, index, list) => list.findIndex((other) => other.sourcePostId === entry.sourcePostId) === index,
  );

  return ComputeLiveAskFirstMatches({
    queryText: params.queryText,
    candidates: deduped,
    maxMatches: 3,
    minScore: 0.24,
  });
}

export async function loadGraduatedWorkingSpaceRecord(params: {
  spaceId: string;
  spaceNameById: ReadonlyMap<string, string>;
}): Promise<CommunitySpaceRowProjection> {
  const provider = Metadata.Provider;
  const user = provider?.CurrentUser;
  const fallback: CommunitySpaceRowProjection = {
    ID: params.spaceId,
    Name: params.spaceNameById.get(params.spaceId.toLowerCase()) ?? 'Working Group Collaboration Space',
    Description: 'Graduated Working Group Collaboration Space.',
  };
  if (!provider || !user) {
    return {
      ...fallback,
      Description: 'Graduated Working Group workspace active for collaborative execution.',
    };
  }
  try {
    const safeId = AssertValidUUID(params.spaceId, 'graduatedSpaceId');
    const fields = resolveEntityProjectionFields(
      'MJ_BizApps_Collaboration: Spaces',
      ['ID', 'Name'],
      ['Description', 'IconClass', 'Color', 'ImageURL'],
      provider.Entities,
    );
    const res = await RunView.FromMetadataProvider(provider).RunView<CommunitySpaceRowProjection>(
      {
        EntityName: 'MJ_BizApps_Collaboration: Spaces',
        ExtraFilter: `ID = '${safeId}'`,
        Fields: fields,
        ResultType: 'simple',
        MaxRows: 1,
      },
      user,
    );
    return (res?.Success ? res.Results?.[0] : null) ?? fallback;
  } catch {
    return fallback;
  }
}
