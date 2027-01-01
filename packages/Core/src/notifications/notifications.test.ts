import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BuildModerationPostExcerpt,
  COMMUNITY_APPLICATION_ID,
  COMMUNITY_MODERATION_CARD_DRIVER_KEY,
  COMMUNITY_NOTIFICATION_TYPES,
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  COMMUNITY_NOTIFICATION_TYPE_NAMES,
  CommunityModerationCardDriver,
  ExtractCommunityMentions,
  ParseCommunityModerationConfig,
  PartitionReplyAndMentionRecipients,
  RegisterCommunityModerationCardDriver,
  type BaseNotificationCardDriverLike,
  type NotificationFeedRecord,
} from '../index.ts';

describe('Community Notifications L0 Core — Mentions & Deduplication', () => {
  it('extracts unique @mentions while ignoring code blocks, inline code, and plain email addresses', () => {
    const body = [
      'Thanks @alice.smith and @Bob_Jones! Please cc @alice.smith.',
      'Reach support at help@example.com (not a mention) or `@ignored_inline`.',
      '```ts',
      '@RegisterClass(BaseEntity, "Ignored")',
      'const email = "@codeblock_ignored";',
      '```',
      'Also looping in (@carol-dev) and @dave@corp.org.',
    ].join('\n');

    const mentions = ExtractCommunityMentions(body);
    assert.deepEqual(mentions, ['alice.smith', 'bob_jones', 'carol-dev', 'dave@corp.org']);
  });

  it('caps extracted mentions to 25 unique handles', () => {
    const body = Array.from({ length: 40 }, (_, i) => `@member${i + 1}`).join(' ');
    const mentions = ExtractCommunityMentions(body);
    assert.equal(mentions.length, 25);
    assert.equal(mentions[0], 'member1');
    assert.equal(mentions[24], 'member25');
  });

  it('deduplicates reply and mention recipients case-insensitively, excludes actor, and promotes overlap to Mention', () => {
    const actor = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
    const userOverlap = 'BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB';
    const userReplyOnly = 'CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC';
    const userMentionOnly = 'DDDDDDDD-DDDD-4DDD-8DDD-DDDDDDDDDDDD';

    const result = PartitionReplyAndMentionRecipients({
      actorUserId: actor,
      replyRecipientIds: [actor.toLowerCase(), userOverlap, userReplyOnly, userReplyOnly.toLowerCase()],
      mentionRecipientIds: [actor, userOverlap.toLowerCase(), userMentionOnly],
    });

    assert.deepEqual(result.mentionUserIds, [userOverlap.toLowerCase(), userMentionOnly]);
    assert.deepEqual(result.replyUserIds, [userReplyOnly]);
  });

  it('builds plain-text moderation excerpts stripped of markdown syntax', () => {
    const excerpt = BuildModerationPostExcerpt('## Urgent\nCheck **this** [link](https://example.com) and `code`', 45);
    assert.equal(excerpt.includes('##'), false);
    assert.equal(excerpt.includes('**'), false);
    assert.ok(excerpt.length <= 45);
  });
});

describe('CommunityModerationCardDriver (L0 BaseNotificationCardDriver contract)', () => {
  const FLAG_ID = '11111111-1111-4111-8111-111111111111';
  const POST_ID = '22222222-2222-4222-8222-222222222222';
  const FORUM_ID = '33333333-3333-4333-8333-333333333333';
  const USER_ID = '44444444-4444-4444-8444-444444444444';

  function makeModerationNotification(
    overrides: Partial<NotificationFeedRecord> = {},
  ): NotificationFeedRecord {
    return {
      ID: '55555555-5555-4555-8555-555555555555',
      UserID: USER_ID,
      NotificationTypeID: COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation,
      NotificationTypeName: COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation,
      CardDriverClass: COMMUNITY_MODERATION_CARD_DRIVER_KEY,
      Title: 'Flagged Post: Credential Exposure',
      Message: 'Flagged for Needs Redaction',
      ResourceRecordID: FLAG_ID,
      ResourceConfiguration: JSON.stringify({
        cardKind: 'community-moderation',
        flagId: FLAG_ID,
        postId: POST_ID,
        forumId: FORUM_ID,
        forumName: 'General Q&A',
        postTitle: 'Database setup help',
        postExcerpt: 'My connection string fails when connecting...',
        reasonCategory: 'Needs Redaction',
        reasonDetails: 'Possible secret detected in post body.',
        severity: 'critical',
        recommendedAction: 'recommend_redaction',
        reporterName: 'Community Moderator & Digest',
        authorName: 'Alex Member',
        openFlagCount: 2,
        status: 'Open',
      }),
      Priority: 'High',
      NeedsAction: true,
      Unread: true,
      ActionCompletedAt: null,
      ...overrides,
    };
  }

  it('matches Moderation Escalation notifications and rejects unrelated notifications', () => {
    const driver = new CommunityModerationCardDriver();
    assert.equal(driver.DriverKey, 'CommunityModerationCard');
    assert.equal(driver.CanRender(makeModerationNotification()), true);
    assert.equal(
      driver.CanRender({
        ID: 'n-other',
        UserID: USER_ID,
        NotificationTypeName: COMMUNITY_NOTIFICATION_TYPE_NAMES.PostReplyAndAnswer,
        ResourceConfiguration: JSON.stringify({ postId: POST_ID }),
      }),
      false,
    );
  });

  it('builds an actionable card model with Dismiss Flag, Hide Post, Escalate, and Open Post actions', () => {
    const driver = new CommunityModerationCardDriver();
    const model = driver.BuildCardModel(makeModerationNotification());

    assert.equal(model.DriverKey, COMMUNITY_MODERATION_CARD_DRIVER_KEY);
    assert.equal(model.Priority, 'High');
    assert.equal(model.NeedsAction, true);
    assert.equal(model.IsResolved, false);
    assert.equal(model.Icon, COMMUNITY_NOTIFICATION_TYPES.ModerationEscalation.icon);
    assert.equal(model.Color, COMMUNITY_NOTIFICATION_TYPES.ModerationEscalation.color);
    assert.deepEqual(
      model.Actions.map((a) => a.Key),
      ['dismiss-flag', 'hide-post', 'escalate', 'open-target'],
    );
    assert.equal(model.Actions.every((a) => a.Disabled === false), true);
    assert.equal(model.NavigationIntent?.Kind, 'record');
    assert.equal(model.NavigationIntent?.RecordID, POST_ID);
    assert.equal(model.NavigationIntent?.ApplicationID, COMMUNITY_APPLICATION_ID);
    assert.ok(model.Badges.some((b) => b.Label === 'Needs Redaction'));
    assert.ok(model.Badges.some((b) => b.Label === 'Critical Severity'));
    assert.ok(model.Badges.some((b) => b.Label === '2 Open Flags'));
  });

  it('disables moderation mutation buttons and builds a ResolvedBanner when ActionCompletedAt is set', () => {
    const driver = new CommunityModerationCardDriver();
    const resolved = makeModerationNotification({
      ActionCompletedAt: '2026-12-31T20:00:00.000Z',
    });
    const model = driver.BuildCardModel(resolved);

    assert.equal(model.IsResolved, true);
    assert.ok(model.ResolvedBanner);
    assert.equal(model.Actions.find((a) => a.Key === 'dismiss-flag')?.Disabled, true);
    assert.equal(model.Actions.find((a) => a.Key === 'hide-post')?.Disabled, true);
    assert.equal(model.Actions.find((a) => a.Key === 'escalate')?.Disabled, true);
    assert.equal(model.Actions.find((a) => a.Key === 'open-target')?.Disabled, false);
  });

  it('resolves dismiss-flag, hide-post, escalate, open-target, mark-done, and mark-read actions', () => {
    const driver = new CommunityModerationCardDriver();
    const notification = makeModerationNotification();

    const dismiss = driver.ResolveAction('dismiss-flag', notification, { moderatorNote: 'False positive' });
    assert.equal(dismiss.Handled, true);
    assert.equal(dismiss.RequiresServerMutation, true);
    assert.equal(dismiss.ServerMutationKind, 'dismiss-flag');
    assert.equal(dismiss.ServerMutationPayload?.['flagId'], FLAG_ID);
    assert.equal(dismiss.ServerMutationPayload?.['moderatorNote'], 'False positive');

    const hide = driver.ResolveAction('hide-post', notification, { moderatorNote: 'Confirmed leak' });
    assert.equal(hide.Handled, true);
    assert.equal(hide.ServerMutationKind, 'hide-post');
    assert.equal(hide.ServerMutationPayload?.['postId'], POST_ID);
    assert.equal(hide.ServerMutationPayload?.['flagId'], FLAG_ID);

    const escalate = driver.ResolveAction('escalate', notification, { moderatorNote: 'Admin review' });
    assert.equal(escalate.Handled, true);
    assert.equal(escalate.ServerMutationKind, 'escalate');
    assert.equal(escalate.ServerMutationPayload?.['postId'], POST_ID);

    const openTarget = driver.ResolveAction('open-target', notification);
    assert.equal(openTarget.Handled, true);
    assert.equal(openTarget.NavigationIntent?.RecordID, POST_ID);

    const markDone = driver.ResolveAction('mark-done', notification);
    assert.equal(markDone.Handled, true);
    assert.equal(markDone.MarkDone, true);

    const markRead = driver.ResolveAction('mark-read', notification);
    assert.equal(markRead.Handled, true);
    assert.equal(markRead.MarkRead, true);

    // Resolved notifications reject duplicate mutations
    const resolvedAction = driver.ResolveAction(
      'dismiss-flag',
      makeModerationNotification({ ActionCompletedAt: '2026-12-31T20:00:00.000Z' }),
    );
    assert.equal(resolvedAction.Handled, false);
  });

  it('registers into a compatible driver registry and parses malformed config safely', () => {
    const registered: BaseNotificationCardDriverLike[] = [];
    const driver = RegisterCommunityModerationCardDriver({
      Register(d) {
        registered.push(d);
      },
    });
    assert.equal(registered.length, 1);
    assert.equal(registered[0], driver);
    assert.deepEqual(ParseCommunityModerationConfig('{malformed-json'), {});
  });
});
