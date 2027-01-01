import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { UserInfo, type IMetadataProvider, type RunViewParams, type RunViewResult } from '@memberjunction/core';
import { IsValidUUID, MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart, DiscoverCompiledWidgets } from '@memberjunction/ng-dashboard-viewer';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import { LoadBizAppsCommunityClient } from './lib/client-bootstrap.ts';
import {
  BuildValidatedUuidInClause,
  BuildWidgetExcerpt,
  COMMUNITY_APPLICATION_ID,
  COMMUNITY_WIDGET_CATALOG,
  COMMUNITY_WIDGET_CATEGORY,
  COMMUNITY_WIDGET_KEYS,
  COMMUNITY_WIDGET_NAMESPACE,
  COMMUNITY_WIDGET_VERSION,
  CanReadCommunityEntity,
  DescribeCommunityWidget,
  LoadAskFirstWidgetData,
  LoadCommunityDashboardWidgetParts,
  LoadCommunityDigestWidgetData,
  LoadCommunityPulseWidgetData,
  LoadIdeationWalletWidgetData,
  LoadKnowledgeStreamWidgetData,
  LoadLivingDocsWidgetData,
  LoadModerationQueueWidgetData,
  LoadQaCanonWidgetData,
} from './lib/widgets/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..', '..');
const APPLICATIONS_METADATA_PATH = join(REPO_ROOT, 'metadata', 'applications', '.applications.json');
const PUBLIC_API_PATH = join(HERE, 'public-api.ts');
const BOOTSTRAP_PATH = join(HERE, 'lib', 'client-bootstrap.ts');

const USER_ID = '10000000-0000-4000-8000-000000000001';
const SPACE_ID = '20000000-0000-4000-8000-000000000001';
const FORUM_ID = '30000000-0000-4000-8000-000000000001';
const CAMPAIGN_ID = '30000000-0000-4000-8000-000000000002';
const POST_ID_1 = '40000000-0000-4000-8000-000000000001';
const POST_ID_2 = '40000000-0000-4000-8000-000000000002';
const IDEA_ID_1 = '50000000-0000-4000-8000-000000000001';
const ARTIFACT_POST_ID = '60000000-0000-4000-8000-000000000001';
const INTERACTIVE_POST_ID = '60000000-0000-4000-8000-000000000002';
const FLAG_ID_1 = '70000000-0000-4000-8000-000000000001';
const ARTIFACT_ID = '80000000-0000-4000-8000-000000000001';

interface MetadataComponentRow {
  primaryKey: { ID: string };
  fields: {
    ApplicationID: string;
    Name: string;
    Namespace: string;
    Version: string;
    Title: string;
    Description: string;
    Type: string;
    Status: string;
    ApprovalStatus: string;
    ExecutionMode: string;
    DriverClass: string;
    Icon: string;
    Category: string;
    SupportedSurfaces: string;
    Specification: {
      name: string;
      namespace: string;
      version: string;
      title: string;
      description: string;
      type: string;
      driverClass: string;
      defaultColSpan: number;
      supportedSurfaces: string[];
    };
  };
}

interface MockRunViewsResultMap {
  [entityName: string]: object[] | Error;
}

function createMockProvider(
  dataByEntity: MockRunViewsResultMap,
  permissionsByEntity: Record<string, boolean> = {},
): { provider: IMetadataProvider; calls: RunViewParams[] } {
  const user = new UserInfo(undefined, { ID: USER_ID, Name: 'Community Tester' });
  const calls: RunViewParams[] = [];

  const provider = {
    CurrentUser: user,
    EntityByName: (name: string) => ({
      Name: name,
      GetUserPermisions: () => ({ CanRead: permissionsByEntity[name] ?? true }),
    }),
    RunViews: async (params: RunViewParams[]): Promise<RunViewResult<object>[]> => {
      calls.push(...params);
      return params.map((q) => {
        const entry = dataByEntity[q.EntityName];
        if (entry instanceof Error) {
          return {
            Success: false,
            Results: [],
            ErrorMessage: entry.message,
          } as RunViewResult<object>;
        }
        return {
          Success: true,
          Results: entry ?? [],
        } as RunViewResult<object>;
      });
    },
    RunView: async (q: RunViewParams): Promise<RunViewResult<object>> => {
      calls.push(q);
      const entry = dataByEntity[q.EntityName];
      if (entry instanceof Error) {
        return {
          Success: false,
          Results: [],
          ErrorMessage: entry.message,
        } as RunViewResult<object>;
      }
      return {
        Success: true,
        Results: entry ?? [],
      } as RunViewResult<object>;
    },
  } as IMetadataProvider;

  return { provider, calls };
}

describe('BizApps Community dashboard widgets — metadata & discovery parity', () => {
  it('defines 8 unique compiled widgets matching metadata/applications/.applications.json exactly', () => {
    const apps = JSON.parse(readFileSync(APPLICATIONS_METADATA_PATH, 'utf8')) as Array<{
      primaryKey: { ID: string };
      relatedEntities?: { 'MJ: Components'?: MetadataComponentRow[] };
    }>;
    assert.equal(apps.length, 1);
    assert.equal(apps[0].primaryKey.ID, COMMUNITY_APPLICATION_ID);

    const components = apps[0].relatedEntities?.['MJ: Components'] ?? [];
    assert.equal(components.length, 8);
    assert.equal(COMMUNITY_WIDGET_CATALOG.length, 8);

    const seenIds = new Set<string>();
    const seenDrivers = new Set<string>();
    for (const entry of COMMUNITY_WIDGET_CATALOG) {
      assert.equal(IsValidUUID(entry.componentId), true, `Invalid UUID for ${entry.key}`);
      assert.equal(seenIds.has(entry.componentId), false, `Duplicate PK ${entry.componentId}`);
      seenIds.add(entry.componentId);
      assert.equal(seenDrivers.has(entry.key), false, `Duplicate DriverClass ${entry.key}`);
      seenDrivers.add(entry.key);

      const row = components.find((c) => c.fields.DriverClass === entry.key);
      assert.ok(row, `Missing MJ: Components row for ${entry.key}`);
      assert.equal(row.primaryKey.ID, entry.componentId);
      assert.equal(row.fields.ApplicationID, '@parent:ID');
      assert.equal(row.fields.Name, entry.name);
      assert.equal(row.fields.Namespace, COMMUNITY_WIDGET_NAMESPACE);
      assert.equal(row.fields.Version, COMMUNITY_WIDGET_VERSION);
      assert.equal(row.fields.Title, entry.title);
      assert.equal(row.fields.Description, entry.description);
      assert.equal(row.fields.Type, 'Widget');
      assert.equal(row.fields.Status, 'Published');
      assert.equal(row.fields.ApprovalStatus, 'Approved');
      assert.equal(row.fields.ExecutionMode, 'Compiled');
      assert.equal(row.fields.Icon, entry.icon);
      assert.equal(row.fields.Category, COMMUNITY_WIDGET_CATEGORY);
      assert.equal(row.fields.SupportedSurfaces, entry.supportedSurfaces.join(','));
      assert.deepEqual(row.fields.Specification, {
        name: entry.name,
        namespace: COMMUNITY_WIDGET_NAMESPACE,
        version: COMMUNITY_WIDGET_VERSION,
        title: entry.title,
        description: entry.description,
        type: 'widget',
        driverClass: entry.key,
        defaultColSpan: entry.colSpan,
        supportedSurfaces: [...entry.supportedSurfaces],
      });

      const discovery = DescribeCommunityWidget(entry.key);
      assert.equal(discovery.Kind, 'compiled-angular');
      assert.equal(discovery.CompiledWidgetClassName, entry.key);
      assert.equal(discovery.ApplicationID, COMMUNITY_APPLICATION_ID);
      assert.equal(discovery.DefaultColSpan, entry.colSpan);
      assert.equal(discovery.DefaultRowSpan, entry.rowSpan);
      assert.equal(discovery.DefaultSizeClass, entry.sizeClass);
      assert.deepEqual(discovery.SupportedSurfaces, entry.supportedSurfaces);
    }
  });

  it('registers all 8 compiled widgets in MJGlobal ClassFactory via retention helper and client bootstrap', () => {
    const publicApi = readFileSync(PUBLIC_API_PATH, 'utf8');
    assert.match(publicApi, /export \* from '\.\/lib\/widgets\/index\.ts';/);

    const bootstrap = readFileSync(BOOTSTRAP_PATH, 'utf8');
    assert.match(bootstrap, /LoadCommunityDashboardWidgetParts\(\);/);

    LoadCommunityDashboardWidgetParts();
    LoadBizAppsCommunityClient();

    const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
    for (const key of Object.values(COMMUNITY_WIDGET_KEYS)) {
      const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseDashboardPart, key);
      assert.ok(reg, `Missing ClassFactory registration for ${key}`);
      const meta = discovered.find((d) => d.CompiledWidgetClassName === key);
      assert.ok(meta, `DiscoverCompiledWidgets omitted ${key}`);
      assert.equal(meta.Kind, 'compiled-angular');
      assert.equal(meta.ApplicationID, COMMUNITY_APPLICATION_ID);
    }
  });
});

describe('BizApps Community dashboard widgets — helpers and data loaders', () => {
  it('validates UUID clauses, strips Markdown excerpts, and respects entity read permissions', () => {
    assert.equal(
      BuildValidatedUuidInClause([FORUM_ID, FORUM_ID, CAMPAIGN_ID], 'forumId'),
      `'${FORUM_ID}','${CAMPAIGN_ID}'`,
    );
    assert.throws(() => BuildValidatedUuidInClause(["bad'; DROP TABLE Forum;--"], 'forumId'));

    const excerpt = BuildWidgetExcerpt('### Heading\nUse **strict** types everywhere.', 80);
    assert.equal(excerpt.includes('###'), false);
    assert.equal(excerpt.includes('**'), false);
    assert.match(excerpt, /strict/);

    const { provider } = createMockProvider({}, { [COMMUNITY_ENTITY_NAMES.ForumPostFlags]: false });
    const user = new UserInfo(undefined, { ID: USER_ID });
    assert.equal(CanReadCommunityEntity(provider, COMMUNITY_ENTITY_NAMES.ForumPostFlags, user), false);
    assert.equal(CanReadCommunityEntity(provider, COMMUNITY_ENTITY_NAMES.ForumPosts, user), true);
  });

  it('loads Ask-First, Knowledge Stream, and Community Digest data using batched simple queries', async () => {
    const { provider, calls } = createMockProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: [{ ID: FORUM_ID, SpaceID: SPACE_ID, Name: 'General Q&A', Status: 'Active' }],
      [COMMUNITY_ENTITY_NAMES.ForumPosts]: [
        {
          ID: POST_ID_1,
          ForumID: FORUM_ID,
          Title: 'API Key Rotation Guide',
          BodyMarkdown: '**Rotate** keys without downtime.',
          SummaryMarkdown: null,
          Status: 'Answered',
          ReplyCount: 3,
          ReactionScore: 14,
          ViewCount: 42,
          IsPinned: true,
          IsFeatured: true,
          LastActivityAt: '2026-12-10T10:00:00.000Z',
          RootPostID: null,
        },
      ],
      [COMMUNITY_ENTITY_NAMES.CommunitySpaces]: [
        { ID: SPACE_ID, Slug: 'product-commons', DefaultDigestCadence: 'Weekly Digest', AskFirstEnabled: true },
      ],
      [COMMUNITY_ENTITY_NAMES.CommunityMemberProfiles]: [
        { ID: POST_ID_2, SpaceID: SPACE_ID, DigestCadence: 'Daily Digest' },
      ],
    });

    const askFirst = await LoadAskFirstWidgetData(provider);
    assert.deepEqual(askFirst.allowedForumIDs, [FORUM_ID]);
    assert.equal(askFirst.candidateItems.length, 1);
    assert.equal(askFirst.candidateItems[0].title, 'API Key Rotation Guide');

    const stream = await LoadKnowledgeStreamWidgetData(provider, undefined, { maxItems: 5 });
    assert.equal(stream.totalAccessibleForums, 1);
    assert.equal(stream.items.length, 1);
    assert.equal(stream.items[0].forumName, 'General Q&A');
    assert.equal(stream.items[0].isPinned, true);

    const digest = await LoadCommunityDigestWidgetData(provider);
    assert.equal(digest.spaceName, 'product-commons');
    assert.equal(digest.digestCadence, 'Daily Digest');
    assert.equal(digest.highlights.length, 1);
    assert.ok(calls.every((c) => c.ResultType === 'simple'));
  });

  it('loads Q&A Canon stats, Ideation Wallet summary, and Living Docs cleanly', async () => {
    const { provider } = createMockProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: [
        { ID: FORUM_ID, SpaceID: SPACE_ID, Name: 'Q&A Forum', Status: 'Active' },
        { ID: CAMPAIGN_ID, SpaceID: SPACE_ID, Name: 'Roadmap 2027', Status: 'Active' },
      ],
      [COMMUNITY_ENTITY_NAMES.ForumPosts]: [
        { ID: POST_ID_1, ForumID: FORUM_ID, Title: 'How to configure OAuth?', BodyMarkdown: 'Question body', Status: 'Published' },
        { ID: POST_ID_2, ForumID: FORUM_ID, Title: 'Use PKCE', BodyMarkdown: 'Answer body', Status: 'Published' },
        { ID: IDEA_ID_1, ForumID: CAMPAIGN_ID, Title: 'Offline Mode', BodyMarkdown: 'Sync locally', Status: 'Published' },
        { ID: ARTIFACT_POST_ID, ForumID: FORUM_ID, Title: 'Onboarding Playbook', BodyMarkdown: 'Step-by-step guide', Status: 'Published' },
        { ID: INTERACTIVE_POST_ID, ForumID: FORUM_ID, Title: 'SLA Quiz', BodyMarkdown: 'Test knowledge', Status: 'Published' },
      ],
      [COMMUNITY_ENTITY_NAMES.ForumAnswerPosts]: [
        {
          ID: POST_ID_2,
          QuestionPostID: POST_ID_1,
          IsAcceptedByAuthor: true,
          IsVerifiedByModerator: false,
          AIEpistemicStatus: 'Canon Verified',
          AIConfidenceScore: 0.92,
        },
      ],
      [COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns]: [
        { ID: CAMPAIGN_ID, DefaultBudgetPoints: 100, AllocationMode: 'Quadratic', MaxPointsPerIdea: 64 },
      ],
      [COMMUNITY_ENTITY_NAMES.ForumIdeaPosts]: [
        { ID: IDEA_ID_1, IdeaStatus: 'Under Consideration', TotalPointsAllocated: 25, EffectiveQuadraticVotes: 5, UniqueBackerCount: 1 },
      ],
      [COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations]: [
        { ID: POST_ID_2, IdeaPostID: IDEA_ID_1, PointsAllocated: 16, QuadraticVotes: 4 },
      ],
      [COMMUNITY_ENTITY_NAMES.ForumArtifactPosts]: [
        { ID: ARTIFACT_POST_ID, ArtifactID: ARTIFACT_ID, PinnedArtifactVersionID: null, ArtifactModality: 'Document', CollaborationMode: 'Suggest' },
      ],
      [COMMUNITY_ENTITY_NAMES.ForumInteractivePosts]: [
        { ID: INTERACTIVE_POST_ID, ComponentArtifactID: ARTIFACT_ID, PinnedArtifactVersionID: null, ExperienceKind: 'Quiz', PlayCount: 19 },
      ],
    });

    const qa = await LoadQaCanonWidgetData(provider);
    assert.equal(qa.items.length, 1);
    assert.equal(qa.stats.canonVerifiedCount, 1);
    assert.equal(qa.stats.acceptedCount, 1);
    assert.equal(qa.stats.averageConfidencePct, 92);

    const wallet = await LoadIdeationWalletWidgetData(provider);
    assert.equal(wallet.campaigns.length, 1);
    assert.equal(wallet.activeCampaign?.name, 'Roadmap 2027');
    assert.equal(wallet.summary.budgetPoints, 100);
    assert.equal(wallet.summary.spentPoints, 16);
    assert.equal(wallet.summary.remainingPoints, 84);
    assert.equal(wallet.ideas[0].myPointsAllocated, 16);

    const docs = await LoadLivingDocsWidgetData(provider);
    assert.equal(docs.items.length, 2);
    assert.equal(docs.items[0].postTypeCode, 'collaborative-doc');
    assert.equal(docs.items[1].postTypeCode, 'interactive-experience');
    assert.equal(docs.items[1].playCount, 19);
  });

  it('gates Moderation Queue and Community Pulse flag counts on ForumPostFlags CanRead permission', async () => {
    const baseData: MockRunViewsResultMap = {
      [COMMUNITY_ENTITY_NAMES.Forums]: [{ ID: FORUM_ID, SpaceID: SPACE_ID, Name: 'Ops', Status: 'Active' }],
      [COMMUNITY_ENTITY_NAMES.ForumPosts]: [{ ID: POST_ID_1, ForumID: FORUM_ID, Title: 'Incident Retro' }],
      [COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns]: [],
      [COMMUNITY_ENTITY_NAMES.ForumQuestionPosts]: [{ ID: POST_ID_1, AcceptedAnswerPostID: null }],
      [COMMUNITY_ENTITY_NAMES.ForumPostFlags]: [
        {
          ID: FLAG_ID_1,
          PostID: POST_ID_1,
          ReasonCategory: 'Outdated Advice',
          ReasonDetails: 'Version changed',
          Status: 'Open',
          __mj_CreatedAt: '2026-12-12T08:00:00.000Z',
        },
      ],
    };

    const restricted = createMockProvider(baseData, { [COMMUNITY_ENTITY_NAMES.ForumPostFlags]: false });
    const restrictedMod = await LoadModerationQueueWidgetData(restricted.provider);
    assert.equal(restrictedMod.canModerate, false);
    assert.equal(restrictedMod.items.length, 0);
    assert.equal(
      restricted.calls.some((c) => c.EntityName === COMMUNITY_ENTITY_NAMES.ForumPostFlags),
      false,
    );

    const restrictedPulse = await LoadCommunityPulseWidgetData(restricted.provider);
    assert.equal(restrictedPulse.activeForumCount, 1);
    assert.equal(restrictedPulse.publishedPostCount, 1);
    assert.equal(restrictedPulse.unansweredQuestionCount, 1);
    assert.equal(restrictedPulse.openFlagCount, null);

    const moderator = createMockProvider(baseData, { [COMMUNITY_ENTITY_NAMES.ForumPostFlags]: true });
    const modQueue = await LoadModerationQueueWidgetData(moderator.provider);
    assert.equal(modQueue.canModerate, true);
    assert.equal(modQueue.items.length, 1);
    assert.equal(modQueue.items[0].postTitle, 'Incident Retro');
    assert.equal(modQueue.items[0].reasonCategory, 'Outdated Advice');

    const modPulse = await LoadCommunityPulseWidgetData(moderator.provider);
    assert.equal(modPulse.openFlagCount, 1);
  });

  it('surfaces RunView failures explicitly instead of silently returning empty state', async () => {
    const { provider } = createMockProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: new Error('Database unavailable'),
    });
    await assert.rejects(() => LoadKnowledgeStreamWidgetData(provider), /Database unavailable/);
  });
});
