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
  ClearCommunityNotificationDispatchLedger,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  ForumAnswerPostServerEntity,
  ForumPostFlagServerEntity,
  ForumPostServerEntity,
  NotifyModerationEscalation,
  NotifyPostReplyAndMentions,
  StampCommunityNotificationsActionCompleted,
} from '../dist/index.js';

const SPACE_1_ID = '00000000-1111-4111-8111-000000000001';
const FORUM_OPEN_ID = '11111111-1111-4111-8111-111111111101';
const FORUM_PRIVATE_ID = '11111111-1111-4111-8111-111111111102';
const POST_ROOT_ID = '22222222-2222-4222-8222-222222222201';
const POST_REPLY_ID = '22222222-2222-4222-8222-222222222202';
const FLAG_1_ID = '33333333-3333-4333-8333-333333333301';
const USER_ACTOR_ID = '44444444-4444-4444-8444-444444444401';
const USER_AUTHOR_ID = '44444444-4444-4444-8444-444444444402';
const USER_FOLLOWER_ID = '44444444-4444-4444-8444-444444444403';
const USER_MENTIONED_ID = '44444444-4444-4444-8444-444444444404';
const USER_MOD_ID = '44444444-4444-4444-8444-444444444405';
const USER_OUTSIDER_ID = '44444444-4444-4444-8444-444444444406';
const ROLE_MOD_ID = '55555555-5555-4555-8555-555555555501';
const ROLE_CONTRIB_ID = '55555555-5555-4555-8555-555555555502';
const SPACE_ROLE_TEAM_ID = '66666666-6666-4666-8666-666666666601';
const SPACE_ROLE_SHARED_ID = '66666666-6666-4666-8666-666666666602';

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
      AllowUpdateAPI: true,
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

describe('CommunityNotificationService — Reply, Mention Dedup, Team-Band Privacy & ActionCompletedAt', () => {
  it('deduplicates reply/mention recipients, excludes actor, and enforces Space/PrivateForum/Team-band privacy', async () => {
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
              SpaceID: SPACE_1_ID,
              Name: isPrivate ? 'Board Private' : 'General Q&A',
              VisibilityBand: isPrivate ? 'PrivateForum' : 'Shared',
              InheritsSpaceMembers: !isPrivate,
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
      if (params.EntityName === 'MJ_BizApps_Collaboration: Space Members') {
        // Alice & Bob have Team band; Follower has Shared only; Outsider is NOT a Space member!
        return {
          Success: true,
          Results: [
            { UserID: USER_AUTHOR_ID, SpaceRoleTypeID: SPACE_ROLE_TEAM_ID, Status: 'Active' },
            { UserID: USER_MENTIONED_ID, SpaceRoleTypeID: SPACE_ROLE_TEAM_ID, Status: 'Active' },
            { UserID: USER_FOLLOWER_ID, SpaceRoleTypeID: SPACE_ROLE_SHARED_ID, Status: 'Active' },
          ],
          RowCount: 3,
          TotalRowCount: 3,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === 'MJ_BizApps_Collaboration: Space Role Types') {
        return {
          Success: true,
          Results: [
            { ID: SPACE_ROLE_TEAM_ID, CanSeeTeamBand: true, IsActive: true },
          ],
          RowCount: 1,
          TotalRowCount: 1,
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
      // 1. Reply mentions root author (@alice.author), @bob.mentioned, @eve.outsider (not a Space member!), and self (@actor)
      const res = await NotifyPostReplyAndMentions(
        {
          postId: POST_REPLY_ID,
          forumId: FORUM_OPEN_ID,
          rootPostId: POST_ROOT_ID,
          parentPostId: POST_ROOT_ID,
          authorUserId: USER_ACTOR_ID,
          authorName: 'Actor User',
          bodyMarkdown: 'Great point @alice.author, @bob.mentioned, @eve.outsider! Also @actor self-tag.',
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

      // Outsider & actor NEVER notified
      assert.equal(engineStub.sent.filter((n) => n.userId === USER_OUTSIDER_ID).length, 0);
      assert.equal(engineStub.sent.filter((n) => n.userId === USER_ACTOR_ID).length, 0);

      // 2. Team-band post MUST NOT leak to Shared-only follower!
      ClearCommunityNotificationDispatchLedger();
      engineStub.sent.length = 0;
      const teamRes = await NotifyPostReplyAndMentions(
        {
          postId: '22222222-2222-4222-8222-222222222288',
          forumId: FORUM_OPEN_ID,
          postVisibilityBand: 'Team',
          rootPostId: POST_ROOT_ID,
          parentPostId: POST_ROOT_ID,
          authorUserId: USER_ACTOR_ID,
          bodyMarkdown: 'Internal team discussion with @bob.mentioned',
        },
        actor,
      );
      assert.equal(teamRes.mentionSentCount, 1);
      assert.equal(teamRes.replySentCount, 1);
      assert.equal(engineStub.sent.some((n) => n.userId === USER_FOLLOWER_ID), false, 'Shared-only user must not receive Team-band notification');
      assert.equal(engineStub.sent.some((n) => n.userId === USER_AUTHOR_ID), true);
      assert.equal(engineStub.sent.some((n) => n.userId === USER_MENTIONED_ID), true);

      // 3. PrivateForum: mentioning outsider (@eve.outsider) MUST NOT notify them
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

  it('stamps ActionCompletedAt via RunView(entity_object) and respects excludeNotificationIds', async () => {
    const moderator = makeUser(USER_MOD_ID, 'Mod User', 'mod@example.org');
    const savedIds: string[] = [];
    const field1 = { Name: 'ActionCompletedAt', Value: null as Date | null };
    const field2 = { Name: 'ActionCompletedAt', Value: null as Date | null };
    const fakeRows: FakeNotificationEntityRow[] = [
      {
        ID: '99999999-9999-4999-8999-999999999901',
        ResourceRecordID: FLAG_1_ID,
        ActionCompletedAt: null,
        Fields: [field1],
        Save: async () => {
          savedIds.push('99999999-9999-4999-8999-999999999901');
          return true;
        },
      },
      {
        ID: '99999999-9999-4999-8999-999999999902',
        ResourceRecordID: FLAG_1_ID,
        ActionCompletedAt: null,
        Fields: [field2],
        Save: async () => {
          savedIds.push('99999999-9999-4999-8999-999999999902');
          return true;
        },
      },
    ];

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
          Results: fakeRows,
          RowCount: 2,
          TotalRowCount: 2,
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
        excludeNotificationIds: ['99999999-9999-4999-8999-999999999902'],
        contextUser: moderator,
        completedAt,
      });

      assert.equal(stamped, 1);
      assert.deepEqual(savedIds, ['99999999-9999-4999-8999-999999999901']);
      assert.equal(field1.Value?.toISOString(), completedAt.toISOString());
      assert.equal(field2.Value, null);
      assert.ok(capturedFilter.includes(FLAG_1_ID));
      assert.ok(capturedFilter.includes('ActionCompletedAt IS NULL'));
    } finally {
      rvMock.mock.restore();
    }
  });

  it('notifies forum moderators on Needs Redaction while withholding raw post secret excerpts', async () => {
    const engineStub = stubNotificationEngine();
    const reporter = makeUser(USER_ACTOR_ID, 'Reporter', 'reporter@example.org');

    let capturedMembersFilter = '';
    const rvMock = mock.method(
      RunView.prototype,
      'RunView',
      async (params: RunViewParams): Promise<RunViewResult<Record<string, string | boolean>>> => {
        if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumRoleTypes) {
          return {
            Success: true,
            Results: [
              { ID: ROLE_MOD_ID, CanConfigureForum: false, CanModerateQueue: true, IsActive: true },
            ],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumMembers) {
          capturedMembersFilter = params.ExtraFilter ?? '';
          return {
            Success: true,
            Results: [
              { UserID: USER_MOD_ID, ForumRoleTypeID: ROLE_MOD_ID, Status: 'Active' },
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

    try {
      const sentCount = await NotifyModerationEscalation(
        {
          flagId: FLAG_1_ID,
          postId: POST_ROOT_ID,
          forumId: FORUM_OPEN_ID,
          forumName: 'General Q&A',
          postTitle: 'Credential Leak',
          postBodyMarkdown: 'DB_PASSWORD=Sup3rSecretValue!',
          reasonCategory: 'Needs Redaction',
          reasonDetails: 'Contains DB_PASSWORD=Sup3rSecretValue!',
          severity: 'critical',
          recommendedAction: 'recommend_redaction',
          reporterName: 'Reporter',
        },
        reporter,
      );

      assert.equal(sentCount, 1);
      assert.ok(capturedMembersFilter.includes('ForumRoleTypeID IN'), 'Moderator query must filter by moderator role IDs');
      assert.equal(engineStub.sent.length, 1);
      assert.equal(engineStub.sent[0].userId, USER_MOD_ID);
      assert.equal(engineStub.sent[0].typeNameOrId, COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation);
      assert.equal(engineStub.sent[0].priority, 'High');
      assert.equal(engineStub.sent[0].needsAction, true);
      // M1 invariant: raw secret MUST NOT be leaked into notification message or resourceConfiguration!
      assert.equal(engineStub.sent[0].message.includes('Sup3rSecretValue'), false);
      assert.equal(String(engineStub.sent[0].resourceConfiguration?.['postExcerpt'] ?? '').includes('Sup3rSecretValue'), false);
      assert.equal(String(engineStub.sent[0].resourceConfiguration?.['reasonDetails'] ?? '').includes('Sup3rSecretValue'), false);
    } finally {
      rvMock.mock.restore();
      engineStub.restore();
    }
  });
});

describe('ForumPostFlagServerEntity — Moderator AuthZ, Concurrency Guard & ActionCompletedAt', () => {
  it('enforces moderator auth, overwrites ResolvedByUserID server-side, rejects overwriting already-resolved flags, and stamps ActionCompletedAt', async () => {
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
      // 1. Non-moderator tries to dismiss a flag -> MUST fail validation!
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

      // 2. Moderator dismisses flag -> passes validation, forces ResolvedByUserID to caller (ignoring spoofed ID), stamps ActionCompletedAt!
      const modFlag = new ForumPostFlagServerEntity(entityInfo);
      modFlag.ContextCurrentUser = modUser;
      modFlag.NewRecord();
      modFlag.ID = FLAG_1_ID;
      modFlag.PostID = POST_ROOT_ID;
      modFlag.ReasonCategory = 'Spam';
      modFlag.Status = 'Dismissed';
      modFlag.ResolvedByUserID = USER_AUTHOR_ID; // Attempted spoof must be overwritten
      const modVal = await modFlag.ValidateAsync();
      assert.equal(modVal.Success, true, modVal.Errors.map((e) => e.Message).join('; '));
      assert.equal(modFlag.ResolvedByUserID, USER_MOD_ID);
      assert.equal(modFlag.ResolutionOutcome, 'Dismissed');

      const saved = await modFlag.Save();
      assert.equal(saved, true);
      assert.equal(stampedNotifications.length, 1);

      // 3. Stale/concurrent moderator trying to overwrite an already-resolved flag -> MUST fail validation!
      const existingResolved = new ForumPostFlagServerEntity(entityInfo);
      existingResolved.ContextCurrentUser = modUser;
      await existingResolved.LoadFromData({
        ID: FLAG_1_ID,
        PostID: POST_ROOT_ID,
        ReasonCategory: 'Spam',
        Status: 'ActionTaken',
        ResolutionOutcome: 'Hidden',
        ResolvedByUserID: USER_MOD_ID,
      });
      existingResolved.Status = 'Dismissed';
      existingResolved.ResolutionOutcome = 'Dismissed';
      const overwriteVal = await existingResolved.ValidateAsync();
      assert.equal(overwriteVal.Success, false);
      assert.ok(overwriteVal.Errors.some((e) => /already been resolved/i.test(e.Message)));

      assert.equal(typeof ForumPostServerEntity, 'function');
      assert.equal(typeof ForumAnswerPostServerEntity, 'function');
      assert.equal(typeof EntityField, 'function');
    } finally {
      rvMock.mock.restore();
      superSaveMock.mock.restore();
    }
  });
});
