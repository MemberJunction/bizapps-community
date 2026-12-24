import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Metadata, RunView, type RunViewParams, type RunViewResult, UserInfo } from '@memberjunction/core';
import { RunActionParams } from '@memberjunction/actions-base';
import { COMMUNITY_ACTION_IDS } from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  EvaluateModerationEscalation,
  ModerationEscalationAction,
  NormalizeModerationReasonCategory,
} from '../dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../../..');
const METADATA_ROOT = join(REPO_ROOT, 'metadata');

const UUID_V4_UPPER_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;
const UUID_ANY_UPPER_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const MJ_SYSTEM_USER_ID = 'ECAFCCEC-6A37-EF11-86D4-000D3A4E707E';
const MJ_LOOP_AGENT_TYPE_ID = 'F7926101-5099-4FA5-836A-479D9707C818';
const MJ_GET_RECORDS_ACTION_ID = 'B7AB6822-9C20-4B19-A6D5-24D7BA6247DD';
const MJ_GET_RECORD_ACTION_ID = '49E30665-1A90-45CA-9129-C33959A51B4F';

interface AgentCategoryMetadataRecord {
  fields: {
    Name: string;
    Status: string;
  };
  primaryKey: { ID: string };
}

interface PromptMetadataRecord {
  fields: {
    Name: string;
    CategoryID: string;
    TypeID: string;
    TemplateText: string;
    Status: string;
    ResponseFormat?: string;
  };
  primaryKey: { ID: string };
  relatedEntities?: {
    'MJ: AI Prompt Models'?: Array<{
      fields: {
        PromptID: string;
        ModelID: string;
        VendorID: string;
        Priority: number;
        Status: string;
      };
      primaryKey: { ID: string };
    }>;
  };
}

interface ActionMetadataRecord {
  fields: {
    Name: string;
    DriverClass: string;
    Status: string;
  };
  primaryKey: { ID: string };
  relatedEntities?: {
    'MJ: Action Result Codes'?: Array<{
      fields: {
        ActionID: string;
        ResultCode: string;
        IsSuccess: boolean;
        Description: string;
      };
      primaryKey: { ID: string };
    }>;
  };
}

interface SkillMetadataRecord {
  fields: {
    Name: string;
    Status: string;
  };
  primaryKey: { ID: string };
}

interface AgentMetadataRecord {
  fields: {
    Name: string;
    CategoryID: string | null;
    TypeID: string;
    OwnerUserID: string;
    Status: string;
    AcceptsSkills: string;
    SkillActivationMode: string;
    ExposeAsAction: boolean;
  };
  primaryKey: { ID: string };
  relatedEntities?: {
    'MJ: AI Agent Prompts'?: Array<{
      fields: {
        AgentID: string;
        PromptID: string;
        Purpose: string;
        ExecutionOrder: number;
        Status: string;
      };
      primaryKey: { ID: string };
    }>;
    'MJ: AI Agent Actions'?: Array<{
      fields: {
        AgentID: string;
        ActionID: string;
        Status: string;
      };
      primaryKey: { ID: string };
    }>;
    'MJ: AI Agent Skills'?: Array<{
      fields: {
        AgentID: string;
        SkillID: string;
        Status: string;
      };
      primaryKey: { ID: string };
    }>;
  };
}

function createUser(id: string, name: string, email: string): UserInfo {
  const user = new UserInfo();
  user.ID = id;
  user.Name = name;
  user.Email = email;
  return user;
}

describe('Community Moderator & Digest AI Agent — Metadata Graph & Least-Privilege Integrity', () => {
  it('orders agent-categories and agents after prompts, actions, and chief-of-staff-skills in metadata/.mj-sync.json', () => {
    const rootSync = JSON.parse(readFileSync(join(METADATA_ROOT, '.mj-sync.json'), 'utf8')) as {
      directoryOrder?: string[];
    };
    const order = rootSync.directoryOrder ?? [];
    const promptsIdx = order.indexOf('prompts');
    const actionsIdx = order.indexOf('actions');
    const skillsIdx = order.indexOf('chief-of-staff-skills');
    const agentCategoriesIdx = order.indexOf('agent-categories');
    const agentsIdx = order.indexOf('agents');

    assert.ok(agentCategoriesIdx > skillsIdx, 'agent-categories must follow chief-of-staff-skills');
    assert.ok(agentsIdx > agentCategoriesIdx, 'agents must follow agent-categories');
    assert.ok(agentsIdx > promptsIdx && agentsIdx > actionsIdx && agentsIdx > skillsIdx);

    const agentSync = JSON.parse(readFileSync(join(METADATA_ROOT, 'agents', '.mj-sync.json'), 'utf8')) as {
      entity: string;
      pull?: { relatedEntities?: Record<string, { entity: string; foreignKey: string }> };
    };
    assert.equal(agentSync.entity, 'MJ: AI Agents');
    assert.equal(agentSync.pull?.relatedEntities?.['MJ: AI Agent Prompts']?.foreignKey, 'AgentID');
    assert.equal(agentSync.pull?.relatedEntities?.['MJ: AI Agent Actions']?.foreignKey, 'AgentID');
    assert.equal(agentSync.pull?.relatedEntities?.['MJ: AI Agent Skills']?.foreignKey, 'AgentID');
  });

  it('validates fresh RFC-4122 UUIDs, referential integrity, prompt templates, and least-privilege action bindings', () => {
    const rawAgents = readFileSync(join(METADATA_ROOT, 'agents', '.community-agents.json'), 'utf8');
    assert.equal(rawAgents.includes('"sync"'), false, 'new agent metadata must not carry sync blocks');

    const agentCategories = JSON.parse(
      readFileSync(join(METADATA_ROOT, 'agent-categories', '.community-agent-category.json'), 'utf8'),
    ) as AgentCategoryMetadataRecord[];
    const prompts = JSON.parse(
      readFileSync(join(METADATA_ROOT, 'prompts', '.community-prompts.json'), 'utf8'),
    ) as PromptMetadataRecord[];
    const actions = JSON.parse(
      readFileSync(join(METADATA_ROOT, 'actions', '.community-actions.json'), 'utf8'),
    ) as ActionMetadataRecord[];
    const skills = JSON.parse(
      readFileSync(join(METADATA_ROOT, 'chief-of-staff-skills', '.chief-of-staff-community-skill.json'), 'utf8'),
    ) as SkillMetadataRecord[];
    const agents = JSON.parse(rawAgents) as AgentMetadataRecord[];

    assert.equal(agents.length, 1);
    const agent = agents[0];
    assert.equal(agent.fields.Name, 'Community Moderator & Digest');
    assert.equal(agent.fields.Status, 'Active');
    assert.equal(agent.fields.TypeID, MJ_LOOP_AGENT_TYPE_ID);
    assert.equal(agent.fields.AcceptsSkills, 'Limited');
    assert.equal(agent.fields.SkillActivationMode, 'Auto');
    assert.equal(agent.fields.ExposeAsAction, false);
    assert.equal(agent.fields.OwnerUserID, MJ_SYSTEM_USER_ID);
    assert.match(agent.primaryKey.ID, UUID_V4_UPPER_RE);

    // Category exists and is active
    const categoryIds = new Set(agentCategories.map((c) => c.primaryKey.ID));
    assert.ok(agent.fields.CategoryID && categoryIds.has(agent.fields.CategoryID));

    // Zero duplicate UUIDs across newly introduced agent metadata records
    const seenIds = new Set<string>();
    const assertUniqueUuid = (id: string, label: string, requireV4 = true): void => {
      assert.match(id, requireV4 ? UUID_V4_UPPER_RE : UUID_ANY_UPPER_RE, `${label} must be valid UUID: ${id}`);
      assert.equal(seenIds.has(id), false, `duplicate UUID detected for ${label}: ${id}`);
      seenIds.add(id);
    };
    assertUniqueUuid(agent.primaryKey.ID, 'agent.ID');
    for (const c of agentCategories) {
      assertUniqueUuid(c.primaryKey.ID, `category:${c.fields.Name}`);
    }

    // Prompts exist and templates exist with zero raw SQL or dropped DB object references
    const promptById = new Map(prompts.map((p) => [p.primaryKey.ID, p]));
    const agentPrompts = agent.relatedEntities?.['MJ: AI Agent Prompts'] ?? [];
    assert.equal(agentPrompts.length, 4);
    for (const ap of agentPrompts) {
      assertUniqueUuid(ap.primaryKey.ID, `agentPrompt:${ap.fields.Purpose}`);
      assert.equal(ap.fields.AgentID, '@parent:ID');
      assert.equal(ap.fields.Status, 'Active');
      const prompt = promptById.get(ap.fields.PromptID);
      assert.ok(prompt, `bound PromptID must exist in metadata/prompts: ${ap.fields.PromptID}`);
      assert.equal(prompt.fields.Status, 'Active');
      assert.ok(prompt.fields.TemplateText.startsWith('@file:'));
      const templatePath = join(METADATA_ROOT, 'prompts', prompt.fields.TemplateText.slice('@file:'.length));
      assert.equal(existsSync(templatePath), true, `prompt template missing: ${templatePath}`);
      const templateText = readFileSync(templatePath, 'utf8');
      assert.equal(/\bfnCommunityForumAccess\b/.test(templateText), false);
      assert.equal(/\bExecuteSQL\b/i.test(templateText), false);
      for (const pm of prompt.relatedEntities?.['MJ: AI Prompt Models'] ?? []) {
        assert.match(pm.primaryKey.ID, UUID_V4_UPPER_RE);
        assert.match(pm.fields.VendorID, /^@lookup:MJ: AI Vendors\.Name=.+$/);
      }
    }

    // Actions: explicit least-privilege bindings (no inbound email webhook action!)
    const actionById = new Map(actions.map((a) => [a.primaryKey.ID, a]));
    const agentActions = agent.relatedEntities?.['MJ: AI Agent Actions'] ?? [];
    const boundActionIds = new Set(agentActions.map((aa) => aa.fields.ActionID));
    assert.equal(agentActions.length, 8);
    for (const aa of agentActions) {
      assertUniqueUuid(aa.primaryKey.ID, `agentAction:${aa.fields.ActionID}`);
      assert.equal(aa.fields.AgentID, '@parent:ID');
      assert.equal(aa.fields.Status, 'Active');
      const isCommunityAction = actionById.has(aa.fields.ActionID);
      const isSeededReadTool =
        aa.fields.ActionID === MJ_GET_RECORDS_ACTION_ID ||
        aa.fields.ActionID === MJ_GET_RECORD_ACTION_ID;
      assert.ok(isCommunityAction || isSeededReadTool, `unknown ActionID: ${aa.fields.ActionID}`);
    }

    // Required least-privilege capabilities present
    for (const requiredKey of [
      'AskFirstDeflection',
      'EpistemicAnswerGrading',
      'LivingThreadSynthesis',
      'ExportDigestPDF',
      'SendPersonalizedDigest',
      'ModerationEscalation',
    ] as const) {
      assert.equal(
        boundActionIds.has(COMMUNITY_ACTION_IDS[requiredKey]),
        true,
        `agent must bind ${requiredKey}`,
      );
    }

    // Webhook-only inbound email reply action MUST NOT be bound to the agent
    assert.equal(
      boundActionIds.has(COMMUNITY_ACTION_IDS.ProcessInboundDigestReply),
      false,
      'ProcessInboundDigestReply must stay excluded from agent bindings (least privilege)',
    );

    // Moderation Escalation action metadata matches COMMUNITY_ACTION_IDS and declares EVALUATED_NOT_FILED
    const modAction = actionById.get(COMMUNITY_ACTION_IDS.ModerationEscalation);
    assert.ok(modAction, 'Moderation Escalation must exist in metadata/actions/.community-actions.json');
    assert.equal(modAction.fields.DriverClass, 'Community.ModerationEscalation');
    assert.equal(modAction.fields.Status, 'Active');
    const modResultCodes = modAction.relatedEntities?.['MJ: Action Result Codes'] ?? [];
    const evaluatedNotFiled = modResultCodes.find((rc) => rc.fields.ResultCode === 'EVALUATED_NOT_FILED');
    assert.ok(evaluatedNotFiled, 'Moderation Escalation must declare EVALUATED_NOT_FILED result code');
    assertUniqueUuid(evaluatedNotFiled.primaryKey.ID, 'actionResultCode:EVALUATED_NOT_FILED');
    assert.equal(evaluatedNotFiled.fields.IsSuccess, true);

    // System prompt and skill must instruct passing CreateFlag = true and never name output-only RequiresHumanModeratorReview as an input
    const systemPromptTemplate = readFileSync(
      join(METADATA_ROOT, 'prompts', 'templates', 'community-moderator-digest-agent.template.md'),
      'utf8',
    );
    assert.equal(systemPromptTemplate.includes('CreateFlag = true'), true);
    assert.equal(systemPromptTemplate.includes('EVALUATED_NOT_FILED'), true);
    assert.equal(/RequiresHumanModeratorReview\s*=/.test(systemPromptTemplate), false);
    const skillTemplate = readFileSync(
      join(METADATA_ROOT, 'chief-of-staff-skills', 'templates', 'community-chief-of-staff.skill.md'),
      'utf8',
    );
    assert.equal(skillTemplate.includes('CreateFlag = true'), true);
    assert.equal(skillTemplate.includes('EVALUATED_NOT_FILED'), true);

    // Skill binding resolves to Community skill
    const skillIds = new Set(skills.map((s) => s.primaryKey.ID));
    const agentSkills = agent.relatedEntities?.['MJ: AI Agent Skills'] ?? [];
    assert.equal(agentSkills.length, 1);
    assertUniqueUuid(agentSkills[0].primaryKey.ID, 'agentSkill:Community');
    assert.equal(agentSkills[0].fields.AgentID, '@parent:ID');
    assert.equal(agentSkills[0].fields.Status, 'Active');
    assert.ok(skillIds.has(agentSkills[0].fields.SkillID));

    // Zero hardcoded brand names inside the new agent metadata and prompt templates
    const checkedTexts = [
      rawAgents,
      readFileSync(join(METADATA_ROOT, 'prompts', 'templates', 'community-moderator-digest-agent.template.md'), 'utf8'),
      readFileSync(join(METADATA_ROOT, 'prompts', 'templates', 'moderation-triage.template.md'), 'utf8'),
      readFileSync(join(METADATA_ROOT, 'prompts', 'templates', 'weekly-digest-synthesis.template.md'), 'utf8'),
    ];
    for (const text of checkedTexts) {
      assert.equal(/\b(More Cheese|ICF|Acme)\b/i.test(text), false);
    }
  });
});

describe('ModerationEscalationAction — Deterministic Rubric & RLS Safety', () => {
  it('evaluates inflections, secret shapes, abuse signals, and negative cases accurately', () => {
    assert.equal(NormalizeModerationReasonCategory('needs redaction'), 'Needs Redaction');
    assert.equal(NormalizeModerationReasonCategory('invalid-cat'), null);

    const cases: Array<{
      name: string;
      reasonCategory: 'Harassment' | 'Needs Redaction' | 'Off Topic' | 'Other' | 'Outdated Advice' | 'Spam';
      title: string | null;
      body: string;
      details?: string | null;
      openFlagCount?: number;
      postStatus?: string | null;
      expectedSeverity: 'low' | 'medium' | 'high' | 'critical';
      expectedAction: 'dismiss' | 'needs_review' | 'escalate' | 'recommend_redaction';
    }> = [
      // Four Cycle 1 review regressions
      {
        name: 'plural leaked passwords and api keys',
        reasonCategory: 'Other',
        title: null,
        body: 'Someone leaked our passwords and api keys',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'inflected threatening and harassment',
        reasonCategory: 'Other',
        title: null,
        body: 'He keeps threatening me with harassment',
        expectedSeverity: 'critical',
        expectedAction: 'escalate',
      },
      {
        name: 'secret token prefix sk-live-*',
        reasonCategory: 'Other',
        title: null,
        body: 'my token is sk-live-abc123',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'benign password reset question is not critical',
        reasonCategory: 'Other',
        title: null,
        body: 'How do I reset my password?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Additional positive secret / PII shape cases
      {
        name: 'existing staging api_key and password leak',
        reasonCategory: 'Other',
        title: 'Config help',
        body: 'Here is my api_key and password for staging.',
        details: 'Member pasted credentials.',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'private key PEM header',
        reasonCategory: 'Other',
        title: 'Cert issue',
        body: '-----BEGIN RSA PRIVATE KEY-----\nMIIE...',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'password assignment with value',
        reasonCategory: 'Other',
        title: 'Env file',
        body: 'password: SuperSecretValue99',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'SSN pattern',
        reasonCategory: 'Other',
        title: 'Form upload',
        body: 'Applicant SSN is 123-45-6789',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'formatted credit card number',
        reasonCategory: 'Other',
        title: 'Billing issue',
        body: 'Please charge 4111-1111-1111-1111 for the renewal',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'GitHub PAT token prefix',
        reasonCategory: 'Other',
        title: 'CI failure',
        body: 'Using ghp_1234567890abcdefghij1234567890 in workflow',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Additional inflected abuse cases
      {
        name: 'plural threats and doxxing',
        reasonCategory: 'Other',
        title: null,
        body: 'Multiple threats and doxxing in the replies',
        expectedSeverity: 'critical',
        expectedAction: 'escalate',
      },
      {
        name: 'harassing slurs',
        reasonCategory: 'Other',
        title: null,
        body: 'Account keeps harassing members with slurs',
        expectedSeverity: 'critical',
        expectedAction: 'escalate',
      },
      // Negative / non-secret cases
      {
        name: 'redacted placeholder password assignment',
        reasonCategory: 'Other',
        title: 'Docs example',
        body: 'Set password: [REDACTED] in your local config',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'general api key documentation question',
        reasonCategory: 'Other',
        title: 'API setup',
        body: 'Where do I rotate my API key in settings?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'normal discussion',
        reasonCategory: 'Other',
        title: 'Quarterly roadmap',
        body: 'Let us discuss priorities for the upcoming release.',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Category & repeated-flag cases
      {
        name: 'repeated spam escalates to high',
        reasonCategory: 'Spam',
        title: 'Buy now',
        body: 'Promo link',
        openFlagCount: 3,
        postStatus: 'PendingModeration',
        expectedSeverity: 'high',
        expectedAction: 'escalate',
      },
      {
        name: 'outdated advice stays medium/needs_review',
        reasonCategory: 'Outdated Advice',
        title: 'Old workflow',
        body: 'Use the v1 endpoint instead.',
        expectedSeverity: 'medium',
        expectedAction: 'needs_review',
      },
    ];

    for (const tc of cases) {
      const decision = EvaluateModerationEscalation({
        reasonCategory: tc.reasonCategory,
        reasonDetails: tc.details ?? null,
        postTitle: tc.title,
        postBodyMarkdown: tc.body,
        openFlagCount: tc.openFlagCount ?? 1,
        postStatus: tc.postStatus ?? 'Published',
      });
      assert.equal(decision.severity, tc.expectedSeverity, `${tc.name}: severity`);
      assert.equal(decision.recommendedAction, tc.expectedAction, `${tc.name}: recommendedAction`);
      assert.equal(decision.requiresHumanModeratorReview, true, `${tc.name}: requiresHumanModeratorReview`);
    }
  });

  it('rejects missing ContextUser, malformed UUIDs, and RLS-hidden posts without creating flags', async () => {
    const action = new ModerationEscalationAction();
    const user = createUser('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', 'Moderator', 'mod@example.com');
    const postId = '11111111-1111-4111-8111-111111111111';

    const noUserParams = new RunActionParams();
    noUserParams.Params = [{ Name: 'PostID', Value: postId, Type: 'Input' }];
    assert.equal((await action.Run(noUserParams)).ResultCode, 'ERROR');

    const badUuidParams = new RunActionParams();
    badUuidParams.ContextUser = user;
    badUuidParams.Params = [{ Name: 'PostID', Value: 'not-a-uuid', Type: 'Input' }];
    assert.equal((await action.Run(badUuidParams)).ResultCode, 'INVALID_PARAM');

    const runViewsMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (paramsList: RunViewParams[]): Promise<RunViewResult<Record<string, string | null>>[]> =>
        paramsList.map(() => ({
          Success: true,
          Results: [],
          RowCount: 0,
          TotalRowCount: 0,
          ExecutionTime: 1,
          ErrorMessage: '',
        })),
    );

    try {
      const hiddenParams = new RunActionParams();
      hiddenParams.ContextUser = user;
      hiddenParams.Params = [{ Name: 'PostID', Value: postId, Type: 'Input' }];
      const hiddenRes = await action.Run(hiddenParams);
      assert.equal(hiddenRes.Success, false);
      assert.equal(hiddenRes.ResultCode, 'POST_NOT_FOUND');
    } finally {
      runViewsMock.mock.restore();
    }
  });

  it('returns EVALUATED_NOT_FILED without persisting a flag when no open flag exists and CreateFlag is omitted', async () => {
    const action = new ModerationEscalationAction();
    const user = createUser('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', 'Moderator', 'mod@example.com');
    const postId = '44444444-4444-4444-8444-444444444444';
    let entityObjectCalls = 0;

    const runViewsMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (paramsList: RunViewParams[]) =>
        paramsList.map((params) => {
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
            return {
              Success: true,
              Results: [
                {
                  ID: postId,
                  Title: 'Exposed credentials',
                  BodyMarkdown: 'Someone leaked our passwords and api keys',
                  Status: 'Published',
                },
              ],
              RowCount: 1,
              TotalRowCount: 1,
              ExecutionTime: 1,
              ErrorMessage: '',
            };
          }
          return {
            Success: true,
            Results: [],
            RowCount: 0,
            TotalRowCount: 0,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }),
    );

    const getEntityMock = mock.method(
      Metadata.prototype,
      'GetEntityObject',
      async () => {
        entityObjectCalls += 1;
        throw new Error('Should not create a flag when CreateFlag is omitted');
      },
    );

    try {
      const params = new RunActionParams();
      params.ContextUser = user;
      params.Params = [{ Name: 'PostID', Value: postId, Type: 'Input' }];
      const res = await action.Run(params);
      assert.equal(res.Success, true);
      assert.equal(res.ResultCode, 'EVALUATED_NOT_FILED');
      assert.match(res.Message ?? '', /No open moderation flag exists/i);
      assert.equal(res.Params?.find((p) => p.Name === 'FlagCreated')?.Value, false);
      assert.equal(res.Params?.find((p) => p.Name === 'EscalatedFlagID')?.Value, null);
      assert.equal(res.Params?.find((p) => p.Name === 'Severity')?.Value, 'critical');
      assert.equal(res.Params?.find((p) => p.Name === 'RecommendedAction')?.Value, 'recommend_redaction');
      assert.equal(entityObjectCalls, 0);
    } finally {
      runViewsMock.mock.restore();
      getEntityMock.mock.restore();
    }
  });

  it('returns ESCALATED referencing an existing open flag when CreateFlag is omitted', async () => {
    const action = new ModerationEscalationAction();
    const user = createUser('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', 'Moderator', 'mod@example.com');
    const postId = '55555555-5555-4555-8555-555555555555';
    const existingFlagId = '66666666-6666-4666-8666-666666666666';

    const runViewsMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (paramsList: RunViewParams[]) =>
        paramsList.map((params) => {
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
            return {
              Success: true,
              Results: [
                {
                  ID: postId,
                  Title: 'Flagged thread',
                  BodyMarkdown: 'He keeps threatening me with harassment',
                  Status: 'Published',
                },
              ],
              RowCount: 1,
              TotalRowCount: 1,
              ExecutionTime: 1,
              ErrorMessage: '',
            };
          }
          return {
            Success: true,
            Results: [
              {
                ID: existingFlagId,
                PostID: postId,
                ReasonCategory: 'Harassment',
                ReasonDetails: 'Already reported',
                Status: 'Open',
              },
            ],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }),
    );

    try {
      const params = new RunActionParams();
      params.ContextUser = user;
      params.Params = [{ Name: 'PostID', Value: postId, Type: 'Input' }];
      const res = await action.Run(params);
      assert.equal(res.Success, true);
      assert.equal(res.ResultCode, 'ESCALATED');
      assert.equal(res.Params?.find((p) => p.Name === 'FlagCreated')?.Value, false);
      assert.equal(res.Params?.find((p) => p.Name === 'EscalatedFlagID')?.Value, existingFlagId);
      assert.equal(res.Params?.find((p) => p.Name === 'Severity')?.Value, 'critical');
      assert.equal(res.Params?.find((p) => p.Name === 'RecommendedAction')?.Value, 'escalate');
    } finally {
      runViewsMock.mock.restore();
    }
  });

  it('creates an Open Forum Post Flag attributed to ReportedByAgentID when CreateFlag=true and no matching open flag exists', async () => {
    const action = new ModerationEscalationAction();
    const user = createUser('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', 'Moderator', 'mod@example.com');
    const postId = '22222222-2222-4222-8222-222222222222';
    const agentId = '0D08FF1A-1AF1-4990-AC5A-EBE9701F1DDE';
    const createdFlagId = '33333333-3333-4333-8333-333333333333';

    let savedFlag: Record<string, string | null> | null = null;

    const runViewsMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (paramsList: RunViewParams[]) =>
        paramsList.map((params) => {
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
            return {
              Success: true,
              Results: [
                {
                  ID: postId,
                  Title: 'Heated thread',
                  BodyMarkdown: 'Direct harassment targeting another member.',
                  Status: 'Published',
                },
              ],
              RowCount: 1,
              TotalRowCount: 1,
              ExecutionTime: 1,
              ErrorMessage: '',
            };
          }
          return {
            Success: true,
            Results: [],
            RowCount: 0,
            TotalRowCount: 0,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }),
    );

    const getEntityMock = mock.method(
      Metadata.prototype,
      'GetEntityObject',
      async () => {
        const fake = {
          ID: createdFlagId,
          PostID: '',
          ReportedByUserID: null as string | null,
          ReportedByAgentID: null as string | null,
          ReasonCategory: 'Other',
          ReasonDetails: null as string | null,
          Status: 'Open',
          async Save(): Promise<boolean> {
            savedFlag = {
              PostID: fake.PostID,
              ReportedByUserID: fake.ReportedByUserID,
              ReportedByAgentID: fake.ReportedByAgentID,
              ReasonCategory: fake.ReasonCategory,
              ReasonDetails: fake.ReasonDetails,
              Status: fake.Status,
            };
            return true;
          },
        };
        return fake as never;
      },
    );

    try {
      const params = new RunActionParams();
      params.ContextUser = user;
      params.Params = [
        { Name: 'PostID', Value: postId, Type: 'Input' },
        { Name: 'ReportedByAgentID', Value: agentId, Type: 'Input' },
        { Name: 'ReasonCategory', Value: 'Harassment', Type: 'Input' },
        { Name: 'ReasonDetails', Value: 'Automated triage escalated Harassment.', Type: 'Input' },
        { Name: 'CreateFlag', Value: 'true', Type: 'Input' },
      ];
      const res = await action.Run(params);
      assert.equal(res.Success, true);
      assert.equal(res.ResultCode, 'ESCALATED');
      assert.equal(res.Params?.find((p) => p.Name === 'FlagCreated')?.Value, true);
      assert.equal(res.Params?.find((p) => p.Name === 'EscalatedFlagID')?.Value, createdFlagId);
      assert.equal(res.Params?.find((p) => p.Name === 'RequiresHumanModeratorReview')?.Value, true);
      assert.equal(savedFlag?.['ReportedByAgentID'], agentId);
      assert.equal(savedFlag?.['ReportedByUserID'], null);
      assert.equal(savedFlag?.['ReasonCategory'], 'Harassment');
      assert.equal(savedFlag?.['Status'], 'Open');
    } finally {
      runViewsMock.mock.restore();
      getEntityMock.mock.restore();
    }
  });
});
