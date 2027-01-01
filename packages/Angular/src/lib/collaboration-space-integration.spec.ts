import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { EMPTY } from 'rxjs';
import { DOCUMENT } from '@angular/common';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Metadata, RunView, UserInfo, type RunViewParams } from '@memberjunction/core';
import { NavigationService } from '@memberjunction/ng-shared';
import { CommunityEngineBase } from '@mj-biz-apps/community-engine-base';
import { CommunityHubResource } from './community-hub-resource.component.ts';
import {
  BaseSpaceOverviewCard,
  BaseSpaceTab,
  assembleSpaceContributions,
  type SpaceHeaderChipDescriptor,
  type SpaceOverviewCardDescriptor,
  type SpaceTabDescriptor,
  type SpaceUIContext,
} from '@mj-biz-apps/collaboration-ng-widgets';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  CanViewerReadCommunityEntity,
  CommunityCollaborationSpaceUIDriver,
  CommunityOverviewHighlightsCardComponent,
  NormalizeCommunitySpaceContext,
  ReadCommunityRulesExtension,
  ResolveCommunitySpaceHeaderChips,
  ResolveCommunitySpaceOverviewCards,
  ResolveCommunitySpaceTabs,
  type EntityPermissionLookupProvider,
} from './collaboration-space-integration.ts';

const SPACE_A_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_B_ID = '22222222-2222-4222-8222-222222222222';
const FORUM_1_ID = '33333333-3333-4333-8333-333333333333';
const FORUM_2_ID = '55555555-5555-4555-8555-555555555555';
const POST_1_ID = '44444444-4444-4444-8444-444444444444';

function makeUser(id = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'): UserInfo {
  const user = new UserInfo();
  user.ID = id;
  user.Name = 'Test Member';
  user.Email = 'member@example.com';
  return user;
}

function makePermissionProvider(map: Record<string, boolean>): EntityPermissionLookupProvider {
  return {
    EntityByName(name: string) {
      if (!(name in map)) {
        return undefined;
      }
      return {
        GetUserPermisions() {
          return { CanRead: map[name] };
        },
      };
    },
  };
}

const NATIVE_TABS: SpaceTabDescriptor[] = [
  { key: 'overview', label: 'Overview', sortKey: 10 },
  { key: 'library', label: 'Files', sortKey: 20 },
  { key: 'work', label: 'Work', sortKey: 30 },
  { key: 'chat', label: 'Chat', sortKey: 40 },
  { key: 'people', label: 'People', sortKey: 50 },
  { key: 'settings', label: 'Settings', sortKey: 60 },
];

const NATIVE_CARDS: SpaceOverviewCardDescriptor[] = [
  { key: 'about', title: 'About', sortKey: 10, side: 'Shared' },
];

const NATIVE_CHIPS: SpaceHeaderChipDescriptor[] = [
  { key: 'band', label: 'Shared', variant: 'plain', sortKey: 10 },
];

describe('Collaboration Space Integration Hardening', () => {
  it('safely reads partial or malformed Collaboration rules metadata without throwing', () => {
    expect(ReadCommunityRulesExtension(undefined)).toEqual({});
    expect(ReadCommunityRulesExtension(null)).toEqual({});
    expect(ReadCommunityRulesExtension({ spaceTypeCode: 'community' })).toEqual({});
    expect(
      ReadCommunityRulesExtension({
        spaceTypeCode: 'community',
        rules: {
          Extensions: { community: 'not-an-object' },
        } as SpaceUIContext['rules'],
      }),
    ).toEqual({});

    const parsed = ReadCommunityRulesExtension({
      spaceTypeCode: 'community',
      rules: {
        Extensions: {
          community: {
            AskFirstEnabled: false,
            DefaultDigestCadence: '  Weekly Digest  ',
            QaCanonEnabled: true,
            IdeationEnabled: false,
            PlaybooksEnabled: true,
          },
        },
      } as SpaceUIContext['rules'],
    });
    expect(parsed).toEqual({
      AskFirstEnabled: false,
      DefaultDigestCadence: 'Weekly Digest',
      QaCanonEnabled: true,
      IdeationEnabled: false,
      PlaybooksEnabled: true,
    });
  });

  it('normalizes SpaceID and ForumID context and returns explicit empty, invalid, and unauthorized states', () => {
    expect(NormalizeCommunitySpaceContext({ spaceId: '', hasViewer: true }).state).toBe('empty');
    expect(NormalizeCommunitySpaceContext({ spaceId: 'bad-id', hasViewer: true }).state).toBe('invalid-space');
    expect(NormalizeCommunitySpaceContext({ spaceId: SPACE_A_ID, hasViewer: false }).state).toBe('unauthorized');

    const ready = NormalizeCommunitySpaceContext({
      spaceId: ` ${SPACE_A_ID} `,
      forumId: ` ${FORUM_1_ID} `,
      spaceTypeCode: 'Community',
      hasViewer: true,
    });
    expect(ready.state).toBe('ready');
    expect(ready.spaceId).toBe(SPACE_A_ID);
    expect(ready.forumId).toBe(FORUM_1_ID);
    expect(ready.spaceTypeCode).toBe('community');
    expect(ready.isValidSpaceId).toBe(true);
    expect(ready.isValidForumId).toBe(true);

    const badForum = NormalizeCommunitySpaceContext({
      spaceId: SPACE_A_ID,
      forumId: 'not-a-uuid',
      hasViewer: true,
    });
    expect(badForum.state).toBe('ready');
    expect(badForum.forumId).toBeNull();
    expect(badForum.isValidForumId).toBe(false);
  });

  it('gates tab and overview card visibility by entity read permission while falling back gracefully on partial metadata', () => {
    const user = makeUser();

    // Explicitly unauthenticated viewer fails closed
    expect(CanViewerReadCommunityEntity({ viewer: null }, COMMUNITY_ENTITY_NAMES.Forums)).toBe(false);
    expect(ResolveCommunitySpaceTabs({ viewer: null }, NATIVE_TABS).map((t) => t.key)).toEqual(
      NATIVE_TABS.map((t) => t.key),
    );
    expect(ResolveCommunitySpaceOverviewCards({ viewer: null }, NATIVE_CARDS)).toEqual(NATIVE_CARDS);

    // Partial metadata (entity not registered yet) allows graceful fallback
    const emptyProvider = makePermissionProvider({});
    expect(
      CanViewerReadCommunityEntity({ viewer: user }, COMMUNITY_ENTITY_NAMES.Forums, emptyProvider),
    ).toBe(true);

    // Loaded entity metadata returning null or undefined permissions fails closed (denied)
    const nullPermsProvider: EntityPermissionLookupProvider = {
      EntityByName(name: string) {
        if (name === COMMUNITY_ENTITY_NAMES.Forums) {
          return { GetUserPermisions: () => null };
        }
        if (name === COMMUNITY_ENTITY_NAMES.ForumAnswerPosts) {
          return { GetUserPermisions: () => undefined };
        }
        return undefined;
      },
    };
    expect(
      CanViewerReadCommunityEntity({ viewer: user }, COMMUNITY_ENTITY_NAMES.Forums, nullPermsProvider),
    ).toBe(false);
    expect(
      CanViewerReadCommunityEntity({ viewer: user }, COMMUNITY_ENTITY_NAMES.ForumAnswerPosts, nullPermsProvider),
    ).toBe(false);
    expect(
      ResolveCommunitySpaceTabs({ viewer: user }, NATIVE_TABS, nullPermsProvider).map((t) => t.key),
    ).toEqual(NATIVE_TABS.map((t) => t.key));
    expect(
      ResolveCommunitySpaceOverviewCards({ viewer: user }, NATIVE_CARDS, nullPermsProvider),
    ).toEqual(NATIVE_CARDS);

    // Denied Forums hides all Community tabs & highlights card
    const deniedForums = makePermissionProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: false,
    });
    expect(ResolveCommunitySpaceTabs({ viewer: user }, NATIVE_TABS, deniedForums).map((t) => t.key)).toEqual(
      NATIVE_TABS.map((t) => t.key),
    );
    expect(ResolveCommunitySpaceOverviewCards({ viewer: user }, NATIVE_CARDS, deniedForums)).toEqual(
      NATIVE_CARDS,
    );

    // Partial entity permissions hide only the denied sub-surface tab
    const partialPerms = makePermissionProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: true,
      [COMMUNITY_ENTITY_NAMES.ForumAnswerPosts]: true,
      [COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns]: false,
      [COMMUNITY_ENTITY_NAMES.ForumArtifactPosts]: false,
    });
    const resolvedTabs = ResolveCommunitySpaceTabs({ viewer: user }, NATIVE_TABS, partialPerms);
    expect(resolvedTabs.map((t) => t.key)).toEqual([
      'overview',
      'forums',
      'qa-canon',
      'library',
      'work',
      'chat',
      'people',
      'settings',
    ]);

    // Feature flag override suppresses Q&A Canon cleanly
    const flaggedCtx: Partial<SpaceUIContext> = {
      viewer: user,
      rules: {
        Extensions: { community: { QaCanonEnabled: false } },
      } as SpaceUIContext['rules'],
    };
    const flaggedTabs = ResolveCommunitySpaceTabs(flaggedCtx, NATIVE_TABS, partialPerms);
    expect(flaggedTabs.map((t) => t.key)).toEqual([
      'overview',
      'forums',
      'library',
      'work',
      'chat',
      'people',
      'settings',
    ]);
  });

  it('deduplicates header chips and honors AskFirstEnabled and DefaultDigestCadence cleanly', () => {
    const chips = ResolveCommunitySpaceHeaderChips(
      {
        spaceTypeCode: 'community',
        rules: {
          Extensions: {
            community: {
              AskFirstEnabled: false,
              DefaultDigestCadence: 'Weekly Digest',
            },
          },
        } as SpaceUIContext['rules'],
      },
      [...NATIVE_CHIPS, { key: 'community-commons', label: 'Override Me', sortKey: 5 }],
    );

    const commonsChips = chips.filter((c) => c.key === 'community-commons');
    expect(commonsChips.length).toBe(1);
    expect(commonsChips[0].label).toBe('Community Commons');
    expect(chips.some((c) => c.key === 'community-ask-first')).toBe(false);
    expect(chips.find((c) => c.key === 'community-digest')?.label).toBe('Weekly Digest');
  });

  it('keeps zero hardcoded brand names in collaboration-space-integration.ts and space-types metadata', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const integrationSrc = readFileSync(join(here, 'collaboration-space-integration.ts'), 'utf8');
    const spaceTypeSrc = readFileSync(
      resolve(here, '../../../../metadata/space-types/.space-types.json'),
      'utf8',
    );
    expect(/\b(More Cheese|ICF|Acme|MemberJunction Community)\b/i.test(integrationSrc)).toBe(false);
    expect(/\b(More Cheese|ICF|Acme)\b/i.test(spaceTypeSrc)).toBe(false);
  });

  it('actively strips pre-assembled Community tabs and overview cards when denied or disabled', () => {
    const user = makeUser();
    const assembledTabs = assembleSpaceContributions(
      BaseSpaceTab,
      'community',
      NATIVE_TABS,
      (reg, meta) => ({
        key: meta.contributionKey,
        label: meta.label ?? meta.contributionKey,
        icon: meta.icon,
        sortKey: meta.sortKey,
        component: reg.DriverClass as SpaceTabDescriptor['component'],
      }),
    );
    const assembledCards = assembleSpaceContributions(
      BaseSpaceOverviewCard,
      'community',
      NATIVE_CARDS,
      (reg, meta) => ({
        key: meta.contributionKey,
        title: meta.title ?? meta.contributionKey,
        sortKey: meta.sortKey,
        side: meta.side,
        component: reg.DriverClass as SpaceOverviewCardDescriptor['component'],
      }),
    );

    // Precondition: Collaboration's assembler really included all Community contributions
    // alongside Collaboration's own wildcard contributions (`meetings` tab and `coming-up` card).
    expect(assembledTabs.map((t) => t.key)).toEqual([
      'overview',
      'forums',
      'qa-canon',
      'ideation',
      'playbooks',
      'library',
      'work',
      'chat',
      'meetings',
      'people',
      'settings',
    ]);
    expect(assembledCards.map((c) => c.key)).toEqual(['about', 'community-highlights', 'coming-up']);

    const nonCommunityTabKeys = ['overview', 'library', 'work', 'chat', 'meetings', 'people', 'settings'];
    const nonCommunityCardKeys = ['about', 'coming-up'];

    // Unauthenticated viewer removes all four contributed Community tabs and the overview card,
    // while preserving native and Collaboration wildcard parts untouched.
    expect(ResolveCommunitySpaceTabs({ viewer: null }, assembledTabs).map((t) => t.key)).toEqual(
      nonCommunityTabKeys,
    );
    expect(ResolveCommunitySpaceOverviewCards({ viewer: null }, assembledCards).map((c) => c.key)).toEqual(
      nonCommunityCardKeys,
    );

    // Denied Forums removes all four contributed Community tabs and the overview card
    const deniedForums = makePermissionProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: false,
    });
    expect(
      ResolveCommunitySpaceTabs({ viewer: user }, assembledTabs, deniedForums).map((t) => t.key),
    ).toEqual(nonCommunityTabKeys);
    expect(
      ResolveCommunitySpaceOverviewCards({ viewer: user }, assembledCards, deniedForums).map((c) => c.key),
    ).toEqual(nonCommunityCardKeys);

    // Denied sub-entity permissions remove only those pre-assembled tabs
    const partialPerms = makePermissionProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: true,
      [COMMUNITY_ENTITY_NAMES.ForumAnswerPosts]: true,
      [COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns]: false,
      [COMMUNITY_ENTITY_NAMES.ForumArtifactPosts]: false,
    });
    expect(
      ResolveCommunitySpaceTabs({ viewer: user }, assembledTabs, partialPerms).map((t) => t.key),
    ).toEqual(['overview', 'forums', 'qa-canon', 'library', 'work', 'chat', 'meetings', 'people', 'settings']);

    // Feature flags remove pre-assembled sub-tabs even when permissions allow them
    const flagsOffCtx: Partial<SpaceUIContext> = {
      viewer: user,
      rules: {
        Extensions: {
          community: {
            QaCanonEnabled: false,
            IdeationEnabled: false,
            PlaybooksEnabled: false,
          },
        },
      } as SpaceUIContext['rules'],
    };
    const allAllowed = makePermissionProvider({
      [COMMUNITY_ENTITY_NAMES.Forums]: true,
      [COMMUNITY_ENTITY_NAMES.ForumAnswerPosts]: true,
      [COMMUNITY_ENTITY_NAMES.ForumIdeaCampaigns]: true,
      [COMMUNITY_ENTITY_NAMES.ForumArtifactPosts]: true,
    });
    expect(
      ResolveCommunitySpaceTabs(flagsOffCtx, assembledTabs, allAllowed).map((t) => t.key),
    ).toEqual(['overview', 'forums', 'library', 'work', 'chat', 'meetings', 'people', 'settings']);

    // Case and whitespace variants are also stripped when denied
    const paddedTabs: SpaceTabDescriptor[] = [
      ...NATIVE_TABS,
      { key: ' QA-Canon ', label: 'Q&A', sortKey: 16 },
      { key: ' FORUMS ', label: 'Forums', sortKey: 15 },
    ];
    const paddedCards: SpaceOverviewCardDescriptor[] = [
      ...NATIVE_CARDS,
      { key: ' Community-Highlights ', title: 'Highlights', sortKey: 15, side: 'Shared' },
    ];
    expect(
      ResolveCommunitySpaceTabs({ viewer: null }, paddedTabs).map((t) => t.key),
    ).toEqual(NATIVE_TABS.map((t) => t.key));
    expect(
      ResolveCommunitySpaceOverviewCards({ viewer: null }, paddedCards).map((c) => c.key),
    ).toEqual(NATIVE_CARDS.map((c) => c.key));

    // UI driver delegates directly to the stripping resolvers
    const driver = new CommunityCollaborationSpaceUIDriver();
    const unauthCtx = {
      spaceTypeCode: 'community',
      rules: { Extensions: { community: { AskFirstEnabled: true } } },
      viewer: null,
    } as SpaceUIContext;
    expect(driver.GetTabs(unauthCtx, assembledTabs).map((t) => t.key)).toEqual(nonCommunityTabKeys);
    expect(driver.GetOverviewCards(unauthCtx, assembledCards).map((c) => c.key)).toEqual(nonCommunityCardKeys);
  });

  it('delegates CommunityCollaborationSpaceUIDriver methods through the hardened resolvers', () => {
    const driver = new CommunityCollaborationSpaceUIDriver();
    const ctx = {
      spaceTypeCode: 'community',
      rules: { Extensions: { community: { AskFirstEnabled: true, DefaultDigestCadence: 'Daily Digest' } } },
      viewer: null,
    } as SpaceUIContext;
    expect(driver.GetTabs(ctx, NATIVE_TABS).map((t) => t.key)).toEqual(NATIVE_TABS.map((t) => t.key));
    expect(driver.GetOverviewCards(ctx, NATIVE_CARDS)).toEqual(NATIVE_CARDS);
    expect(driver.GetHeaderChips(ctx, NATIVE_CHIPS).some((c) => c.key === 'community-ask-first')).toBe(true);
  });
});

describe('CommunityOverviewHighlightsCardComponent — Context Switching & States', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(Metadata, 'Provider');

  function setMockProvider(provider: Partial<typeof Metadata.Provider> | undefined): void {
    Object.defineProperty(Metadata, 'Provider', {
      configurable: true,
      get: () => provider,
    });
  }

  function createCard(): { card: CommunityOverviewHighlightsCardComponent; markForCheck: ReturnType<typeof vi.fn> } {
    const markForCheck = vi.fn();
    const injector = Injector.create({
      providers: [{ provide: ChangeDetectorRef, useValue: { markForCheck } }],
    });
    const card = runInInjectionContext(injector, () => new CommunityOverviewHighlightsCardComponent());
    return { card, markForCheck };
  }

  beforeEach(() => {
    setMockProvider({
      CurrentUser: makeUser(),
      EntityByName: () => undefined,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalDescriptor) {
      Object.defineProperty(Metadata, 'Provider', originalDescriptor);
    }
  });

  it('transitions to unauthorized when viewer is missing and error on invalid UUID', async () => {
    setMockProvider(undefined);
    const { card } = createCard();
    card.SpaceId = SPACE_A_ID;
    card.ngOnInit();
    await Promise.resolve();
    expect(card.cardState).toBe('unauthorized');

    setMockProvider({ CurrentUser: makeUser(), EntityByName: () => undefined });
    card.SpaceId = 'not-a-valid-uuid';
    card.ngOnChanges({
      SpaceId: { previousValue: SPACE_A_ID, currentValue: 'not-a-valid-uuid', firstChange: false, isFirstChange: () => false },
    });
    await Promise.resolve();
    expect(card.cardState).toBe('error');
    expect(card.forumCount).toBe(0);
  });

  it('resets stale metrics immediately when switching to an empty or failing SpaceId', async () => {
    const fromProviderSpy = vi.spyOn(RunView, 'FromMetadataProvider').mockImplementation(() => {
      return {
        RunView: async (params: RunViewParams) => {
          const filter = typeof params.ExtraFilter === 'string' ? params.ExtraFilter : '';
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.Forums) {
            if (filter.includes(SPACE_A_ID)) {
              return { Success: true, Results: [{ ID: FORUM_1_ID }], RowCount: 1, TotalRowCount: 1, ExecutionTime: 1, ErrorMessage: '' };
            }
            return { Success: true, Results: [], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' };
          }
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
            return { Success: true, Results: [{ ID: POST_1_ID }], RowCount: 1, TotalRowCount: 1, ExecutionTime: 1, ErrorMessage: '' };
          }
          return {
            Success: true,
            Results: [{ ID: POST_1_ID, AIEpistemicStatus: 'Canon Verified', IsAcceptedByAuthor: false }],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        },
      } as RunView;
    });

    const { card } = createCard();
    card.SpaceId = SPACE_A_ID;
    card.ngOnInit();
    await vi.waitFor(() => expect(card.cardState).toBe('ready'));
    expect(card.forumCount).toBe(1);
    expect(card.postCount).toBe(1);
    expect(card.canonVerifiedCount).toBe(1);

    // Switch to SPACE_B_ID (empty) — stale values must be cleared
    card.SpaceId = SPACE_B_ID;
    card.ngOnChanges({
      SpaceId: { previousValue: SPACE_A_ID, currentValue: SPACE_B_ID, firstChange: false, isFirstChange: () => false },
    });
    expect(card.forumCount).toBe(0);
    expect(card.postCount).toBe(0);
    expect(card.canonVerifiedCount).toBe(0);
    await vi.waitFor(() => expect(card.cardState).toBe('empty'));

    expect(fromProviderSpy).toHaveBeenCalled();
  });
});

describe('CommunityHubResource — ScopeSpaceId & ScopeForumId Filtering and Reload', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(Metadata, 'Provider');

  function setMockProvider(provider: Partial<typeof Metadata.Provider> | undefined): void {
    Object.defineProperty(Metadata, 'Provider', {
      configurable: true,
      get: () => provider,
    });
  }

  function createHub(): CommunityHubResource {
    const injector = Injector.create({
      providers: [
        { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn(), detectChanges: vi.fn() } },
        { provide: DomSanitizer, useValue: { bypassSecurityTrustHtml: (v: string) => v } },
        { provide: DOCUMENT, useValue: { activeElement: null } },
        { provide: NavigationService, useValue: { QueryParamChanged$: EMPTY } },
      ],
    });
    return runInInjectionContext(injector, () => new CommunityHubResource());
  }

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalDescriptor) {
      Object.defineProperty(Metadata, 'Provider', originalDescriptor);
    }
  });

  it('combines SpaceID and ID in the Forums ExtraFilter and reloads when ScopeForumId changes', async () => {
    setMockProvider({
      CurrentUser: makeUser(),
      EntityByName: () => undefined,
    });
    vi.spyOn(CommunityEngineBase.Instance, 'Config').mockResolvedValue(true);

    const forumFiltersSeen: string[] = [];
    vi.spyOn(RunView, 'FromMetadataProvider').mockImplementation(() => {
      return {
        RunViews: async (paramsList: RunViewParams[]) => {
          for (const params of paramsList) {
            if (params.EntityName === COMMUNITY_ENTITY_NAMES.Forums && typeof params.ExtraFilter === 'string') {
              forumFiltersSeen.push(params.ExtraFilter);
            }
          }
          return paramsList.map(() => ({
            Success: true,
            Results: [],
            RowCount: 0,
            TotalRowCount: 0,
            ExecutionTime: 1,
            ErrorMessage: '',
          }));
        },
      } as RunView;
    });

    const hub = createHub();
    hub.ScopeSpaceId = SPACE_A_ID;
    hub.ScopeForumId = FORUM_1_ID;
    hub.ngOnInit();

    await vi.waitFor(() => expect(forumFiltersSeen.length).toBeGreaterThanOrEqual(1));
    expect(forumFiltersSeen[0]).toContain(`SpaceID = '${SPACE_A_ID}'`);
    expect(forumFiltersSeen[0]).toContain(`ID = '${FORUM_1_ID}'`);

    const countBeforeChange = forumFiltersSeen.length;
    hub.ScopeForumId = FORUM_2_ID;
    hub.ngOnChanges({
      ScopeForumId: {
        previousValue: FORUM_1_ID,
        currentValue: FORUM_2_ID,
        firstChange: false,
        isFirstChange: () => false,
      },
    });

    await vi.waitFor(() => expect(forumFiltersSeen.length).toBeGreaterThan(countBeforeChange));
    const reloadedFilter = forumFiltersSeen[forumFiltersSeen.length - 1];
    expect(reloadedFilter).toContain(`SpaceID = '${SPACE_A_ID}'`);
    expect(reloadedFilter).toContain(`ID = '${FORUM_2_ID}'`);

    // Verify the Collaboration Space tab host template binds [ScopeForumId]
    const here = dirname(fileURLToPath(import.meta.url));
    const integrationSrc = readFileSync(join(here, 'collaboration-space-integration.ts'), 'utf8');
    expect(integrationSrc).toContain('[ScopeForumId]="tabContext.forumId"');
    hub.ngOnDestroy();
  });
});
