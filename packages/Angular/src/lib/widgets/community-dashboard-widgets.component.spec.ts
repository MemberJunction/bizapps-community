// @vitest-environment jsdom
import '@angular/compiler';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { Metadata, UserInfo, type IMetadataProvider, type RunViewParams, type RunViewResult } from '@memberjunction/core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  AskFirstDeflectionDashboardWidgetComponent,
  CommunityDigestDashboardWidgetComponent,
  CommunityPulseDashboardWidgetComponent,
  IdeationWalletDashboardWidgetComponent,
  KnowledgeStreamDashboardWidgetComponent,
  LivingDocsDashboardWidgetComponent,
  ModerationQueueDashboardWidgetComponent,
  QaCanonDashboardWidgetComponent,
} from './community-dashboard-widgets.component.ts';

const USER_ID = '10000000-0000-4000-8000-000000000001';
const SPACE_ID = '20000000-0000-4000-8000-000000000001';
const FORUM_ID = '30000000-0000-4000-8000-000000000001';
const POST_ID = '40000000-0000-4000-8000-000000000001';
const ANSWER_ID = '40000000-0000-4000-8000-000000000002';
const FLAG_ID = '50000000-0000-4000-8000-000000000001';
const ARTIFACT_ID = '60000000-0000-4000-8000-000000000001';

beforeAll(() => {
  try {
    getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  } catch {
    // Environment already initialized
  }
});

afterEach(() => {
  TestBed.resetTestingModule();
  document.body.innerHTML = '';
});

function createRenderProvider(): IMetadataProvider {
  const user = new UserInfo(undefined, { ID: USER_ID, Name: 'Renderer User' });
  const fixtures: Record<string, object[]> = {
    [COMMUNITY_ENTITY_NAMES.Forums]: [{ ID: FORUM_ID, SpaceID: SPACE_ID, Name: 'General Guild', Status: 'Active' }],
    [COMMUNITY_ENTITY_NAMES.ForumPosts]: [
      {
        ID: POST_ID,
        ForumID: FORUM_ID,
        Title: 'Zero-Downtime Rollout Pattern',
        BodyMarkdown: 'Use additive **migrations** first.',
        SummaryMarkdown: null,
        Status: 'Published',
        ReplyCount: 4,
        ReactionScore: 12,
        ViewCount: 50,
        IsPinned: true,
        IsFeatured: true,
        LastActivityAt: '2026-12-11T12:00:00.000Z',
        RootPostID: null,
      },
      {
        ID: ANSWER_ID,
        ForumID: FORUM_ID,
        Title: 'Verified Answer',
        BodyMarkdown: 'Always validate dual-dialect parity.',
        Status: 'Published',
      },
    ],
    [COMMUNITY_ENTITY_NAMES.ForumAnswerPosts]: [
      {
        ID: ANSWER_ID,
        QuestionPostID: POST_ID,
        IsAcceptedByAuthor: true,
        IsVerifiedByModerator: false,
        AIEpistemicStatus: 'Canon Verified',
        AIConfidenceScore: 0.95,
      },
    ],
    [COMMUNITY_ENTITY_NAMES.ForumQuestionPosts]: [{ ID: POST_ID, AcceptedAnswerPostID: null }],
    [COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns]: [
      { ID: FORUM_ID, DefaultBudgetPoints: 100, AllocationMode: 'Quadratic', MaxPointsPerIdea: 50 },
    ],
    [COMMUNITY_ENTITY_NAMES.ForumIdeaPosts]: [
      { ID: POST_ID, IdeaStatus: 'Planned', TotalPointsAllocated: 25, EffectiveQuadraticVotes: 5, UniqueBackerCount: 2 },
    ],
    [COMMUNITY_ENTITY_NAMES.ForumIdeaAllocations]: [
      { ID: ANSWER_ID, IdeaPostID: POST_ID, PointsAllocated: 16, QuadraticVotes: 4 },
    ],
    [COMMUNITY_ENTITY_NAMES.ForumArtifactPosts]: [
      { ID: POST_ID, ArtifactID: ARTIFACT_ID, PinnedArtifactVersionID: null, ArtifactModality: 'Document', CollaborationMode: 'Suggest' },
    ],
    [COMMUNITY_ENTITY_NAMES.ForumInteractivePosts]: [],
    [COMMUNITY_ENTITY_NAMES.CommunitySpaces]: [
      { ID: SPACE_ID, Slug: 'commons', DefaultDigestCadence: 'Weekly Digest', AskFirstEnabled: true },
    ],
    [COMMUNITY_ENTITY_NAMES.CommunityMemberProfiles]: [
      { ID: ANSWER_ID, SpaceID: SPACE_ID, DigestCadence: 'Weekly Digest' },
    ],
    [COMMUNITY_ENTITY_NAMES.ForumPostFlags]: [
      {
        ID: FLAG_ID,
        PostID: POST_ID,
        ReasonCategory: 'Outdated Advice',
        ReasonDetails: 'Review after v7 release.',
        Status: 'Open',
        __mj_CreatedAt: '2026-12-12T10:00:00.000Z',
      },
    ],
  };

  return {
    CurrentUser: user,
    EntityByName: (name: string) => ({
      Name: name,
      GetUserPermisions: () => ({ CanRead: true }),
    }),
    RunViews: async (params: RunViewParams[]): Promise<RunViewResult<object>[]> =>
      params.map((q) => ({ Success: true, Results: fixtures[q.EntityName] ?? [] }) as RunViewResult<object>),
    RunView: async (q: RunViewParams): Promise<RunViewResult<object>> =>
      ({ Success: true, Results: fixtures[q.EntityName] ?? [] }) as RunViewResult<object>,
  } as IMetadataProvider;
}

describe('Community compiled dashboard widgets — DOM rendering', () => {
  it('renders all 8 compiled dashboard widget components with live mock provider data', async () => {
    const provider = createRenderProvider();
    Metadata.Provider = provider;

    const widgetAssertions: Array<{
      component:
        | typeof AskFirstDeflectionDashboardWidgetComponent
        | typeof KnowledgeStreamDashboardWidgetComponent
        | typeof QaCanonDashboardWidgetComponent
        | typeof IdeationWalletDashboardWidgetComponent
        | typeof LivingDocsDashboardWidgetComponent
        | typeof CommunityDigestDashboardWidgetComponent
        | typeof CommunityPulseDashboardWidgetComponent
        | typeof ModerationQueueDashboardWidgetComponent;
      expectedText: string;
    }> = [
      { component: AskFirstDeflectionDashboardWidgetComponent, expectedText: '1 accessible forum' },
      { component: KnowledgeStreamDashboardWidgetComponent, expectedText: 'Zero-Downtime Rollout Pattern' },
      { component: QaCanonDashboardWidgetComponent, expectedText: 'Canon Verified' },
      { component: IdeationWalletDashboardWidgetComponent, expectedText: '84' },
      { component: LivingDocsDashboardWidgetComponent, expectedText: 'Zero-Downtime Rollout Pattern' },
      { component: CommunityDigestDashboardWidgetComponent, expectedText: 'Weekly Digest' },
      { component: CommunityPulseDashboardWidgetComponent, expectedText: 'Active Forums' },
      { component: ModerationQueueDashboardWidgetComponent, expectedText: 'Outdated Advice' },
    ];

    for (const item of widgetAssertions) {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [item.component],
        providers: [provideZonelessChangeDetection()],
      }).compileComponents();

      const fixture = TestBed.createComponent(item.component);
      fixture.componentInstance.Provider = provider;
      fixture.detectChanges();
      await fixture.componentInstance.loadContent();
      fixture.detectChanges();

      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain(item.expectedText);
      expect(text).not.toContain('NaN');
    }
  });
});
