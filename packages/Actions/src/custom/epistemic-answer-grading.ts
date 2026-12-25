import type { UserInfo } from '@memberjunction/core';
import type { RunActionParams } from '@memberjunction/actions-base';
import { AIPromptParams, type MJAIPromptEntityExtended } from '@memberjunction/ai-core-plus';
import { AIPromptRunner } from '@memberjunction/ai-prompts';
import { AIEngine } from '@memberjunction/aiengine';
import { UUIDsEqual } from '@memberjunction/global';
import type { EpistemicAnswerStatus } from '@mj-biz-apps/community-core';

export const COMMUNITY_EPISTEMIC_GRADING_PROMPT_NAME = 'Community: Epistemic Answer Grading';
export const COMMUNITY_EPISTEMIC_GRADING_PROMPT_CATEGORY = 'Community';

const VALID_EPISTEMIC_STATUSES = new Set<EpistemicAnswerStatus>([
  'Canon Verified',
  'Novel Insight',
  'Partially Outdated',
  'Conflicts With Canon',
]);

export type EpistemicGradingSource = 'ai-prompt' | 'deterministic-fallback';

export interface LLMEpistemicGradingResponse {
  epistemicStatus?: string | null;
  confidenceScore?: number | null;
  citationReferences?: ReadonlyArray<string> | null;
  rationaleMarkdown?: string | null;
}

export interface EpistemicGradingPromptExecutionResult {
  success: boolean;
  result?: LLMEpistemicGradingResponse | null;
  modelName?: string | null;
}

export interface EpistemicGradingPromptOptions {
  contextUser?: UserInfo;
  credentialScope?: RunActionParams['CredentialScope'];
  /** Optional prompt lookup override for isolated unit testing. */
  findPrompt?: (user: UserInfo) => Promise<MJAIPromptEntityExtended | null>;
  /** Optional `AIPromptRunner` execution override for isolated unit testing. */
  executePrompt?: (promptParams: AIPromptParams) => Promise<EpistemicGradingPromptExecutionResult>;
}

export interface PostBodyRow {
  ID: string;
  BodyMarkdown: string;
}

/**
 * Pure extraction of the authoritative Question/Answer body markdown out of the 2 Forum Post rows
 * `EpistemicAnswerGradingAction.loadAuthoritativeContent` fetches by ID — kept in this
 * decorator-free companion file (not the `@RegisterClass`-decorated Action file) so it can be
 * unit-tested under `node --experimental-strip-types`, which cannot parse class decorators.
 * Returns null when either expected row is missing from `rows` (a RunView result that came back
 * incomplete/empty).
 */
export function ExtractAuthoritativeContent(
  answerPostId: string,
  questionPostId: string,
  rows: ReadonlyArray<PostBodyRow>,
): { questionBodyMarkdown: string; answerBodyMarkdown: string } | null {
  const answerBodyMarkdown = rows.find((row) => UUIDsEqual(row.ID, answerPostId))?.BodyMarkdown;
  const questionBodyMarkdown = rows.find((row) => UUIDsEqual(row.ID, questionPostId))?.BodyMarkdown;
  if (!answerBodyMarkdown || !questionBodyMarkdown) return null;
  return { questionBodyMarkdown, answerBodyMarkdown };
}

export interface EpistemicGradingInput {
  questionBodyMarkdown: string;
  answerBodyMarkdown: string;
  /** The forum's existing canon/accepted answer, if any — used to detect a conflicting new answer. */
  priorCanonAnswerMarkdown?: string | null;
}

export type EpistemicVerificationStatus = 'AI_Verified' | 'Needs_Human_Review';

export interface EpistemicGradingResult {
  /** 0.000-1.000, rounded to 3 decimal places. */
  confidenceScore: number;
  epistemicStatus: EpistemicAnswerStatus;
  verificationStatus: EpistemicVerificationStatus;
  citationReferences: string[];
  rationaleMarkdown: string;
  gradingSource?: EpistemicGradingSource;
  modelUsed?: string;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'to', 'of', 'in', 'on', 'for', 'and', 'or',
  'how', 'do', 'does', 'did', 'what', 'why', 'can', 'we', 'i', 'it', 'this', 'that', 'with', 'at',
]);

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1 && !STOP_WORDS.has(t)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection += 1;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
}

/** Markdown links `[text](url)` and bare `http(s)://` URLs, de-duplicated, in document order. */
function extractCitations(markdown: string): string[] {
  const refs: string[] = [];
  const seen = new Set<string>();
  const add = (url: string) => {
    if (!seen.has(url)) {
      seen.add(url);
      refs.push(url);
    }
  };
  for (const m of markdown.matchAll(/\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g)) add(m[1]);
  for (const m of markdown.matchAll(/(?<!\]\()\bhttps?:\/\/[^\s)]+/g)) add(m[0]);
  return refs;
}

/**
 * Deterministic epistemic answer grading: no LLM call required, so this fallback is itself the
 * grading path absent a live AI rubric. Scores confidence from topical overlap with the question,
 * citation density, and answer substance (word count), clamped to [0, 1]. `verificationStatus`
 * becomes `'AI_Verified'` at or above 0.85 confidence; below that it is `'Needs_Human_Review'`.
 */
export function GradeEpistemicAnswer(input: EpistemicGradingInput): EpistemicGradingResult {
  const questionTokens = tokenize(input.questionBodyMarkdown);
  const answerTokens = tokenize(input.answerBodyMarkdown);
  const citationReferences = extractCitations(input.answerBodyMarkdown);

  const topicalOverlap = jaccard(questionTokens, answerTokens);
  const citationScore = Math.min(citationReferences.length * 0.15, 0.3);
  const wordCount = input.answerBodyMarkdown.trim().split(/\s+/).filter(Boolean).length;
  const substanceScore = Math.min(wordCount / 150, 0.3);

  const rawConfidence = topicalOverlap * 0.4 + citationScore + substanceScore;
  const confidenceScore = Number(Math.max(0, Math.min(1, rawConfidence)).toFixed(3));

  const priorCanonTokens = input.priorCanonAnswerMarkdown ? tokenize(input.priorCanonAnswerMarkdown) : null;
  const conflictsWithCanon =
    priorCanonTokens !== null && priorCanonTokens.size > 0 && jaccard(priorCanonTokens, answerTokens) < 0.1;

  let epistemicStatus: EpistemicAnswerStatus;
  if (confidenceScore >= 0.85) {
    epistemicStatus = 'Canon Verified';
  } else if (confidenceScore >= 0.55) {
    epistemicStatus = 'Novel Insight';
  } else if (conflictsWithCanon) {
    epistemicStatus = 'Conflicts With Canon';
  } else {
    epistemicStatus = 'Partially Outdated';
  }

  const verificationStatus: EpistemicVerificationStatus =
    confidenceScore >= 0.85 ? 'AI_Verified' : 'Needs_Human_Review';

  const rationaleMarkdown = [
    `Topical overlap with the question: ${(topicalOverlap * 100).toFixed(0)}%.`,
    `Citations found: ${citationReferences.length}.`,
    `Answer length: ${wordCount} word(s).`,
    conflictsWithCanon ? 'Low overlap with the existing canon answer.' : null,
  ]
    .filter((line): line is string => line !== null)
    .join(' ');

  return {
    confidenceScore,
    epistemicStatus,
    verificationStatus,
    citationReferences,
    rationaleMarkdown,
    gradingSource: 'deterministic-fallback',
    modelUsed: 'Deterministic',
  };
}

/**
 * Strictly validates structured JSON returned by the managed `Community: Epistemic Answer Grading`
 * AI Prompt. Returns `null` on any missing/invalid status, out-of-range confidence, or blank rationale
 * so callers fall back cleanly to {@link GradeEpistemicAnswer}.
 */
export function NormalizeLLMEpistemicGradingOutput(
  raw: LLMEpistemicGradingResponse | null | undefined,
  answerBodyMarkdown: string,
  modelUsed?: string | null,
): EpistemicGradingResult | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rawStatus = typeof raw.epistemicStatus === 'string' ? raw.epistemicStatus.trim() : '';
  if (!VALID_EPISTEMIC_STATUSES.has(rawStatus as EpistemicAnswerStatus)) {
    return null;
  }
  const epistemicStatus = rawStatus as EpistemicAnswerStatus;

  if (
    typeof raw.confidenceScore !== 'number' ||
    !Number.isFinite(raw.confidenceScore) ||
    raw.confidenceScore < 0 ||
    raw.confidenceScore > 1
  ) {
    return null;
  }
  const confidenceScore = Number(raw.confidenceScore.toFixed(3));

  const rationaleMarkdown = typeof raw.rationaleMarkdown === 'string' ? raw.rationaleMarkdown.trim() : '';
  if (!rationaleMarkdown) {
    return null;
  }

  const answerCitations = extractCitations(answerBodyMarkdown);
  const llmCitations = Array.isArray(raw.citationReferences)
    ? raw.citationReferences
        .filter((item): item is string => typeof item === 'string' && /^https?:\/\/\S+$/i.test(item.trim()))
        .map((item) => item.trim())
    : [];
  const citationReferences = llmCitations.length > 0 ? Array.from(new Set(llmCitations)) : answerCitations;

  const verificationStatus: EpistemicVerificationStatus =
    confidenceScore >= 0.85 && epistemicStatus !== 'Conflicts With Canon' ? 'AI_Verified' : 'Needs_Human_Review';

  return {
    confidenceScore,
    epistemicStatus,
    verificationStatus,
    citationReferences,
    rationaleMarkdown,
    gradingSource: 'ai-prompt',
    modelUsed: modelUsed?.trim() || 'AI Prompt',
  };
}

async function defaultFindEpistemicGradingPrompt(user: UserInfo): Promise<MJAIPromptEntityExtended | null> {
  try {
    await AIEngine.Instance.Config(false, user);
    const prompts = AIEngine.Instance.Prompts ?? [];
    const exact = prompts.find(
      (p) =>
        p.Name.trim().toLowerCase() === COMMUNITY_EPISTEMIC_GRADING_PROMPT_NAME.toLowerCase() &&
        p.Category?.trim().toLowerCase() === COMMUNITY_EPISTEMIC_GRADING_PROMPT_CATEGORY.toLowerCase(),
    );
    if (exact) return exact;
    return (
      prompts.find((p) => p.Name.trim().toLowerCase() === COMMUNITY_EPISTEMIC_GRADING_PROMPT_NAME.toLowerCase()) ??
      null
    );
  } catch {
    return null;
  }
}

async function defaultExecuteEpistemicGradingPrompt(
  promptParams: AIPromptParams,
): Promise<EpistemicGradingPromptExecutionResult> {
  const runner = new AIPromptRunner();
  const res = await runner.ExecutePrompt<LLMEpistemicGradingResponse>(promptParams);
  return {
    success: Boolean(res?.success),
    result: res?.result ?? null,
    modelName: res?.modelSelectionInfo?.modelSelected?.Name ?? null,
  };
}

/**
 * Grades an answer using the managed MJ AI Prompt `Community: Epistemic Answer Grading` via
 * `AIPromptRunner` (passing `contextUser`), strictly validating the returned JSON payload and
 * falling back to {@link GradeEpistemicAnswer} when offline, unconfigured, failing, or malformed.
 */
export async function GradeEpistemicAnswerWithPrompt(
  input: EpistemicGradingInput,
  options?: EpistemicGradingPromptOptions,
): Promise<EpistemicGradingResult> {
  const user = options?.contextUser;
  if (!user) {
    return GradeEpistemicAnswer(input);
  }

  const findPrompt = options?.findPrompt ?? defaultFindEpistemicGradingPrompt;
  const executePrompt = options?.executePrompt ?? defaultExecuteEpistemicGradingPrompt;

  try {
    const prompt = await findPrompt(user);
    if (!prompt) {
      return GradeEpistemicAnswer(input);
    }

    const promptParams = new AIPromptParams();
    promptParams.prompt = prompt;
    promptParams.data = {
      questionBodyMarkdown: input.questionBodyMarkdown.trim().slice(0, 6000),
      answerBodyMarkdown: input.answerBodyMarkdown.trim().slice(0, 8000),
      priorCanonAnswerMarkdown: input.priorCanonAnswerMarkdown?.trim().slice(0, 6000) ?? '',
    };
    promptParams.contextUser = user;
    promptParams.CredentialScope = options?.credentialScope;
    promptParams.cleanValidationSyntax = true;
    promptParams.attemptJSONRepair = true;

    const execution = await executePrompt(promptParams);
    if (!execution.success || !execution.result) {
      return GradeEpistemicAnswer(input);
    }

    const normalized = NormalizeLLMEpistemicGradingOutput(
      execution.result,
      input.answerBodyMarkdown,
      execution.modelName,
    );
    return normalized ?? GradeEpistemicAnswer(input);
  } catch {
    return GradeEpistemicAnswer(input);
  }
}
