import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMiniAppSrcdoc,
  escapeHtml,
  mapForumReplyRow,
  normalizeEpistemicStatus,
  resolveEntityProjectionFields,
} from '../lib/community-hub-models.ts';
import {
  buildDeflectionFallbackMatches,
  buildDetailArtifactRequestFromItem,
} from '../lib/community-hub-overlay.ts';
import {
  canStepIdeaVote,
  computeIdeaNextVoteDeltaCost,
  computeSteppedIdeaAllocation,
  upsertLocalUserAllocation,
} from '../lib/community-hub-qa-ideation.ts';
import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import { resolveTagKeydownAction } from '../lib/community-hub-interactions-coordinator.ts';
import { buildMergedCommonsItems } from '../lib/community-hub-interactions-coordinator.ts';
import { BuildCommonsStreamItems } from '../lib/community-hub-commons.ts';
import {
  AskShareComposerController,
  buildCreatedAskShareEntries,
} from '../lib/community-hub-ask-share.ts';
import { DetailSheetController } from '../lib/community-hub-detail-controller.ts';
import { DigestDrawerController } from '../lib/community-hub-digest.ts';
import { LivingDocController } from '../lib/community-hub-living-doc-controller.ts';
import { QaCanonController } from '../lib/community-hub-qa-controller.ts';
import { loadLiveHubState, type LiveHubLoadResult } from '../lib/community-hub-state-loader.ts';

describe('C4 — Decomposed Community Hub modules', () => {
  it('community-hub-models normalizes epistemic statuses, escapes mini-app HTML, and maps reply rows', () => {
    assert.equal(normalizeEpistemicStatus(' Canon Verified '), 'Canon Verified');
    assert.equal(normalizeEpistemicStatus('Novel Insight'), 'Novel Insight');
    assert.equal(normalizeEpistemicStatus('Unknown Status'), null);

    assert.equal(escapeHtml('<script>"x"&\'y\'</script>'), '&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;');
    const srcdoc = buildMiniAppSrcdoc('<img onerror=alert(1)>', 'Trivia');
    assert.ok(!srcdoc.includes('<img onerror=alert(1)>'));
    assert.ok(srcdoc.includes('&lt;img onerror=alert(1)&gt;'));

    const reply = mapForumReplyRow(
      {
        ID: 'r1',
        RootPostID: 'root-1',
        ParentPostID: 'root-1',
        AuthorUserID: 'user-1',
        BodyMarkdown: 'Helpful answer',
        Status: 'Answered',
        ReactionScore: 4,
      },
      'USER-1',
      'Ada Lovelace',
      new Map(),
    );
    assert.equal(reply.authorName, 'Ada Lovelace');
    assert.equal(reply.authorInitials, 'AL');
    assert.equal(reply.isAccepted, true);
    assert.equal(reply.upvotes, 4);

    const fields = resolveEntityProjectionFields(
      'MJ_BizApps_Collaboration: Spaces',
      ['ID', 'Name'],
      ['Description', 'ImageURL'],
      [{ Name: 'MJ_BizApps_Collaboration: Spaces', Fields: [{ Name: 'ID' }, { Name: 'Name' }, { Name: 'Description' }] }],
    );
    assert.deepEqual(fields, ['ID', 'Name', 'Description']);
  });

  it('community-hub-overlay builds deterministic artifact request keys and deflection fallback matches', () => {
    const item = BuildCommonsStreamItems({
      feedPosts: [{ id: 'p1', title: 'Rotation Guide', bodyMarkdown: 'Rotate keys safely', status: 'Published' }],
      qaCanonItems: [],
      ideationItems: [],
      livingDocItems: [],
    })[0];
    const req1 = buildDetailArtifactRequestFromItem(item);
    const req2 = buildDetailArtifactRequestFromItem(item);
    assert.equal(req1.key, req2.key);
    assert.equal(req1.request.postId, 'p1');

    const matches = buildDeflectionFallbackMatches('API rotation guide', [
      {
        id: 'qa-1',
        questionPostId: 'q-1',
        title: 'How to perform API rotation safely?',
        bodyMarkdown: 'Use dual active keys.',
        epistemicStatus: 'Canon Verified',
        confidenceScore: 0.92,
        isAccepted: true,
      },
    ]);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].matchPct, 92);
    assert.equal(matches[0].isSemanticMatch, false);
  });

  it('community-hub-qa-ideation computes quadratic vote costs, bounds stepping, and upserts allocations', () => {
    const campaign = { id: 'c1', name: 'Q1', allocationMode: 'Quadratic' as const, budgetPoints: 25, maxPointsPerIdea: 16 };
    const idea = {
      id: 'i1',
      campaignId: 'c1',
      title: 'Idea 1',
      summary: 'Summary',
      totalPointsAllocated: 4,
      effectiveQuadraticVotes: 2,
      myPointsAllocated: 4,
      myEffectiveVotes: 2,
    };

    assert.equal(computeIdeaNextVoteDeltaCost(idea, 'Quadratic'), 5);
    assert.equal(
      canStepIdeaVote({ idea, deltaVotes: 1, ideationLoadFailed: false, remainingWalletPoints: 10, activeCampaign: campaign }),
      true,
    );
    assert.equal(
      canStepIdeaVote({ idea, deltaVotes: 1, ideationLoadFailed: false, remainingWalletPoints: 2, activeCampaign: campaign }),
      false,
    );
    const steppedUp = computeSteppedIdeaAllocation({ idea, deltaVotes: 1, remainingWalletPoints: 21, activeCampaign: campaign });
    assert.equal(steppedUp.clampedPoints, 9);
    assert.equal(steppedUp.effectiveVotes, 3);

    const allocs: Array<{ ID: string; IdeaPostID: string; PointsAllocated: number; QuadraticVotes: number }> = [];
    upsertLocalUserAllocation(allocs, 'i1', 9, 3);
    upsertLocalUserAllocation(allocs, 'i1', 16, 4);
    assert.equal(allocs.length, 1);
    assert.equal(allocs[0].PointsAllocated, 16);
    assert.equal(allocs[0].QuadraticVotes, 4);
  });

  it('community-hub-interactions-coordinator resolves tag keydown actions and deduplicates merged commons items', () => {
    const tags = [
      { ID: 't1', Name: 'API Security', Slug: 'api-security' },
      { ID: 't2', Name: 'Schema Parity', Slug: 'schema-parity' },
    ];
    assert.deepEqual(
      resolveTagKeydownAction({ key: 'ArrowDown', suggestions: tags, menuOpen: true, highlightIndex: 0, tagsInput: 'a', selectedTagIds: [] }),
      { type: 'highlight', index: 1 },
    );
    assert.deepEqual(
      resolveTagKeydownAction({ key: ',', suggestions: tags, menuOpen: true, highlightIndex: 0, tagsInput: 'api-security', selectedTagIds: [] }),
      { type: 'select', tag: tags[0] },
    );
    assert.deepEqual(
      resolveTagKeydownAction({ key: 'Escape', suggestions: tags, menuOpen: true, highlightIndex: 0, tagsInput: 'a', selectedTagIds: [] }),
      { type: 'close' },
    );
    assert.deepEqual(
      resolveTagKeydownAction({ key: 'Backspace', suggestions: [], menuOpen: false, highlightIndex: 0, tagsInput: '', selectedTagIds: ['t1'] }),
      { type: 'pop' },
    );

    const merged = buildMergedCommonsItems({
      feedPosts: [{ id: 'p1', title: 'Post 1', bodyMarkdown: 'Body 1', status: 'Published' }],
      qaCanonItems: [],
      ideationItems: [],
      livingDocItems: [],
      userAddedCommonsItems: [],
      isOfflineDemoMode: false,
      upvotedPostIds: new Set(['p1']),
      repliesByRootPostId: new Map(),
      tagNamesByPostId: new Map([['p1', ['Governance']]]),
      attachmentsByPostId: new Map(),
      spaceNameById: new Map(),
      forumSpaceIdByForumId: new Map(),
    });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].upvotedByMe, true);
    assert.deepEqual(merged[0].tags, ['Governance']);
  });

  it('F-1 regression: commits wave-1 directory state for scope B before scoped ForumPosts throws', async () => {
    const spaceA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const spaceB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const forumA = '11111111-1111-4111-8111-111111111111';
    const forumB = '22222222-2222-4222-8222-222222222222';
    const user = { ID: '99999999-9999-4999-8999-999999999999', Name: 'Ada' } as UserInfo;

    const committed: {
      authorizedForums: LiveHubLoadResult['authorizedForums'];
      allowedForumIDs: string[];
      spaceName: string;
    } = {
      authorizedForums: [],
      allowedForumIDs: [],
      spaceName: 'Initial',
    };

    const makeMockProvider = (failForumPosts: boolean) => {
      const handler = {
        async RunView(params: { EntityName: string; ExtraFilter?: string }) {
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.Forums) {
            const isB = params.ExtraFilter?.includes(spaceB);
            return {
              Success: true,
              Results: [
                isB
                  ? { ID: forumB, Name: 'Forum B', SpaceID: spaceB, ForumTypeID: null, Status: 'Active', PostingPolicy: 'Open' }
                  : { ID: forumA, Name: 'Forum A', SpaceID: spaceA, ForumTypeID: null, Status: 'Active', PostingPolicy: 'Open' },
              ],
            };
          }
          if (params.EntityName === 'MJ_BizApps_Collaboration: Spaces') {
            const isB = params.ExtraFilter?.includes(spaceB);
            return {
              Success: true,
              Results: [isB ? { ID: spaceB, Name: 'Space B' } : { ID: spaceA, Name: 'Space A' }],
            };
          }
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.CommunitySpaces) {
            return { Success: true, Results: [] };
          }
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumTopicTags) {
            return { Success: true, Results: [] };
          }
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumTypes) {
            return { Success: true, Results: [] };
          }
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.PostTypes) {
            return { Success: true, Results: [] };
          }
          if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts && failForumPosts) {
            return { Success: false, Results: [], ErrorMessage: 'Simulated ForumPosts failure' };
          }
          return { Success: true, Results: [] };
        },
        async RunViews(list: Array<{ EntityName: string; ExtraFilter?: string }>) {
          return Promise.all(list.map((q) => handler.RunView(q)));
        },
      };
      return handler;
    };

    const origFromProvider = RunView.FromMetadataProvider;
    const origProviderDescriptor = Object.getOwnPropertyDescriptor(Metadata, 'Provider');
    try {
      let currentMock = makeMockProvider(false);
      (RunView as { FromMetadataProvider: (provider: object) => object }).FromMetadataProvider =
        () => currentMock;

      // Load Scope A cleanly
      const mockProvider = { Entities: [], CurrentUser: user } as typeof Metadata.Provider;
      const loadedA = await loadLiveHubState({
        provider: mockProvider,
        user,
        scopeSpaceId: spaceA,
        fallbackSpaceName: committed.spaceName,
        authoredPostIds: new Set(),
        repliesByRootPostId: new Map(),
        upvotedPostIds: new Set(),
        tagNamesByPostId: new Map(),
        attachmentsByPostId: new Map(),
        isStale: () => false,
        onDirectoryLoaded: (base) => {
          committed.authorizedForums = base.authorizedForums;
          committed.allowedForumIDs = base.allowedForumIDs;
          committed.spaceName = base.spaceName;
        },
      });
      assert.equal(loadedA.spaceName, 'Space A');
      assert.deepEqual(committed.allowedForumIDs, [forumA]);
      assert.equal(committed.spaceName, 'Space A');

      // Switch to Scope B where scoped ForumPosts fails after wave 1
      currentMock = makeMockProvider(true);
      await assert.rejects(
        () =>
          loadLiveHubState({
            provider: mockProvider,
            user,
            scopeSpaceId: spaceB,
            fallbackSpaceName: committed.spaceName,
            authoredPostIds: new Set(),
            repliesByRootPostId: new Map(),
            upvotedPostIds: new Set(),
            tagNamesByPostId: new Map(),
            attachmentsByPostId: new Map(),
            isStale: () => false,
            onDirectoryLoaded: (base) => {
              committed.authorizedForums = base.authorizedForums;
              committed.allowedForumIDs = base.allowedForumIDs;
              committed.spaceName = base.spaceName;
            },
          }),
        /Simulated ForumPosts failure/,
      );

      assert.equal(committed.spaceName, 'Space B');
      assert.deepEqual(committed.allowedForumIDs, [forumB]);
      assert.equal(committed.authorizedForums[0]?.id, forumB);
    } finally {
      (RunView as { FromMetadataProvider: typeof RunView.FromMetadataProvider }).FromMetadataProvider = origFromProvider;
      if (origProviderDescriptor) {
        Object.defineProperty(Metadata, 'Provider', origProviderDescriptor);
      }
    }
  });

  it('extracted controllers manage Ask/Share tags, Living Doc form state, and Detail artifact caching', () => {
    const space1 = '11111111-1111-4111-8111-111111111111';
    const space2 = '22222222-2222-4222-8222-222222222222';
    const askShare = new AskShareComposerController({
      isOfflineDemoMode: () => false,
      authorizedForums: () => [
        { id: 'f1', name: 'General', spaceId: space1, dbSpaceId: space1, forumTypeCode: 'discussion', status: 'Active', postingPolicy: 'Open' },
        { id: 'f2', name: 'RFCs', spaceId: space2, dbSpaceId: space2, forumTypeCode: 'discussion', status: 'Active', postingPolicy: 'Open' },
      ],
      allowedForumIDs: () => ['f1', 'f2'],
      loadedTopicTags: () => [{ ID: 't1', SpaceID: space1, Name: 'Security', Slug: 'security' }],
      activeSpaceFilter: () => 'all',
      qaCanonItems: () => [],
      commonsItems: () => [],
      postTypeIdByCode: new Map(),
      attachmentsByPostId: new Map(),
      getAttachments: () => [],
      setAttachments: () => undefined,
      onCreated: () => undefined,
      onInspectDeflection: () => undefined,
      captureTrigger: () => null,
      scheduleFocus: () => undefined,
      restoreFocus: () => undefined,
      markForCheck: () => undefined,
    });
    askShare.open('Question');
    assert.equal(askShare.isOpen, true);
    askShare.toggleTopicTag('t1');
    assert.deepEqual(askShare.selectedTagIds, ['t1']);
    askShare.onForumChange('f2');
    assert.deepEqual(askShare.selectedTagIds, []);

    const created = buildCreatedAskShareEntries({
      entryType: 'Playbook Note',
      resolvedForumId: 'f1',
      newItem: BuildCommonsStreamItems({
        feedPosts: [{ id: 'p9', title: 'Playbook', bodyMarkdown: '# Steps', status: 'Published' }],
        qaCanonItems: [],
        ideationItems: [],
        livingDocItems: [],
      })[0],
    });
    assert.ok(created.docEntry);
    assert.equal(created.qaEntry, null);

    const living = new LivingDocController({
      sanitizer: { bypassSecurityTrustHtml: (v: string) => v } as never,
      onItemsChanged: () => undefined,
      markForCheck: () => undefined,
    });
    living.items = [created.docEntry!];
    living.syncSelection();
    living.submitInlineForm();
    assert.equal(living.formSubmissionCount, 1);

    const qa = new QaCanonController({
      allowedForumIDs: () => ['f1'],
      authorizedForums: () => [],
      activeSpaceFilter: () => 'all',
      postTypeIdByCode: new Map(),
      onItemsChanged: () => undefined,
      markForCheck: () => undefined,
    });
    qa.selectQuestion('q1');
    assert.equal(qa.selectedId, 'q1');

    const digest = new DigestDrawerController({
      spaceName: () => 'Space',
      allowedForumIDs: () => [],
      scopeSpaceId: () => null,
      commonsItems: () => [],
      activeTopicFilter: () => null,
      preferences: { SetDigestCadence: async () => undefined } as never,
      captureTrigger: () => null,
      scheduleFocus: () => undefined,
      restoreFocus: () => undefined,
      openDetailItem: () => undefined,
      markForCheck: () => undefined,
    });
    digest.setCadence('daily');
    assert.equal(digest.cadence, 'daily');

    const commonsItem = BuildCommonsStreamItems({
      feedPosts: [{ id: 'p10', title: 'Artifact Post', bodyMarkdown: 'Body', status: 'Published' }],
      qaCanonItems: [],
      ideationItems: [],
      livingDocItems: [],
    })[0];
    const detail = new DetailSheetController({
      doc: {} as never,
      commonsItems: () => [commonsItem],
      setCommonsItems: () => undefined,
      livingDocItems: () => [],
      authorizedForums: () => [],
      forumSpaceIdByForumId: new Map(),
      postTypeIdByCode: new Map(),
      authoredPostIds: new Set(),
      repliesByRootPostId: new Map(),
      attachmentsByPostId: new Map(),
      setStreamActionError: () => undefined,
      clearInlineReplyDraft: () => undefined,
      onMediaChanged: () => undefined,
      onClearSynthesis: () => undefined,
      captureTrigger: () => null,
      scheduleFocus: () => undefined,
      restoreFocus: () => undefined,
      markForCheck: () => undefined,
    });
    const reqA = detail.buildArtifactRequest(commonsItem);
    const reqB = detail.buildArtifactRequest(commonsItem);
    assert.equal(reqA, reqB);
  });
});
