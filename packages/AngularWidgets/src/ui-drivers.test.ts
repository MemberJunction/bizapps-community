import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CommunitySpaceUIDriver,
  ForumUIDriverRegistry,
  PostUIDriverRegistry,
  RegisterBuiltInCommunityUIDrivers,
} from './community-ui-drivers.ts';
import {
  CalculateSlaCapacitySpec,
  ComputeIdeationWalletSummary,
  ComputeQaCanonStats,
  GetEpistemicBadgeTone,
  GetLivingDocTypeMeta,
} from './community-display-widgets.ts';

describe('@mj-biz-apps/community-ng-widgets UI drivers', () => {
  it('registers and resolves Forum, Post, and CommunitySpace UI drivers', () => {
    RegisterBuiltInCommunityUIDrivers();

    const qaDriver = ForumUIDriverRegistry.Instance.Resolve({
      Code: 'qa-knowledge-base',
      UIDriverClass: 'QAForumUIDriver',
    });
    assert.equal(qaDriver.GetDefaultVocabulary().createActionLabel, 'Ask Question');

    const interactivePostDriver = PostUIDriverRegistry.Instance.Resolve({
      Code: 'interactive-experience',
      UIDriverClass: 'InteractivePostUIDriver',
    });
    assert.equal(interactivePostDriver?.BadgeLabel, 'Interactive Mini-App');

    const spaceDriver = new CommunitySpaceUIDriver();
    const tabs = spaceDriver.GetTabs();
    assert.equal(tabs.length, 3);
    assert.equal(tabs[0].key, 'forums');
  });

  it('computes epistemic badge tones, Q&A stats, wallet summary, doc meta, and SLA specs without Explorer deps', () => {
    assert.equal(GetEpistemicBadgeTone('Canon Verified', false), 'success');
    assert.equal(GetEpistemicBadgeTone('Conflicts With Canon', false), 'danger');
    assert.equal(GetEpistemicBadgeTone('Novel Insight', false), 'warning');
    assert.equal(GetEpistemicBadgeTone(null, true), 'success');
    assert.equal(GetEpistemicBadgeTone(null, false), 'brand');

    const stats = ComputeQaCanonStats([
      {
        id: 'q1',
        questionPostId: null,
        title: 'Auth',
        bodyMarkdown: 'Body',
        epistemicStatus: 'Canon Verified',
        confidenceScore: 0.9,
        isAccepted: true,
      },
      {
        id: 'q2',
        questionPostId: null,
        title: 'Cache',
        bodyMarkdown: 'Body',
        epistemicStatus: 'Novel Insight',
        confidenceScore: 0.7,
        isAccepted: false,
      },
    ]);
    assert.deepEqual(stats, {
      total: 2,
      canonVerifiedCount: 1,
      acceptedCount: 1,
      averageConfidencePct: 80,
    });

    const wallet = ComputeIdeationWalletSummary(
      [
        {
          id: 'i1',
          campaignId: 'c1',
          title: 'Idea 1',
          summary: 'S',
          totalPointsAllocated: 25,
          effectiveQuadraticVotes: 5,
          myPointsAllocated: 16,
          myEffectiveVotes: 4,
        },
      ],
      100,
    );
    assert.equal(wallet.remainingPoints, 84);
    assert.equal(wallet.utilizationPct, 16);
    assert.equal(wallet.backedIdeasCount, 1);

    const docMeta = GetLivingDocTypeMeta({
      id: 'd1',
      title: 'Mini App',
      bodyMarkdown: 'B',
      postTypeCode: 'interactive-experience',
      experienceKind: 'Quiz',
    });
    assert.equal(docMeta.tone, 'warning');
    assert.equal(docMeta.badgeText, 'Sandbox · Quiz');

    const sla = CalculateSlaCapacitySpec({
      targetRps: 500,
      maxP95LatencyMs: 100,
      topologyProfile: 'multi-region-active',
    });
    assert.ok(sla.recommendedReplicas >= 2);
    assert.equal(sla.retryWindowMinutes, 15);
  });
});
