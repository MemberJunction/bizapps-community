import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import {
  BaseEntity,
  EntityField,
  EntityInfo,
  RunView,
  UserInfo,
  type RunViewParams,
  type RunViewResult,
} from '@memberjunction/core';
import { NotificationEngine, type NotificationResult, type SendNotificationParams } from '@memberjunction/notifications';
import {
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  COMMUNITY_NOTIFICATION_TYPE_NAMES,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  ClearCommunityNotificationDispatchLedger,
  ForumAnswerPostServerEntity,
  ForumPostFlagServerEntity,
  ForumPostServerEntity,
  NotifyModerationEscalation,
  NotifyPostReplyAndMentions,
  StampCommunityNotificationsActionCompleted,
} from '../dist/index.js';

const FORUM_OPEN_ID = '11111111-1111-4111-8111-111111111101';
const FORUM_PRIVATE_ID = '11111111-1111-4111-8111-111111111102';
const POST_ROOT_ID = '22222222-2222-4222-8222-222222222201';
const POST_REPLY_ID = '22222222-2222-4222-8222-222222222202';
const POST_ANSWER_ID = '22222222-2222-4222-8222-222222222203';
const FLAG_1_ID = '33333333-3333-4333-8333-333333333301';
const USER_ACTOR_ID = '44444444-4444-4444-8444-444444444401';
const USER_AUTHOR_ID = '44444444-4444-4444-8444-444444444402';
const USER_FOLLOWER_ID = '44444444-4444-4444-8444-444444444403';
const USER_MENTIONED_ID = '44444444-4444-4444-8444-444444444404';
const USER_MOD_ID = '44444444-4444-4444-8444-444444444405';
const USER_OUTSIDER_ID = '44444444-4444-4444-8444-444444444406';
const ROLE_MOD_ID = '55555555-5555-4555-8555-555555555501';
const ROLE_CONTRIB_ID = '55555555-5555-4555-8555-555555555502';

interface CapturedNotificationCall {
  userId: string;
  typeNameOrId: string;
  title: string;
  message: string;
  resourceRecordId?: string;
  resourceEntityName?: string;
  priority?: string;
  needsAction?: boolean;
  resourceConfiguration?: Record<string, string | number | boolean | null>;
}

interface FakeNotificationEntityRow {
  ID: string;
  ResourceRecordID: string;
  ActionCompletedAt: Date | null;
  Fields: Array<{ Name: string; Value: Date | null }>;
  Save: () => Promise<boolean>;
}

function makeUser(id: string, name: string, email: string): UserInfo {
  const user = new UserInfo();
  user.ID = id;
  user.Name = name;
  user.Email = email;
  return user;
}

function makeEntityInfo(name: string, fieldNames: string[]): EntityInfo {
  return new EntityInfo({
    ID: `entity-${name}`,
    Name: name,
    Status: 'Active',
    AllowCreateAPI: true,
    AllowUpdateAPI: true,
    AllowDeleteAPI: true,
    BaseTable: name,
    BaseView: name,
    EntityFields: fieldNames.map((fieldName, idx) => ({
      ID: `field-${name}-${fieldName}`,
      Name: fieldName,
      DisplayName: fieldName,
      Sequence: idx + 1,
      IsPrimaryKey: fieldName === 'ID',
      AllowsNull: true,
      Type: 'nvarchar',
    })),
  });
}

function stubNotificationEngine(): {
  sent: CapturedNotificationCall[];
  restore: () => void;
} {
  const sent: CapturedNotificationCall[] = [];
  const configMock = mock.method(NotificationEngine.prototype, 'Config', async () => undefined);
  const sendMock = mock.method(
    NotificationEngine.prototype,
    'SendNotification',
    async (params: SendNotificationParams): Promise<NotificationResult> => {
      sent.push(params as CapturedNotificationCall);
      return {
        success: true,
        inAppNotificationId: `inapp-${sent.length}`,
        deliveryChannels: { inApp: true, email: false, sms: false },
      };
    },
  );
  return {
    sent,
    restore: () => {
      configMock.mock.restore();
      sendMock.mock.restore();
    },
  };
}

afterEach(() => {
  ClearCommunityNotificationDispatchLedger();
});

describe('CommunityNotificationService — Reply, Mention Dedup, Moderation Escalation & ActionCompletedAt', () => {
  it('deduplicates reply and @mention recipients, excludes actor, and enforces PrivateForum privacy', async () => {
    const engineStub = stubNotificationEngine();
    const actor = makeUser(USER_ACTOR_ID, 'Actor User', 'actor@example.org');

    const runViewHandler = async (params: RunViewParams): Promise<RunViewResult<Record<string, string | boolean | null>>> => {
      if (params.EntityName === 'MJ: Users') {
        return {
          Success: true,
          Results: [
            { ID: USER_AUTHOR_ID, Name: 'Alice Author', Email: 'alice.author@example.org' },
            { ID: USER_MENTIONED_ID, Name: 'Bob Mentioned', Email: 'bob.mentioned@example.org' },
            { ID: USER_OUTSIDER_ID, Name: 'Eve Outsider', Email: 'eve.outsider@example.org' },
            { ID: USER_ACTOR_ID, Name: 'Actor User', Email: 'actor@example.org' },
          ],
          RowCount: 4,
          TotalRowCount: 4,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.Forums) {
        const isPrivate = (params.ExtraFilter ?? '').includes(FORUM_PRIVATE_ID);
        return {
          Success: true,
          Results: [
            {
              ID: isPrivate ? FORUM_PRIVATE_ID : FORUM_OPEN_ID,
              Name: isPrivate ? 'Board Private' : 'General Q&A',
              VisibilityBand: isPrivate ? 'PrivateForum' : 'Shared',
            },
          ],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
        return {
          Success: true,
          Results: [
            {
              ID: POST_ROOT_ID,
              ForumID: FORUM_OPEN_ID,
              RootPostID: null,
              ParentPostID: null,
              AuthorUserID: USER_AUTHOR_ID,
              Title: 'Starter Culture Protocol',
              BodyMarkdown: 'Root question',
              VisibilityBand: 'Shared',
              Status: 'Published',
            },
          ],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumSubscriptions) {
        return {
          Success: true,
          Results: [
            { UserID: USER_FOLLOWER_ID, ForumID: FORUM_OPEN_ID, RootPostID: POST_ROOT_ID, DeliveryLevel: 'Every Post' },
            { UserID: USER_ACTOR_ID, ForumID: FORUM_OPEN_ID, RootPostID: POST_ROOT_ID, DeliveryLevel: 'Every Post' },
          ],
          RowCount: 2,
          TotalRowCount: 2,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumMembers) {
        return {
          Success: true,
          Results: [
            { UserID: USER_AUTHOR_ID, ForumRoleTypeID: ROLE_CONTRIB_ID, Status: 'Active' },
            { UserID: USER_MENTIONED_ID, ForumRoleTypeID: ROLE_CONTRIB_ID, Status: 'Active' },
            { UserID: USER_FOLLOWER_ID, ForumRoleTypeID: ROLE_CONTRIB_ID, Status: 'Active' },
          ],
          RowCount: 3,
          TotalRowCount: 3,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      return { Success: true, Results: [], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' };
    };

    const rvMock = mock.method(RunView.prototype, 'RunView', runViewHandler);
    const rvsMock = mock.method(RunView.prototype, 'RunViews', async (list: RunViewParams[]) =>
      Promise.all(list.map((q) => runViewHandler(q))),
    );

    try {
      // Reply mentions BOTH the root author (@alice.author), @bob.mentioned, and self (@actor)
      const res = await NotifyPostReplyAndMentions(
        {
          postId: POST_REPLY_ID,
          forumId: FORUM_OPEN_ID,
          rootPostId: POST_ROOT_ID,
          parentPostId: POST_ROOT_ID,
          authorUserId: USER_ACTOR_ID,
          authorName: 'Actor User',
          bodyMarkdown: 'Great point @alice.author and @bob.mentioned! Also @actor self-tag.',
        },
        actor,
      );

      assert.equal(res.mentionSentCount, 2);
      assert.equal(res.replySentCount, 1);
      assert.equal(engineStub.sent.length, 3);

      // Root author (overlap) gets Community: Mention ONLY — NEVER double-notified!
      const aliceNotifs = engineStub.sent.filter((n) => n.userId === USER_AUTHOR_ID);
      assert.equal(aliceNotifs.length, 1);
      assert.equal(aliceNotifs[0].typeNameOrId, COMMUNITY_NOTIFICATION_TYPE_NAMES.Mention);
      assert.equal(aliceNotifs[0].needsAction, true);

      // Follower gets Community: Post Reply & Answer
      const followerNotifs = engineStub.sent.filter((n) => n.userId === USER_FOLLOWER_ID);
      assert.equal(followerNotifs.length, 1);
      assert.equal(followerNotifs[0].typeNameOrId, COMMUNITY_NOTIFICATION_TYPE_NAMES.PostReplyAndAnswer);
      assert.equal(followerNotifs[0].needsAction, false);

      // Actor never self-notified
      assert.equal(engineStub.sent.filter((n) => n.userId === USER_ACTOR_ID).length, 0);

      // PrivateForum: mentioning an outsider (@eve.outsider) MUST NOT notify them
      ClearCommunityNotificationDispatchLedger();
      engineStub.sent.length = 0;
      const privateRes = await NotifyPostReplyAndMentions(
        {
          postId: '22222222-2222-4222-8222-222222222299',
          forumId: FORUM_PRIVATE_ID,
          authorUserId: USER_ACTOR_ID,
          bodyMarkdown: 'Private note mentioning @eve.outsider and @bob.mentioned',
        },
        actor,
      );
      assert.equal(privateRes.mentionSentCount, 1);
      assert.equal(engineStub.sent[0].userId, USER_MENTIONED_ID);
    } finally {
      rvMock.mock.restore();
      rvsMock.mock.restore();
      engineStub.restore();
    }
  });

  it('stamps ActionCompletedAt via RunView(entity_object) without calling GetEntityObject on MJ: User Notifications', async () => {
    const moderator = makeUser(USER_MOD_ID, 'Mod User', 'mod@example.org');
    const savedTimestamps: Array<Date | null> = [];
    const fakeField = { Name: 'ActionCompletedAt', Value: null as Date | null };
    const fakeRow: FakeNotificationEntityRow = {
      ID: '99999999-9999-4999-8999-999999999901',
      ResourceRecordID: FLAG_1_ID,
      ActionCompletedAt: null,
      Fields: [fakeField],
      Save: async () => {
        savedTimestamps.push(fakeField.Value);
        return true;
      },
    };

    let capturedFilter = '';
    const rvMock = mock.method(
      RunView.prototype,
      'RunView',
      async (params: RunViewParams): Promise<RunViewResult<FakeNotificationEntityRow>> => {
        assert.equal(params.EntityName, 'MJ: User Notifications');
        assert.equal(params.ResultType, 'entity_object');
        capturedFilter = params.ExtraFilter ?? '';
        return {
          Success: true,
          Results: [fakeRow],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      },
    );

    try {
      const completedAt = new Date('2026-12-31T23:00:00.000Z');
      const stamped = await StampCommunityNotificationsActionCompleted({
        resourceRecordIds: [FLAG_1_ID, POST_ROOT_ID],
        notificationTypeId: COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation,
        contextUser: moderator,
        completedAt,
      });

      assert.equal(stamped, 1);
      assert.equal(savedTimestamps.length, 1);
      assert.equal(savedTimestamps[0]?.toISOString(), completedAt.toISOString());
      assert.ok(capturedFilter.includes(FLAG_1_ID));
      assert.ok(capturedFilter.includes(POST_ROOT_ID));
      assert.ok(capturedFilter.includes('ActionCompletedAt IS NULL'));
      assert.ok(capturedFilter.includes(COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation));
    } finally {
      rvMock.mock.restore();
    }
  });

  it('notifies forum moderators on moderation escalation with High priority and CommunityModerationCard payload', async () => {
    const engineStub = stubNotificationEngine();
    const reporter = makeUser(USER_ACTOR_ID, 'Reporter', 'reporter@example.org');

    const rvMock = mock.method(
      RunView.prototype,
      'RunView',
      async (params: RunViewParams): Promise<RunViewResult<Record<string, string | boolean>>> => {
        if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumMembers) {
          return {
            Success: true,
            Results: [
              { UserID: USER_MOD_ID, ForumRoleTypeID: ROLE_MOD_ID, Status: 'Active' },
              { UserID: USER_AUTHOR_ID, ForumRoleTypeID: ROLE_CONTRIB_ID, Status: 'Active' },
            ],
            RowCount: 2,
            TotalRowCount: 2,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumRoleTypes) {
          return {
            Success: true,
            Results: [
              { ID: ROLE_MOD_ID, CanConfigureForum: false, CanModerateQueue: true, IsActive: true },
              { ID: ROLE_CONTRIB_ID, CanConfigureForum: false, CanModerateQueue: false, IsActive: true },
            ],
            RowCount: 2,
            TotalRowCount: 2,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        return { Success: true, Results: [], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' };
      },
    );

    try {
      const sentCount = await NotifyModerationEscalation(
        {
          flagId: FLAG_1_ID,
          postId: POST_ROOT_ID,
          forumId: FORUM_OPEN_ID,
          forumName: 'General Q&A',
          postTitle: 'Credential Leak',
          postBodyMarkdown: 'DB_PASSWORD=secret',
          reasonCategory: 'Needs Redaction',
          reasonDetails: 'Contains database credential',
          severity: 'critical',
          recommendedAction: 'recommend_redaction',
          reporterName: 'Reporter',
        },
        reporter,
      );

      assert.equal(sentCount, 1);
      assert.equal(engineStub.sent.length, 1);
      assert.equal(engineStub.sent[0].userId, USER_MOD_ID);
      assert.equal(engineStub.sent[0].typeNameOrId, COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation);
      assert.equal(engineStub.sent[0].priority, 'High');
      assert.equal(engineStub.sent[0].needsAction, true);
      assert.equal(engineStub.sent[0].resourceRecordId, FLAG_1_ID);
      assert.equal(engineStub.sent[0].resourceConfiguration?.['flagId'], FLAG_1_ID);
      assert.equal(engineStub.sent[0].resourceConfiguration?.['postId'], POST_ROOT_ID);
      assert.equal(engineStub.sent[0].resourceConfiguration?.['reasonCategory'], 'Needs Redaction');
    } finally {
      rvMock.mock.restore();
      engineStub.restore();
    }
  });
});

describe('ForumPostFlagServerEntity — Moderator AuthZ & ActionCompletedAt Stamping', () => {
  it('rejects non-moderator flag dismissal and stamps ActionCompletedAt when moderator dismisses flag', async () => {
    const entityInfo = makeEntityInfo(COMMUNITY_ENTITY_NAMES.ForumPostFlags, [
      'ID',
      'PostID',
      'ReportedByUserID',
      'ReportedByAgentID',
      'ReasonCategory',
      'ReasonDetails',
      'Status',
      'ResolvedByUserID',
      'ResolvedAt',
      'ResolutionOutcome',
    ]);

    const nonModUser = makeUser(USER_AUTHOR_ID, 'Regular Member', 'member@example.org');
    const modUser = makeUser(USER_MOD_ID, 'Forum Moderator', 'mod@example.org');

    const stampedNotifications: Date[] = [];
    const rvMock = mock.method(
      RunView.prototype,
      'RunView',
      async (params: RunViewParams): Promise<RunViewResult<Record<string, string | boolean | null> | FakeNotificationEntityRow>> => {
        if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
          return {
            Success: true,
            Results: [
              {
                ID: POST_ROOT_ID,
                ForumID: FORUM_OPEN_ID,
                Title: 'Sample Post',
                BodyMarkdown: 'Body text',
                AuthorUserID: USER_AUTHOR_ID,
                Status: 'Published',
              },
            ],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumMembers) {
          const isMod = (params.ExtraFilter ?? '').includes(USER_MOD_ID);
          return {
            Success: true,
            Results: [
              {
                ID: 'fm-1',
                ForumID: FORUM_OPEN_ID,
                UserID: isMod ? USER_MOD_ID : USER_AUTHOR_ID,
                ForumRoleTypeID: isMod ? ROLE_MOD_ID : ROLE_CONTRIB_ID,
                Status: 'Active',
              },
            ],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumRoleTypes) {
          const isMod = (params.ExtraFilter ?? '').includes(ROLE_MOD_ID);
          return {
            Success: true,
            Results: [
              {
                ID: isMod ? ROLE_MOD_ID : ROLE_CONTRIB_ID,
                Code: isMod ? 'moderator' : 'contributor',
                Name: isMod ? 'Moderator' : 'Contributor',
                CanConfigureForum: false,
                CanModerateQueue: isMod,
                IsActive: true,
              },
            ],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        if (params.EntityName === 'MJ: User Notifications') {
          const field = { Name: 'ActionCompletedAt', Value: null as Date | null };
          return {
            Success: true,
            Results: [
              {
                ID: 'notif-1',
                ResourceRecordID: FLAG_1_ID,
                ActionCompletedAt: null,
                Fields: [field],
                Save: async () => {
                  if (field.Value) stampedNotifications.push(field.Value);
                  return true;
                },
              },
            ],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        return { Success: true, Results: [], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' };
      },
    );

    const superSaveMock = mock.method(BaseEntity.prototype, 'Save', async () => true);

    try {
      // Non-moderator tries to dismiss a flag -> MUST fail validation!
      const blockedFlag = new ForumPostFlagServerEntity(entityInfo);
      blockedFlag.ContextCurrentUser = nonModUser;
      blockedFlag.NewRecord();
      blockedFlag.ID = FLAG_1_ID;
      blockedFlag.PostID = POST_ROOT_ID;
      blockedFlag.ReasonCategory = 'Spam';
      blockedFlag.Status = 'Dismissed';
      const blockedVal = await blockedFlag.ValidateAsync();
      assert.equal(blockedVal.Success, false);
      assert.ok(blockedVal.Errors.some((e) => /moderator/i.test(e.Message)));

      // Moderator dismisses flag -> passes validation, auto-populates ResolvedByUserID/ResolutionOutcome, and stamps ActionCompletedAt!
      const modFlag = new ForumPostFlagServerEntity(entityInfo);
      modFlag.ContextCurrentUser = modUser;
      modFlag.NewRecord();
      modFlag.ID = FLAG_1_ID;
      modFlag.PostID = POST_ROOT_ID;
      modFlag.ReasonCategory = 'Spam';
      modFlag.Status = 'Dismissed';
      const modVal = await modFlag.ValidateAsync();
      assert.equal(modVal.Success, true, modVal.Errors.map((e) => e.Message).join('; '));
      assert.equal(modFlag.ResolvedByUserID, USER_MOD_ID);
      assert.equal(modFlag.ResolutionOutcome, 'Dismissed');

      const saved = await modFlag.Save();
      assert.equal(saved, true);
      assert.equal(stampedNotifications.length, 1);

      // Verify ForumPostServerEntity & ForumAnswerPostServerEntity export cleanly
      assert.equal(typeof ForumPostServerEntity, 'function');
      assert.equal(typeof ForumAnswerPostServerEntity, 'function');
      assert.equal(typeof EntityField, 'function');
    } finally {
      rvMock.mock.restore();
      superSaveMock.mock.restore();
    }
  });
});
