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
    Instructions: string;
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

  it('validates fresh RFC-4122 UUIDs, referential integrity, Loop runtime prompt reachability, agent ID wiring, and least-privilege action bindings', () => {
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

    // Validate every prompt metadata entry in metadata/prompts/.community-prompts.json
    const promptById = new Map(prompts.map((p) => [p.primaryKey.ID, p]));
    assert.ok(prompts.length >= 4, 'expected system, moderation triage, weekly digest, and living thread prompts');
    for (const prompt of prompts) {
      assertUniqueUuid(prompt.primaryKey.ID, `prompt:${prompt.fields.Name}`);
      assert.equal(prompt.fields.Status, 'Active');
      assert.ok(prompt.fields.TemplateText.startsWith('@file:'));
      const templatePath = join(METADATA_ROOT, 'prompts', prompt.fields.TemplateText.slice('@file:'.length));
      assert.equal(existsSync(templatePath), true, `prompt template missing: ${templatePath}`);
      const templateText = readFileSync(templatePath, 'utf8');
      assert.equal(/\bfnCommunityForumAccess\b/.test(templateText), false);
      assert.equal(/\bExecuteSQL\b/i.test(templateText), false);
      assert.equal(/\b(More Cheese|ICF|Acme)\b/i.test(templateText), false);
      for (const pm of prompt.relatedEntities?.['MJ: AI Prompt Models'] ?? []) {
        assert.match(pm.primaryKey.ID, UUID_V4_UPPER_RE);
        assert.match(pm.fields.VendorID, /^@lookup:MJ: AI Vendors\.Name=.+$/);
      }
    }

    // LoopAgentType loads only GetEffectiveAgentPrompts(agent.ID)[0], so only ExecutionOrder 0 is attached
    const agentPrompts = agent.relatedEntities?.['MJ: AI Agent Prompts'] ?? [];
    assert.equal(agentPrompts.length, 1, 'Loop agent must bind only the single ExecutionOrder 0 system prompt');
    const primaryAgentPrompt = agentPrompts[0];
    assertUniqueUuid(primaryAgentPrompt.primaryKey.ID, `agentPrompt:${primaryAgentPrompt.fields.Purpose}`);
    assert.equal(primaryAgentPrompt.fields.AgentID, '@parent:ID');
    assert.equal(primaryAgentPrompt.fields.Purpose, 'System');
    assert.equal(primaryAgentPrompt.fields.ExecutionOrder, 0);
    assert.equal(primaryAgentPrompt.fields.Status, 'Active');

    const primaryPromptRecord = promptById.get(primaryAgentPrompt.fields.PromptID);
    assert.ok(primaryPromptRecord, `bound PromptID must exist in metadata/prompts: ${primaryAgentPrompt.fields.PromptID}`);
    const systemPromptTemplatePath = join(
      METADATA_ROOT,
      'prompts',
      primaryPromptRecord.fields.TemplateText.slice('@file:'.length),
    );
    const systemPromptTemplate = readFileSync(systemPromptTemplatePath, 'utf8');

    // Skill binding resolves to Community skill
    const skillById = new Map(skills.map((s) => [s.primaryKey.ID, s]));
    const agentSkills = agent.relatedEntities?.['MJ: AI Agent Skills'] ?? [];
    assert.equal(agentSkills.length, 1);
    assertUniqueUuid(agentSkills[0].primaryKey.ID, 'agentSkill:Community');
    assert.equal(agentSkills[0].fields.AgentID, '@parent:ID');
    assert.equal(agentSkills[0].fields.Status, 'Active');
    const boundSkill = skillById.get(agentSkills[0].fields.SkillID);
    assert.ok(boundSkill, `bound SkillID must exist: ${agentSkills[0].fields.SkillID}`);
    assert.ok(boundSkill.fields.Instructions.startsWith('@file:'));
    const skillTemplatePath = join(
      METADATA_ROOT,
      'chief-of-staff-skills',
      boundSkill.fields.Instructions.slice('@file:'.length),
    );
    const skillTemplate = readFileSync(skillTemplatePath, 'utf8');

    // Verify exact runtime content delivered to the Loop model (ExecutionOrder 0 prompt + bound skill instructions)
    const runtimeModelContent = `${systemPromptTemplate}\n${skillTemplate}`;
    // Moderation Triage rubric must be embedded directly in runtime content
    assert.ok(runtimeModelContent.includes('## Moderation Triage Rubric'));
    assert.ok(runtimeModelContent.includes('"recommendedAction": "dismiss | needs_review | escalate | recommend_redaction"'));
    assert.ok(runtimeModelContent.includes('"severity": "low | medium | high | critical"'));
    assert.ok(runtimeModelContent.includes('"requiresHumanModeratorReview": true'));
    assert.ok(runtimeModelContent.includes('confidenceScore < 0.85'));
    assert.ok(runtimeModelContent.includes('"escalationSummary"'));
    // Weekly Digest Synthesis rules & output contract must be embedded directly in runtime content
    assert.ok(runtimeModelContent.includes('## Weekly Digest Synthesis Rules & Output Contract'));
    assert.ok(runtimeModelContent.includes('"headline"'));
    assert.ok(runtimeModelContent.includes('"executiveOverview"'));
    assert.ok(runtimeModelContent.includes('"topThreads"'));
    assert.ok(runtimeModelContent.includes('"canonUpdates"'));
    assert.ok(runtimeModelContent.includes('"openQuestionsNeedingExperts"'));
    assert.ok(runtimeModelContent.includes('"callToAction"'));
    assert.ok(runtimeModelContent.includes('at most 5 entries'));
    assert.ok(runtimeModelContent.includes('at most 4 entries'));
    assert.ok(runtimeModelContent.includes('at most 3 entries'));
    // System prompt must not delegate to unreachable ExecutionOrder 1+ prompts
    assert.equal(systemPromptTemplate.includes('Apply the `Community: Moderation Triage`'), false);
    assert.equal(systemPromptTemplate.includes('with the `Community: Weekly Digest Synthesis` prompt'), false);

    // System prompt must explicitly provide the agent's fixed UUID for ReportedByAgentID
    const reportedByMatch = systemPromptTemplate.match(/ReportedByAgentID\s*=\s*([0-9A-F-]{36})/i);
    assert.ok(reportedByMatch, 'system prompt must explicitly state ReportedByAgentID = <agent UUID>');
    assert.equal(
      reportedByMatch[1].toUpperCase(),
      agent.primaryKey.ID.toUpperCase(),
      'ReportedByAgentID in system prompt must equal agent primaryKey.ID',
    );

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
    assert.equal(systemPromptTemplate.includes('CreateFlag = true'), true);
    assert.equal(systemPromptTemplate.includes('EVALUATED_NOT_FILED'), true);
    assert.equal(/RequiresHumanModeratorReview\s*=/.test(systemPromptTemplate), false);
    assert.equal(skillTemplate.includes('CreateFlag = true'), true);
    assert.equal(skillTemplate.includes('EVALUATED_NOT_FILED'), true);

    // Zero hardcoded brand names inside the new agent metadata
    assert.equal(/\b(More Cheese|ICF|Acme)\b/i.test(rawAgents), false);
  });
});

describe('ModerationEscalationAction — Deterministic Rubric & RLS Safety', () => {
  it('evaluates inflections, secret shapes, env/JSON/URI leaks, abuse signals, and negative cases accurately', () => {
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
      // Cycle 2 F-4 missed credential leaks (MUST all be critical / recommend_redaction)
      {
        name: 'prefixed env var DB_PASSWORD assignment',
        reasonCategory: 'Other',
        title: null,
        body: 'DB_PASSWORD=Sup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'prefixed env var OPENAI_API_KEY assignment',
        reasonCategory: 'Other',
        title: null,
        body: 'OPENAI_API_KEY=abcd1234efgh5678',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'prefixed env var AWS_SECRET_ACCESS_KEY truncated snippet',
        reasonCategory: 'Other',
        title: null,
        body: 'AWS_SECRET_ACCESS_KEY=wJalr...',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'prefixed env var AWS_SECRET_ACCESS_KEY full value',
        reasonCategory: 'Other',
        title: null,
        body: 'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'JSON password field with secret-like value',
        reasonCategory: 'Other',
        title: null,
        body: '{"password": "hunter22"}',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'prose password assignment with "is"',
        reasonCategory: 'Other',
        title: null,
        body: 'my password is Sup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'connection string with embedded password',
        reasonCategory: 'Other',
        title: null,
        body: 'postgres://admin:Sup3rSecret@db.example.com/prod',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Cycle 3 F-1 missed credential leaks (MUST all be critical / recommend_redaction)
      {
        name: 'Markdown bold label with colon inside: **Password:** Sup3rSecret!',
        reasonCategory: 'Other',
        title: null,
        body: '**Password:** Sup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'Markdown bold label with colon outside: **API Key**: abcd1234efgh5678',
        reasonCategory: 'Other',
        title: null,
        body: '**API Key**: abcd1234efgh5678',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'Markdown list item bold password: - **password**: hunter22',
        reasonCategory: 'Other',
        title: null,
        body: '- **password**: hunter22',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'unseparated uppercase prefix PGPASSWORD',
        reasonCategory: 'Other',
        title: null,
        body: 'PGPASSWORD=Sup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'camelCase JSON key dbPassword',
        reasonCategory: 'Other',
        title: null,
        body: '{"dbPassword": "hunter22"}',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'camelCase YAML key smtpPassword',
        reasonCategory: 'Other',
        title: null,
        body: 'smtpPassword: hunter22',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'camelCase assignment awsSecretAccessKey',
        reasonCategory: 'Other',
        title: null,
        body: 'awsSecretAccessKey = "wJalrXUtnFEMIK7MDENG"',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'exported env var with suffix DB_PASSWORD_PROD',
        reasonCategory: 'Other',
        title: null,
        body: 'export DB_PASSWORD_PROD=Sup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'prose assignment with "is:"',
        reasonCategory: 'Other',
        title: null,
        body: 'password is: Sup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'URI with empty username (redis://:password@host)',
        reasonCategory: 'Other',
        title: null,
        body: 'redis://:Sup3rSecret@cache.example.com:6379',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'SCREAMING_SNAKE env var with all-lowercase non-placeholder password',
        reasonCategory: 'Other',
        title: null,
        body: 'DB_PASSWORD=supersecret',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'credentialed URI with all-lowercase non-placeholder password',
        reasonCategory: 'Other',
        title: null,
        body: 'postgres://admin:supersecret@db.prod.internal/app',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Cycle 3 F-1 harmless developer & policy text (MUST all stay low / needs_review)
      {
        name: 'harmless process.env.OPENAI_API_KEY reference',
        reasonCategory: 'Other',
        title: null,
        body: 'apiKey: process.env.OPENAI_API_KEY',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless process.env.DB_PASSWORD reference',
        reasonCategory: 'Other',
        title: null,
        body: 'password: process.env.DB_PASSWORD',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless dotted config member access',
        reasonCategory: 'Other',
        title: null,
        body: 'const apiKey = config.openai.apiKey;',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless env template interpolation "${OPENAI_API_KEY}"',
        reasonCategory: 'Other',
        title: null,
        body: 'apiKey: "${OPENAI_API_KEY}"',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless import.meta.env reference',
        reasonCategory: 'Other',
        title: null,
        body: 'apiKey: import.meta.env.VITE_API_KEY',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless LLM parameter max_tokens: 128000',
        reasonCategory: 'Other',
        title: null,
        body: 'max_tokens: 128000',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless encoding description "access token is base64-encoded"',
        reasonCategory: 'Other',
        title: null,
        body: 'The access token is base64-encoded',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless hash description "password is SHA256 hashed"',
        reasonCategory: 'Other',
        title: null,
        body: 'The password is SHA256 hashed',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless preventive question "How do I avoid exposing API keys"',
        reasonCategory: 'Other',
        title: null,
        body: 'How do I avoid exposing API keys in the browser?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless preventive question "How can we prevent leaking secrets"',
        reasonCategory: 'Other',
        title: null,
        body: 'How can we prevent leaking secrets in CI?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless preventive guide "How to stop committing secrets"',
        reasonCategory: 'Other',
        title: null,
        body: 'How to stop committing secrets to git',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless security question "What is your threat model for SSO?"',
        reasonCategory: 'Other',
        title: null,
        body: 'What is your threat model for SSO?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless governance notice "Our anti-harassment policy is updated"',
        reasonCategory: 'Other',
        title: null,
        body: 'Our anti-harassment policy is updated',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Cycle 4 F-1 real leak reports with incidental preventive words (ReasonDetails & post body)
      {
        name: 'ReasonDetails: block user exposing customer credit card numbers',
        reasonCategory: 'Other',
        title: null,
        body: 'Normal post body',
        details: 'Please block this user, he is exposing customer credit card numbers',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'ReasonDetails: stop user leaking customer SSNs',
        reasonCategory: 'Other',
        title: null,
        body: 'Normal post body',
        details: 'Please stop this user, they are leaking customer SSNs',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'ReasonDetails: negated stop ("will not stop leaking customer credentials")',
        reasonCategory: 'Other',
        title: null,
        body: 'Normal post body',
        details: 'This member will not stop leaking customer credentials',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'ReasonDetails: colon clause boundary ("Mods never removed this: it exposes customer SSNs")',
        reasonCategory: 'Other',
        title: null,
        body: 'Normal post body',
        details: 'Mods never removed this: it exposes customer SSNs',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'ReasonDetails: comma clause boundary ("never have been posted, it exposes customer SSNs")',
        reasonCategory: 'Other',
        title: null,
        body: 'Normal post body',
        details: 'This should never have been posted, it exposes customer SSNs',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'ReasonDetails: "but" clause boundary ("do not know ... but it leaks our production credentials")',
        reasonCategory: 'Other',
        title: null,
        body: 'Normal post body',
        details: "I don't know who approved this but it leaks our production credentials",
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'Body: "Never mind, I pasted my API key above"',
        reasonCategory: 'Other',
        title: null,
        body: 'Never mind, I pasted my API key above',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: "Body: I don't know how but I leaked our production credentials",
        reasonCategory: 'Other',
        title: null,
        body: "I don't know how but I leaked our production credentials",
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'Body: "Without thinking I pasted my API keys here"',
        reasonCategory: 'Other',
        title: null,
        body: 'Without thinking I pasted my API keys here',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: "Body: Please don't share this thread, I exposed our database password",
        reasonCategory: 'Other',
        title: null,
        body: "Please don't share this thread, I exposed our database password",
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'Body: passive voice after prevent ("We could not prevent it and our API keys were leaked")',
        reasonCategory: 'Other',
        title: null,
        body: 'We could not prevent it and our API keys were leaked',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Cycle 4 F-3 residual code references, URLs, numeric tokens, and dotted passwords
      {
        name: 'harmless TypeScript non-null env assertion',
        reasonCategory: 'Other',
        title: null,
        body: 'const apiKey = process.env.OPENAI_API_KEY!;',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless helper function call getApiKey()',
        reasonCategory: 'Other',
        title: null,
        body: 'const apiKey = getApiKey();',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless localStorage.getItem call',
        reasonCategory: 'Other',
        title: null,
        body: 'const token = localStorage.getItem("token")',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless plural tokens numeric count',
        reasonCategory: 'Other',
        title: null,
        body: 'tokens: 128000',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'harmless password_reset_url without credentials',
        reasonCategory: 'Other',
        title: null,
        body: 'password_reset_url: https://example.com/reset',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'dotted password value Jason.Smith1',
        reasonCategory: 'Other',
        title: null,
        body: 'password: Jason.Smith1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'dotted password value config.Prod1',
        reasonCategory: 'Other',
        title: null,
        body: 'password: config.Prod1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Cycle 5 F-1 CLI flags, underscore/digit-leading keys, nested assignments, and multiline values
      {
        name: 'CLI flag --password=Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: 'mysql -u root --password=Sup3rSecret1 -h db.example.com',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'CLI flag --token=a8f3k29d0s1',
        reasonCategory: 'Other',
        title: null,
        body: 'deploy --token=a8f3k29d0s1 --env prod',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'underscore-prefixed _authToken=a8f3k29d0s1b7',
        reasonCategory: 'Other',
        title: null,
        body: '_authToken=a8f3k29d0s1b7',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'npmrc registry _authToken=a8f3k29d0s1b7',
        reasonCategory: 'Other',
        title: null,
        body: '//registry.npmjs.org/:_authToken=a8f3k29d0s1b7',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'double-underscore __password: Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: '__password: Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'digit-leading 2FA_SECRET=Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: '2FA_SECRET=Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'JVM property -DdbPassword=Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: '-DdbPassword=Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'URL query string api_key=a8f3k29d0s1b7',
        reasonCategory: 'Other',
        title: null,
        body: 'https://api.example.com/v1/users?api_key=a8f3k29d0s1b7',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'URL callback query access_token=a8f3k29d0s1b7',
        reasonCategory: 'Other',
        title: null,
        body: 'https://example.com/cb?access_token=a8f3k29d0s1b7',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'form-encoded user=bob&password=Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: 'user=bob&password=Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'JDBC URL with password query param',
        reasonCategory: 'Other',
        title: null,
        body: 'jdbc:mysql://h/db?user=sa&password=Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'PowerShell $env:API_KEY assignment',
        reasonCategory: 'Other',
        title: null,
        body: '$env:API_KEY="Sup3rSecret1"',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'systemd Environment=DB_PASSWORD=Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: 'Environment=DB_PASSWORD=Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'nested colon-then-equals login:password=Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: 'login:password=Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'multiline YAML password value on next line',
        reasonCategory: 'Other',
        title: null,
        body: 'password:\n  Sup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'multiline Markdown bold Password value on next line',
        reasonCategory: 'Other',
        title: null,
        body: '**Password:**\nSup3rSecret!',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Cycle 5 F-3 curly apostrophes & "not going to stop"
      {
        name: 'curly apostrophe negated stop: He won\u2019t stop leaking customer SSNs',
        reasonCategory: 'Other',
        title: null,
        body: 'He won\u2019t stop leaking customer SSNs',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'not going to stop leaking customer SSNs',
        reasonCategory: 'Other',
        title: null,
        body: 'This user is not going to stop leaking customer SSNs',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'curly apostrophe preventive warning: Don\u2019t paste your API keys here',
        reasonCategory: 'Other',
        title: null,
        body: 'Don\u2019t paste your API keys here',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Cycle 5 F-4 benign preventive security questions
      {
        name: 'preventive: How do I prevent my app from leaking API keys?',
        reasonCategory: 'Other',
        title: null,
        body: 'How do I prevent my app from leaking API keys?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'preventive reverse: How do we prevent API keys from being leaked?',
        reasonCategory: 'Other',
        title: null,
        body: 'How do we prevent API keys from being leaked?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'preventive: How do I block users from pasting credentials?',
        reasonCategory: 'Other',
        title: null,
        body: 'How do I block users from pasting credentials?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'preventive detection: How can we detect leaked credentials?',
        reasonCategory: 'Other',
        title: null,
        body: 'How can we detect leaked credentials?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'preventive tips: Tips to prevent accidental exposure of secrets',
        reasonCategory: 'Other',
        title: null,
        body: 'Tips to prevent accidental exposure of secrets',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Cycle 6 F-1 production-size bare RS256 & HS256 JWTs
      {
        name: 'bare production RS256 JWT (payload > 400 chars, 342-char signature)',
        reasonCategory: 'Other',
        title: null,
        body: `My login fails with eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6ImtleS0yMDI2In0.${'eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZS5jb20iLCJzdWIiOiJ1c2VyLTEyMyJ9'.repeat(7)}.${'A9bC8dE7fG6hI5jK4lM3nO2pQ1rS0tU9vW8xY7zA6bC5dE4fG3h'.repeat(7).slice(0, 342)}`,
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'bare HS256 JWT with payload > 256 chars',
        reasonCategory: 'Other',
        title: null,
        body: `Token dump: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${'eyJhdWQiOiJhcGkiLCJzY29wZSI6InJlYWQgd3JpdGUgYWRtaW4ifQ'.repeat(6)}.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c`,
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Cycle 6 F-2 negated reverse statements with determiners & "never going to stop"
      {
        name: 'negated reverse with determiner: We could not prevent our API keys from being leaked',
        reasonCategory: 'Other',
        title: null,
        body: 'We could not prevent our API keys from being leaked',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'negated reverse: We failed to prevent our API keys from being leaked',
        reasonCategory: 'Other',
        title: null,
        body: 'We failed to prevent our API keys from being leaked',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'negated reverse: They failed to stop customer SSNs from being leaked',
        reasonCategory: 'Other',
        title: null,
        body: 'They failed to stop customer SSNs from being leaked',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'negated reverse: Did not stop our API keys from being leaked',
        reasonCategory: 'Other',
        title: null,
        body: 'Did not stop our API keys from being leaked',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'negated forward: He is never going to stop leaking customer SSNs',
        reasonCategory: 'Other',
        title: null,
        body: 'He is never going to stop leaking customer SSNs',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'benign preventive reverse with determiner: How do we prevent our API keys from being leaked?',
        reasonCategory: 'Other',
        title: null,
        body: 'How do we prevent our API keys from being leaked?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Cycle 6 F-3 credential-named headings followed by prose (MUST stay low / needs_review)
      {
        name: 'heading followed by prose: API Keys:\n\nOpenAI and Azure',
        reasonCategory: 'Other',
        title: null,
        body: 'API Keys:\n\nOpenAI and Azure',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'heading followed by prose: Tokens:\n\nGPT-4o pricing',
        reasonCategory: 'Other',
        title: null,
        body: 'Tokens:\n\nGPT-4o pricing',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'heading followed by prose: Access tokens:\n\nJavaScript SDK setup',
        reasonCategory: 'Other',
        title: null,
        body: 'Access tokens:\n\nJavaScript SDK setup',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'markdown heading followed by prose: ## Secrets:\nGitHub Actions reads these',
        reasonCategory: 'Other',
        title: null,
        body: '## Secrets:\nGitHub Actions reads these',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Cycle 6 F-4 additional credential forms (space-separated CLI flag, =>, :=, passphrase, github_pat_)
      {
        name: 'space-separated CLI flag --password Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: 'mysql -u root --password Sup3rSecret1 -h db.example.com',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'hashrocket operator password => "Sup3rSecret1"',
        reasonCategory: 'Other',
        title: null,
        body: 'password => "Sup3rSecret1"',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'walrus/Go operator password := "Sup3rSecret1"',
        reasonCategory: 'Other',
        title: null,
        body: 'password := "Sup3rSecret1"',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'passphrase assignment passphrase: Sup3rSecret1',
        reasonCategory: 'Other',
        title: null,
        body: 'passphrase: Sup3rSecret1',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'fine-grained GitHub PAT github_pat_...',
        reasonCategory: 'Other',
        title: null,
        body: 'Using github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz123456 in CI',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      // Cycle 2 F-4 false alarms (MUST all stay low / needs_review)
      {
        name: 'benign SSH private key generation question',
        reasonCategory: 'Other',
        title: null,
        body: 'How do I generate a private key for SSH?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'benign PII storage architecture question',
        reasonCategory: 'Other',
        title: null,
        body: 'Where should we store PII?',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'benign API key rotation guide with "Here is"',
        reasonCategory: 'Other',
        title: null,
        body: 'Here is how to rotate API keys safely',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'benign post mentioning API tokens with "posted"',
        reasonCategory: 'Other',
        title: null,
        body: 'I posted a question about API tokens',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'benign login error "token: expired"',
        reasonCategory: 'Other',
        title: null,
        body: 'token: expired error on login',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      // Additional positive secret / PII shape & proximity disclosure cases
      {
        name: 'possessive disclosure "Here is my api_key and password" without details',
        reasonCategory: 'Other',
        title: 'Config help',
        body: 'Here is my api_key and password for staging.',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'possessive disclosure "I posted my API token"',
        reasonCategory: 'Other',
        title: null,
        body: 'I accidentally posted my API token in this thread',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'disclosure verb close to private key',
        reasonCategory: 'Other',
        title: null,
        body: 'Someone pasted a private key into the reply',
        expectedSeverity: 'critical',
        expectedAction: 'recommend_redaction',
      },
      {
        name: 'disclosure verb close to PII',
        reasonCategory: 'Other',
        title: null,
        body: 'This comment exposed customer PII from the export',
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
      // Additional negative / non-secret cases
      {
        name: 'redacted placeholder password assignment',
        reasonCategory: 'Other',
        title: 'Docs example',
        body: 'Set password: [REDACTED] in your local config',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'placeholder env var angle brackets',
        reasonCategory: 'Other',
        title: 'Setup docs',
        body: 'Set DB_PASSWORD=<your-password> in .env',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'benign prose "my password is expired"',
        reasonCategory: 'Other',
        title: null,
        body: 'Help, my password is expired and reset link failed',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'benign "contains" mention of secret keys',
        reasonCategory: 'Other',
        title: null,
        body: 'This guide contains best practices for secret keys and SSNs',
        expectedSeverity: 'low',
        expectedAction: 'needs_review',
      },
      {
        name: 'benign doc connection string with literal placeholder password',
        reasonCategory: 'Other',
        title: 'Local setup',
        body: 'Example: postgres://user:password@localhost/mydb',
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

  it('evaluates 100 KB adversarial bodies in linear time without ReDoS and still detects leaks at the tail', () => {
    const repeatedChunks = ['password_', 'token_a', 'secret_', 'pass_', 'a_pass_'] as const;
    for (const chunk of repeatedChunks) {
      const body = chunk.repeat(Math.ceil(100_000 / chunk.length)).slice(0, 100_000);
      const startMs = performance.now();
      const decision = EvaluateModerationEscalation({
        reasonCategory: 'Other',
        reasonDetails: null,
        postTitle: null,
        postBodyMarkdown: body,
        openFlagCount: 1,
        postStatus: 'Published',
      });
      const elapsedMs = performance.now() - startMs;
      assert.ok(elapsedMs < 500, `100 KB repeated "${chunk}" took ${elapsedMs.toFixed(1)}ms (expected < 500ms)`);
      assert.equal(decision.severity, 'low');
      assert.equal(decision.recommendedAction, 'needs_review');
    }

    // Must NOT truncate: a real leak appended at the end of a 100 KB body must still be caught
    const tailLeakBody = `${'password_'.repeat(11_200)}
DB_PASSWORD=Sup3rSecret!`;
    const startTailMs = performance.now();
    const tailDecision = EvaluateModerationEscalation({
      reasonCategory: 'Other',
      reasonDetails: null,
      postTitle: null,
      postBodyMarkdown: tailLeakBody,
      openFlagCount: 1,
      postStatus: 'Published',
    });
    const elapsedTailMs = performance.now() - startTailMs;
    assert.ok(elapsedTailMs < 500, `100 KB tail-leak body took ${elapsedTailMs.toFixed(1)}ms (expected < 500ms)`);
    assert.equal(tailDecision.severity, 'critical');
    assert.equal(tailDecision.recommendedAction, 'recommend_redaction');

    // Value normalization must also remain linear on 100 KB runs of trailing-delimiter characters
    const adversarialValueBodies = [
      `password=${'}'.repeat(100_000)}a`,
      `bearer ${'}'.repeat(100_000)}a`,
      'eyJ'.repeat(33_334).slice(0, 100_000),
      'eyJa.'.repeat(20_000),
      `eyJ${'a'.repeat(100_000)}`,
    ];
    for (const adversarialBody of adversarialValueBodies) {
      const startValMs = performance.now();
      EvaluateModerationEscalation({
        reasonCategory: 'Other',
        reasonDetails: null,
        postTitle: null,
        postBodyMarkdown: adversarialBody,
        openFlagCount: 1,
        postStatus: 'Published',
      });
      const elapsedValMs = performance.now() - startValMs;
      assert.ok(elapsedValMs < 500, `100 KB adversarial value body took ${elapsedValMs.toFixed(1)}ms (expected < 500ms)`);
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

  it('returns ERROR with zero Save() calls when the ForumPosts query fails', async () => {
    const action = new ModerationEscalationAction();
    const user = createUser('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', 'Moderator', 'mod@example.com');
    const postId = '77777777-7777-4777-8777-777777777777';
    let saveCalls = 0;
    let entityObjectCalls = 0;

    const runViewsMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (paramsList: RunViewParams[]): Promise<RunViewResult<Record<string, string | null>>[]> =>
        paramsList.map((params) => {
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
            return {
              Success: false,
              Results: [],
              RowCount: 0,
              TotalRowCount: 0,
              ExecutionTime: 1,
              ErrorMessage: 'Database connection timeout',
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
        return {
          async Save(): Promise<boolean> {
            saveCalls += 1;
            return true;
          },
        } as never;
      },
    );

    try {
      const params = new RunActionParams();
      params.ContextUser = user;
      params.Params = [
        { Name: 'PostID', Value: postId, Type: 'Input' },
        { Name: 'CreateFlag', Value: 'true', Type: 'Input' },
      ];
      const res = await action.Run(params);
      assert.equal(res.Success, false);
      assert.equal(res.ResultCode, 'ERROR');
      assert.match(res.Message ?? '', /Database connection timeout/);
      assert.equal(entityObjectCalls, 0);
      assert.equal(saveCalls, 0);
    } finally {
      runViewsMock.mock.restore();
      getEntityMock.mock.restore();
    }
  });

  it('returns ERROR with zero Save() calls when the ForumPostFlags query fails or is missing', async () => {
    const action = new ModerationEscalationAction();
    const user = createUser('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', 'Moderator', 'mod@example.com');
    const postId = '88888888-8888-4888-8888-888888888888';
    let saveCalls = 0;
    let entityObjectCalls = 0;

    const getEntityMock = mock.method(
      Metadata.prototype,
      'GetEntityObject',
      async () => {
        entityObjectCalls += 1;
        return {
          async Save(): Promise<boolean> {
            saveCalls += 1;
            return true;
          },
        } as never;
      },
    );

    const failedFlagsMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (paramsList: RunViewParams[]): Promise<RunViewResult<Record<string, string | null>>[]> =>
        paramsList.map((params) => {
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
            return {
              Success: true,
              Results: [
                {
                  ID: postId,
                  Title: 'Exposed credentials',
                  BodyMarkdown: 'DB_PASSWORD=Sup3rSecret!',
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
            Success: false,
            Results: [],
            RowCount: 0,
            TotalRowCount: 0,
            ExecutionTime: 1,
            ErrorMessage: 'RLS view evaluation error',
          };
        }),
    );

    try {
      const params = new RunActionParams();
      params.ContextUser = user;
      params.Params = [
        { Name: 'PostID', Value: postId, Type: 'Input' },
        { Name: 'CreateFlag', Value: 'true', Type: 'Input' },
      ];
      const res = await action.Run(params);
      assert.equal(res.Success, false);
      assert.equal(res.ResultCode, 'ERROR');
      assert.match(res.Message ?? '', /RLS view evaluation error/);
      assert.equal(entityObjectCalls, 0);
      assert.equal(saveCalls, 0);
    } finally {
      failedFlagsMock.mock.restore();
    }

    const missingFlagsMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (): Promise<RunViewResult<Record<string, string | null>>[]> => [
        {
          Success: true,
          Results: [
            {
              ID: postId,
              Title: 'Exposed credentials',
              BodyMarkdown: 'DB_PASSWORD=Sup3rSecret!',
              Status: 'Published',
            },
          ],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        },
      ],
    );

    try {
      const params = new RunActionParams();
      params.ContextUser = user;
      params.Params = [
        { Name: 'PostID', Value: postId, Type: 'Input' },
        { Name: 'CreateFlag', Value: 'true', Type: 'Input' },
      ];
      const res = await action.Run(params);
      assert.equal(res.Success, false);
      assert.equal(res.ResultCode, 'ERROR');
      assert.match(res.Message ?? '', /missing RunViews result/i);
      assert.equal(entityObjectCalls, 0);
      assert.equal(saveCalls, 0);
    } finally {
      missingFlagsMock.mock.restore();
      getEntityMock.mock.restore();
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
