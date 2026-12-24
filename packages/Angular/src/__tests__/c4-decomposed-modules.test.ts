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
import { resolveTagKeydownAction } from '../lib/community-hub-interactions-coordinator.ts';
import { buildMergedCommonsItems } from '../lib/community-hub-interactions-coordinator.ts';
import { BuildCommonsStreamItems } from '../lib/community-hub-commons.ts';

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
});
