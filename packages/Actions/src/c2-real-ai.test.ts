import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserInfo } from '@memberjunction/core';
import type { MJAIPromptEntityExtended } from '@memberjunction/ai-core-plus';
import {
  CommunityEmbeddingPersonalizationService,
  DeterministicSemanticEmbeddingProvider,
} from '@mj-biz-apps/community-core';
import {
  ResolveCommunityEmbeddingProvider,
  type AIEngineEmbeddingClientLike,
} from './custom/ai-engine-embedding-provider.ts';
import {
  ComputeSemanticAskFirstDeflection,
  type AskFirstCandidate,
} from './custom/ask-first-deflection.ts';
import { RankDigestPostsWithEmbeddings } from './custom/digest-reply-loop.ts';
import {
  COMMUNITY_EPISTEMIC_GRADING_PROMPT_CATEGORY,
  COMMUNITY_EPISTEMIC_GRADING_PROMPT_NAME,
  GradeEpistemicAnswerWithPrompt,
  NormalizeLLMEpistemicGradingOutput,
} from './custom/epistemic-answer-grading.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..', '..');
const TEST_USER = new UserInfo(undefined, { ID: '99999999-9999-4999-8999-999999999999', Name: 'Test Member', Email: 'member@example.com' });

function makeMockEmbeddingVector(text: string): number[] {
  const lower = text.toLowerCase();
  const isTax = /\b(tax|nexus|wayfair|compliance|filing|statute)\b/.test(lower);
  const isApi = /\b(graphql|api|webhook|mutation|resolver|endpoint)\b/.test(lower);
  if (isTax) return [0.95, 0.05, 0.1, 0.0];
  if (isApi) return [0.05, 0.95, 0.1, 0.0];
  return [0.1, 0.1, 0.9, 0.0];
}

function makeLocalMockAIEngine(calls: string[]): AIEngineEmbeddingClientLike {
  return {
    DefaultLocalEmbeddingModel: {
      ID: '11111111-1111-4111-8111-111111111111',
      Name: 'mock-local-embed-v1',
      AIModelType: 'Embeddings',
      IsActive: true,
      PowerRank: 100,
      DriverClass: 'LocalEmbeddingDriver',
    },
    async EmbedTextLocal(text: string) {
      calls.push(text);
      return {
        result: { vector: makeMockEmbeddingVector(text) },
        model: {
          ID: '11111111-1111-4111-8111-111111111111',
          Name: 'mock-local-embed-v1',
          AIModelType: 'Embeddings',
          IsActive: true,
          PowerRank: 100,
          DriverClass: 'LocalEmbeddingDriver',
        },
      };
    },
  };
}

describe('C2 — AIEngine Embedding Integration for Ask-First Deflection', () => {
  const candidates: AskFirstCandidate[] = [
    {
      postId: 'ans-tax-1',
      forumSlug: 'tax-regulatory',
      title: 'Economic Nexus Threshold Guidance',
      authorDisplayName: 'Elena CPA',
      bodyMarkdown: 'Economic nexus applies once revenue or transaction thresholds are crossed in a state.',
      epistemicStatus: 'Canon Verified',
      topicTags: ['Tax', 'Compliance'],
      isAcceptedByAuthor: true,
      isVerifiedByModerator: true,
    },
    {
      postId: 'ans-api-1',
      forumSlug: 'api-graphql',
      title: 'GraphQL Resolver Batching',
      authorDisplayName: 'Bob Architect',
      bodyMarkdown: 'Use DataLoader to batch resolver queries and avoid N+1 database round-trips.',
      epistemicStatus: 'Canon Verified',
      topicTags: ['GraphQL', 'API'],
      isVerifiedByModerator: true,
    },
  ];

  it('invokes AIEngine DefaultLocalEmbeddingModel and reports embeddingSource="ai-engine"', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const calls: string[] = [];
    const mockEngine = makeLocalMockAIEngine(calls);

    const result = await ComputeSemanticAskFirstDeflection('State tax compliance rules?', candidates, {
      contextUser: TEST_USER,
      aiEngine: mockEngine,
    });

    assert.equal(result.embeddingSource, 'ai-engine');
    assert.equal(result.embeddingModelName, 'mock-local-embed-v1');
    assert.equal(result.deflected, true);
    assert.equal(result.citations[0]?.postId, 'ans-tax-1');
    assert.ok(calls.length >= 2, `expected EmbedTextLocal calls, got ${calls.length}`);
    assert.ok(
      CommunityEmbeddingPersonalizationService.Instance.GetEmbeddingProvider() instanceof
        DeterministicSemanticEmbeddingProvider,
      'must not mutate singleton default provider',
    );
  });

  it('invokes active hosted AIEngine embedding model using real AIModelType="Embeddings" shape', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    let hostedCalls = 0;
    const mockEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: null,
      Models: [
        {
          ID: '22222222-2222-4222-8222-222222222222',
          Name: 'mock-hosted-embed-inactive',
          AIModelType: 'Embeddings',
          IsActive: false,
          PowerRank: 999,
          DriverClass: 'OpenAIEmbedding',
        },
        {
          ID: '22222222-2222-4222-8222-222222222223',
          Name: 'mock-hosted-embed-v2',
          AIModelType: 'Embeddings',
          IsActive: true,
          PowerRank: 90,
          DriverClass: 'OpenAIEmbedding',
        },
        {
          ID: '22222222-2222-4222-8222-222222222224',
          Name: 'mock-llm-not-embedding',
          AIModelType: 'LLM',
          IsActive: true,
          PowerRank: 1000,
          DriverClass: 'OpenAILLM',
        },
      ],
      async EmbedTextLocal() {
        return null;
      },
      async EmbedText(_model, text) {
        hostedCalls += 1;
        return { vector: makeMockEmbeddingVector(text) };
      },
    };

    const resolved = await ResolveCommunityEmbeddingProvider({
      contextUser: TEST_USER,
      aiEngine: mockEngine,
      inputType: 'query',
    });

    assert.equal(resolved.embeddingSource, 'ai-engine');
    assert.equal(resolved.modelName, 'mock-hosted-embed-v2');
    const vec = await resolved.provider.EmbedText('graphql webhook api');
    assert.equal(vec.length, 4);
    assert.equal(hostedCalls, 1);
  });

  it('ignores inactive or non-Embeddings models when selecting hosted AIEngine model', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const mockEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: null,
      Models: [
        {
          ID: '22222222-2222-4222-8222-222222222225',
          Name: 'mock-wrong-type',
          AIModelType: 'Embedding',
          IsActive: true,
          PowerRank: 100,
          DriverClass: 'OpenAIEmbedding',
        },
      ],
      async EmbedTextLocal() {
        return null;
      },
      async EmbedText() {
        return { vector: [1, 0, 0, 0] };
      },
    };

    const resolved = await ResolveCommunityEmbeddingProvider({
      contextUser: TEST_USER,
      aiEngine: mockEngine,
    });
    assert.equal(resolved.embeddingSource, 'deterministic-fallback');
    assert.equal(resolved.modelName, null);
  });

  it('falls back cleanly to deterministic embeddings when AIEngine has no configured model', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const unconfiguredEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: null,
      Models: [],
      async EmbedTextLocal() {
        return null;
      },
    };

    const result = await ComputeSemanticAskFirstDeflection('State tax compliance rules?', candidates, {
      contextUser: TEST_USER,
      aiEngine: unconfiguredEngine,
    });

    assert.equal(result.embeddingSource, 'deterministic-fallback');
    assert.equal(result.embeddingModelName, undefined);
    assert.equal(result.deflected, true);
    assert.equal(result.citations[0]?.postId, 'ans-tax-1');
  });

  it('falls back cleanly and reports deterministic-fallback when AIEngine throws at runtime', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const failingEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: {
        ID: '33333333-3333-4333-8333-333333333333',
        Name: 'broken-local-embed',
        AIModelType: 'Embeddings',
        IsActive: true,
        PowerRank: 50,
        DriverClass: 'LocalEmbeddingDriver',
      },
      async EmbedTextLocal() {
        throw new Error('ONNX runtime unavailable');
      },
    };

    const result = await ComputeSemanticAskFirstDeflection('State tax compliance rules?', candidates, {
      contextUser: TEST_USER,
      aiEngine: failingEngine,
    });

    assert.equal(result.embeddingSource, 'deterministic-fallback');
    assert.equal(result.embeddingModelName, undefined);
  });

  it('reruns whole operation on partial failure and never poisons AIEngine cache after fail-then-recover', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const sharedModel = {
      ID: '44444444-4444-4444-8444-444444444444',
      Name: 'recoverable-local-embed',
      AIModelType: 'Embeddings',
      IsActive: true,
      PowerRank: 80,
      DriverClass: 'LocalEmbeddingDriver',
    };

    // 1. Fail on 2nd call (partial failure after query embedding succeeded with 4-dim vector)
    let callCount = 0;
    const partiallyFailingEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: sharedModel,
      async EmbedTextLocal(text: string) {
        callCount += 1;
        if (callCount === 2) {
          throw new Error('Transient inference error on candidate 1');
        }
        return {
          result: { vector: makeMockEmbeddingVector(text) },
          model: sharedModel,
        };
      },
    };

    const partialResult = await ComputeSemanticAskFirstDeflection('State tax compliance rules?', candidates, {
      contextUser: TEST_USER,
      aiEngine: partiallyFailingEngine,
    });
    assert.equal(partialResult.embeddingSource, 'deterministic-fallback');
    assert.equal(partialResult.embeddingModelName, undefined);
    assert.equal(partialResult.deflected, true);
    assert.equal(partialResult.citations[0]?.postId, 'ans-tax-1');

    // 2. Model recovers: same model name MUST compute & cache 4-dim vectors (not stale 128-dim fallback vectors)
    let recoveredCalls = 0;
    const recoveredEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: sharedModel,
      async EmbedTextLocal(text: string) {
        recoveredCalls += 1;
        return {
          result: { vector: makeMockEmbeddingVector(text) },
          model: sharedModel,
        };
      },
    };

    const recoveredResult = await ComputeSemanticAskFirstDeflection('State tax compliance rules?', candidates, {
      contextUser: TEST_USER,
      aiEngine: recoveredEngine,
    });
    assert.equal(recoveredResult.embeddingSource, 'ai-engine');
    assert.equal(recoveredResult.embeddingModelName, 'recoverable-local-embed');
    assert.ok(recoveredCalls >= 3, `expected fresh live calls for query + candidates, got ${recoveredCalls}`);

    // Verify cached vector for candidate 0 under AIEngine key is genuinely 4-dim (not 128-dim deterministic)
    const resolved = await ResolveCommunityEmbeddingProvider({
      contextUser: TEST_USER,
      aiEngine: recoveredEngine,
    });
    const cachedVec = await CommunityEmbeddingPersonalizationService.Instance.ComputePostEmbedding(
      {
        postId: candidates[0].postId,
        title: candidates[0].title,
        bodyMarkdown: candidates[0].bodyMarkdown,
        topicTags: candidates[0].topicTags,
        forumName: candidates[0].forumSlug,
      },
      resolved.provider,
    );
    assert.equal(cachedVec.length, 4, 'cached AIEngine vector must preserve 4-dim live model vector space');
  });

  it('honors explicit preferAIEngine=false offline override', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const calls: string[] = [];
    const mockEngine = makeLocalMockAIEngine(calls);

    const result = await ComputeSemanticAskFirstDeflection('State tax compliance rules?', candidates, {
      aiEngine: mockEngine,
      preferAIEngine: false,
    });

    assert.equal(result.embeddingSource, 'deterministic-fallback');
    assert.equal(calls.length, 0);
  });
});

describe('C2 — AIEngine Embedding Integration for Personalized Digest Ranking', () => {
  const now = new Date('2026-12-24T00:00:00.000Z');
  const interactions = [
    {
      postId: 'int-1',
      forumId: 'forum-tax',
      title: 'Sales tax nexus filing checklist',
      bodyText: 'Annual state tax compliance filing guide.',
      topicTags: ['Tax'],
      interactionType: 'authored' as const,
      occurredAt: now,
    },
  ];
  const digestCandidates = [
    {
      postId: 'cand-tax',
      forumId: 'forum-tax',
      forumName: 'Tax & Regulatory',
      title: 'Wayfair compliance update',
      bodyMarkdown: 'New economic nexus statute thresholds.',
      topicTags: ['Tax'],
      epistemicStatus: 'Canon Verified' as const,
      createdAt: now,
    },
    {
      postId: 'cand-api',
      forumId: 'forum-api',
      forumName: 'API & GraphQL',
      title: 'Webhook HMAC verification',
      bodyMarkdown: 'Best practices for API endpoint resolvers.',
      topicTags: ['API'],
      epistemicStatus: 'Novel Insight' as const,
      createdAt: now,
    },
  ];

  it('uses AIEngine embeddings by default and reports embeddingSource="ai-engine"', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const calls: string[] = [];
    const result = await RankDigestPostsWithEmbeddings({
      userId: TEST_USER.ID,
      interactions,
      candidates: digestCandidates,
      options: { now, maxItems: 2 },
      contextUser: TEST_USER,
      aiEngine: makeLocalMockAIEngine(calls),
    });

    assert.equal(result.embeddingSource, 'ai-engine');
    assert.equal(result.embeddingModelName, 'mock-local-embed-v1');
    assert.equal(result.ranked[0]?.post.postId, 'cand-tax');
    assert.ok(calls.length >= 2);
  });

  it('falls back to deterministic vectors when AIEngine is unconfigured', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const result = await RankDigestPostsWithEmbeddings({
      userId: TEST_USER.ID,
      interactions,
      candidates: digestCandidates,
      options: { now, maxItems: 2 },
      contextUser: TEST_USER,
      aiEngine: null,
    });

    assert.equal(result.embeddingSource, 'deterministic-fallback');
    assert.equal(result.embeddingModelName, null);
    assert.equal(result.ranked[0]?.post.postId, 'cand-tax');
  });

  it('reruns whole digest ranking on partial failure and recovers cleanly with unpoisoned cache', async () => {
    CommunityEmbeddingPersonalizationService.Instance.ResetToDefaultProvider();
    const sharedModel = {
      ID: '55555555-5555-4555-8555-555555555555',
      Name: 'recoverable-digest-embed',
      AIModelType: 'Embeddings',
      IsActive: true,
      PowerRank: 80,
      DriverClass: 'LocalEmbeddingDriver',
    };

    // Fail partway through candidate ranking (after interaction + candidate 1 succeed)
    let calls = 0;
    const partialEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: sharedModel,
      async EmbedTextLocal(text: string) {
        calls += 1;
        if (calls === 3) {
          throw new Error('Mid-batch embedding failure');
        }
        return { result: { vector: makeMockEmbeddingVector(text) }, model: sharedModel };
      },
    };

    const fallbackRun = await RankDigestPostsWithEmbeddings({
      userId: TEST_USER.ID,
      interactions,
      candidates: digestCandidates,
      options: { now, maxItems: 2 },
      contextUser: TEST_USER,
      aiEngine: partialEngine,
    });
    assert.equal(fallbackRun.embeddingSource, 'deterministic-fallback');
    assert.equal(fallbackRun.embeddingModelName, null);
    assert.equal(fallbackRun.ranked[0]?.post.postId, 'cand-tax');

    // Recover and confirm live 4-dim vectors are returned and cached cleanly (never 128-dim fallback)
    const liveEngine: AIEngineEmbeddingClientLike = {
      DefaultLocalEmbeddingModel: sharedModel,
      async EmbedTextLocal(text: string) {
        return { result: { vector: makeMockEmbeddingVector(text) }, model: sharedModel };
      },
    };
    const recoveredRun = await RankDigestPostsWithEmbeddings({
      userId: TEST_USER.ID,
      interactions,
      candidates: digestCandidates,
      options: { now, maxItems: 2 },
      contextUser: TEST_USER,
      aiEngine: liveEngine,
    });
    assert.equal(recoveredRun.embeddingSource, 'ai-engine');
    assert.equal(recoveredRun.embeddingModelName, 'recoverable-digest-embed');
    assert.equal(recoveredRun.ranked[0]?.post.postId, 'cand-tax');

    const resolved = await ResolveCommunityEmbeddingProvider({
      contextUser: TEST_USER,
      aiEngine: liveEngine,
    });
    const cachedCandidateVec = await CommunityEmbeddingPersonalizationService.Instance.ComputePostEmbedding(
      digestCandidates[1],
      resolved.provider,
    );
    assert.equal(cachedCandidateVec.length, 4, 'recovered digest cache entry must have 4-dim live vector');
  });
});

describe('C2 — Managed AIPrompt Epistemic Answer Grading', () => {
  const mockPrompt = {
    ID: '1C1419B7-A7D2-4DCC-8770-A17AF82FA7E2',
    Name: COMMUNITY_EPISTEMIC_GRADING_PROMPT_NAME,
    Category: COMMUNITY_EPISTEMIC_GRADING_PROMPT_CATEGORY,
  } as MJAIPromptEntityExtended;

  const sampleInput = {
    questionBodyMarkdown: 'How do multi-state economic nexus thresholds apply?',
    answerBodyMarkdown: 'Most states apply a $100,000 threshold per [guide](https://example.com/nexus).',
    priorCanonAnswerMarkdown: 'Economic nexus thresholds start at $100,000 gross revenue.',
  };

  it('executes managed AIPrompt with contextUser and returns validated structured JSON result', async () => {
    let capturedContextUserId: string | null = null;
    let capturedPromptName: string | null = null;

    const result = await GradeEpistemicAnswerWithPrompt(sampleInput, {
      contextUser: TEST_USER,
      findPrompt: async () => mockPrompt,
      executePrompt: async (promptParams) => {
        capturedContextUserId = promptParams.contextUser?.ID ?? null;
        capturedPromptName = promptParams.prompt?.Name ?? null;
        return {
          success: true,
          modelName: 'Gemini 2.5 Flash-Lite',
          result: {
            epistemicStatus: 'Canon Verified',
            confidenceScore: 0.92,
            citationReferences: ['https://example.com/nexus'],
            rationaleMarkdown: 'Directly answers the question and matches existing canon.',
          },
        };
      },
    });

    assert.equal(capturedContextUserId, TEST_USER.ID);
    assert.equal(capturedPromptName, COMMUNITY_EPISTEMIC_GRADING_PROMPT_NAME);
    assert.equal(result.gradingSource, 'ai-prompt');
    assert.equal(result.modelUsed, 'Gemini 2.5 Flash-Lite');
    assert.equal(result.epistemicStatus, 'Canon Verified');
    assert.equal(result.verificationStatus, 'AI_Verified');
    assert.equal(result.confidenceScore, 0.92);
    assert.deepEqual(result.citationReferences, ['https://example.com/nexus']);
  });

  it('never marks Conflicts With Canon as AI_Verified even when confidence >= 0.85', () => {
    const normalized = NormalizeLLMEpistemicGradingOutput(
      {
        epistemicStatus: 'Conflicts With Canon',
        confidenceScore: 0.95,
        rationaleMarkdown: 'Contradicts the established threshold guidance.',
      },
      sampleInput.answerBodyMarkdown,
      'test-model',
    );
    assert.ok(normalized);
    assert.equal(normalized.verificationStatus, 'Needs_Human_Review');
  });

  it('falls back cleanly to deterministic rubric on malformed LLM JSON output', async () => {
    const malformedCases = [
      { epistemicStatus: 'Unknown Status', confidenceScore: 0.9, rationaleMarkdown: 'bad status' },
      { epistemicStatus: 'Canon Verified', confidenceScore: 1.4, rationaleMarkdown: 'out of range' },
      { epistemicStatus: 'Canon Verified', confidenceScore: -0.1, rationaleMarkdown: 'negative' },
      { epistemicStatus: 'Canon Verified', confidenceScore: 0.9, rationaleMarkdown: '   ' },
      null,
    ];

    for (const badPayload of malformedCases) {
      const result = await GradeEpistemicAnswerWithPrompt(sampleInput, {
        contextUser: TEST_USER,
        findPrompt: async () => mockPrompt,
        executePrompt: async () => ({
          success: true,
          modelName: 'test-model',
          result: badPayload,
        }),
      });
      assert.equal(result.gradingSource, 'deterministic-fallback');
      assert.equal(result.modelUsed, 'Deterministic');
      assert.ok(result.confidenceScore >= 0 && result.confidenceScore <= 1);
    }
  });

  it('falls back cleanly when prompt is missing or runner throws', async () => {
    const missing = await GradeEpistemicAnswerWithPrompt(sampleInput, {
      contextUser: TEST_USER,
      findPrompt: async () => null,
    });
    assert.equal(missing.gradingSource, 'deterministic-fallback');

    const thrown = await GradeEpistemicAnswerWithPrompt(sampleInput, {
      contextUser: TEST_USER,
      findPrompt: async () => mockPrompt,
      executePrompt: async () => {
        throw new Error('LLM provider timeout');
      },
    });
    assert.equal(thrown.gradingSource, 'deterministic-fallback');
  });

  it('declares Community: Epistemic Answer Grading prompt metadata with RFC-4122 UUIDs and valid template', () => {
    const promptsPath = join(REPO_ROOT, 'metadata', 'prompts', '.community-prompts.json');
    const templatePath = join(REPO_ROOT, 'metadata', 'prompts', 'templates', 'epistemic-answer-grading.template.md');
    assert.ok(existsSync(promptsPath), 'missing .community-prompts.json');
    assert.ok(existsSync(templatePath), 'missing epistemic-answer-grading.template.md');

    const prompts = JSON.parse(readFileSync(promptsPath, 'utf8')) as Array<{
      fields: { Name: string; TemplateText: string; ResponseFormat: string };
      primaryKey: { ID: string };
      relatedEntities?: { 'MJ: AI Prompt Models'?: Array<{ primaryKey: { ID: string }; fields: { VendorID: string } }> };
    }>;

    const entry = prompts.find((p) => p.fields.Name === COMMUNITY_EPISTEMIC_GRADING_PROMPT_NAME);
    assert.ok(entry, 'missing epistemic answer grading prompt metadata entry');
    const uuidRe = /^[0-9A-F]{8}-[0-9A-F]{4}-[1-5][0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i;
    assert.match(entry.primaryKey.ID, uuidRe);
    assert.equal(entry.fields.ResponseFormat, 'JSON');
    assert.equal(entry.fields.TemplateText, '@file:templates/epistemic-answer-grading.template.md');

    const models = entry.relatedEntities?.['MJ: AI Prompt Models'] ?? [];
    assert.ok(models.length > 0, 'prompt should configure at least one model mapping');
    for (const m of models) {
      assert.match(m.primaryKey.ID, uuidRe);
      assert.match(m.fields.VendorID, /^@lookup:MJ: AI Vendors\.Name=.+$/);
    }
  });
});
