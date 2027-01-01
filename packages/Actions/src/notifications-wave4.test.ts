import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, it, mock } from 'node:test';
import { Metadata, RunView, UserInfo, type RunViewParams, type RunViewResult } from '@memberjunction/core';
import { RunActionParams } from '@memberjunction/actions-base';
import { NotificationEngine, type NotificationResult, type SendNotificationParams } from '@memberjunction/notifications';
import {
  COMMUNITY_MODERATION_CARD_DRIVER_KEY,
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  COMMUNITY_NOTIFICATION_TYPE_NAMES,
  ClearCommunityNotificationDispatchLedger,
} from '@mj-biz-apps/community-core';
import { COMMUNITY_ENTITY_NAMES } from '@mj-biz-apps/community-entities';
import {
  ClearDigestReplyTokenRegistry,
  CommunityTestCommunicationProvider,
  ModerationEscalationAction,
  ProcessInboundDigestReplyAction,
  SendPersonalizedCommunityDigestAction,
} from '../dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../../..');
const METADATA_ROOT = join(REPO_ROOT, 'metadata');

const SPACE_ID = '99999999-9999-4999-8999-999999999911';
const FORUM_ID = '11111111-1111-4111-8111-111111111122';
const POST_ID = '22222222-2222-4222-8222-222222222233';
const FLAG_ID = '33333333-3333-4333-8333-333333333344';
const MEMBER_ID = '44444444-4444-4444-8444-444444444455';
const MOD_ID = '55555555-5555-4555-8555-555555555566';
const ADMIN_ID = '66666666-6666-4666-8666-666666666677';
const ROLE_MEMBER_ID = '77777777-7777-4777-8777-777777777701';
const ROLE_MOD_ID = '77777777-7777-4777-8777-777777777702';
const ROLE_ADMIN_ID = '77777777-7777-4777-8777-777777777703';
const SPACE_ROLE_ID = '88888888-8888-4888-8888-888888888801';

interface NotificationTypeMetadataEntry {
  primaryKey: { ID: string };
  fields: {
    Name: string;
    Description: string;
    DefaultInApp: boolean;
    DefaultEmail: boolean;
    DefaultSMS: boolean;
    AllowUserPreference: boolean;
    Icon: string;
    Color: string;
    AutoExpireDays: number;
    Priority: number;
    DefaultPriority: string;
    DefaultNeedsAction: boolean;
    CardDriverClass?: string | null;
    WrapInBrandKit: boolean;
  };
}

interface CapturedSentNotification {
  userId: string;
  typeNameOrId: string;
  title: string;
  message: string;
  priority?: string;
  needsAction?: boolean;
  resourceRecordId?: string;
  forceDeliveryChannels?: { inApp: boolean; email: boolean; sms: boolean };
  allowedDeliveryChannels?: { inApp?: boolean; email?: boolean; sms?: boolean };
  resourceConfiguration?: Record<string, string | number | boolean | null>;
}

function createUser(id: string, name: string, email: string): UserInfo {
  const user = new UserInfo();
  user.ID = id;
  user.Name = name;
  user.Email = email;
  return user;
}

afterEach(() => {
  ClearCommunityNotificationDispatchLedger();
  ClearDigestReplyTokenRegistry();
  CommunityTestCommunicationProvider.ClearSentMessages();
});

describe('Wave 4B Metadata — MJ: User Notification Types & directoryOrder', () => {
  it('ships all 4 required Community notification types with Edge 10 fields and directoryOrder registration', () => {
    const rootSync = JSON.parse(readFileSync(join(METADATA_ROOT, '.mj-sync.json'), 'utf8')) as {
      directoryOrder?: string[];
    };
    assert.ok(
      rootSync.directoryOrder?.includes('notification-types'),
      'metadata/.mj-sync.json directoryOrder must include "notification-types"',
    );

    const typeSync = JSON.parse(
      readFileSync(join(METADATA_ROOT, 'notification-types', '.mj-sync.json'), 'utf8'),
    ) as { entity: string; filePattern: string };
    assert.equal(typeSync.entity, 'MJ: User Notification Types');

    const records = JSON.parse(
      readFileSync(join(METADATA_ROOT, 'notification-types', '.community-notification-types.json'), 'utf8'),
    ) as NotificationTypeMetadataEntry[];
    assert.equal(records.length, 4);

    const byName = new Map(records.map((r) => [r.fields.Name, r]));

    const mod = byName.get(COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation);
    assert.ok(mod);
    assert.equal(mod.primaryKey.ID, COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation);
    assert.equal(mod.fields.DefaultPriority, 'High');
    assert.equal(mod.fields.Priority, 5);
    assert.equal(mod.fields.DefaultNeedsAction, true);
    assert.equal(mod.fields.DefaultInApp, true);
    assert.equal(mod.fields.DefaultEmail, true);
    assert.equal(mod.fields.DefaultSMS, false);
    assert.equal(mod.fields.Icon, 'fa-flag');
    assert.equal(mod.fields.Color, '#C62828');
    assert.equal(mod.fields.CardDriverClass, COMMUNITY_MODERATION_CARD_DRIVER_KEY);
    assert.equal(mod.fields.WrapInBrandKit, true);

    const reply = byName.get(COMMUNITY_NOTIFICATION_TYPE_NAMES.PostReplyAndAnswer);
    assert.ok(reply);
    assert.equal(reply.primaryKey.ID, COMMUNITY_NOTIFICATION_TYPE_IDS.PostReplyAndAnswer);
    assert.equal(reply.fields.DefaultPriority, 'Normal');
    assert.equal(reply.fields.Priority, 10);
    assert.equal(reply.fields.DefaultNeedsAction, false);
    assert.equal(reply.fields.DefaultEmail, false);
    assert.equal(reply.fields.Icon, 'fa-comment-dots');
    assert.equal(reply.fields.Color, '#264FAF');
    assert.equal(reply.fields.WrapInBrandKit, true);

    const mention = byName.get(COMMUNITY_NOTIFICATION_TYPE_NAMES.Mention);
    assert.ok(mention);
    assert.equal(mention.primaryKey.ID, COMMUNITY_NOTIFICATION_TYPE_IDS.Mention);
    assert.equal(mention.fields.DefaultPriority, 'Normal');
    assert.equal(mention.fields.Priority, 10);
    assert.equal(mention.fields.DefaultNeedsAction, true);
    assert.equal(mention.fields.DefaultEmail, false);
    assert.equal(mention.fields.Icon, 'fa-at');
    assert.equal(mention.fields.Color, '#264FAF');
    assert.equal(mention.fields.WrapInBrandKit, true);

    const digest = byName.get(COMMUNITY_NOTIFICATION_TYPE_NAMES.PersonalizedDigest);
    assert.ok(digest);
    assert.equal(digest.primaryKey.ID, COMMUNITY_NOTIFICATION_TYPE_IDS.PersonalizedDigest);
    assert.equal(digest.fields.DefaultPriority, 'Low');
    assert.equal(digest.fields.Priority, 20);
    assert.equal(digest.fields.DefaultNeedsAction, false);
    assert.equal(digest.fields.DefaultInApp, true);
    assert.equal(digest.fields.DefaultEmail, true);
    assert.equal(digest.fields.Icon, 'fa-newspaper');
    assert.equal(digest.fields.Color, '#00897B');
    assert.equal(digest.fields.WrapInBrandKit, true);
  });
});

describe('SendPersonalizedCommunityDigestAction — Unified Inbox Bridge & Reply-To Preservation', () => {
  it('bridges internal MJ users via NotificationEngine while preserving Reply-To token for ProcessInboundDigestReplyAction and honoring email preferences', async () => {
    const sentNotifs: CapturedSentNotification[] = [];
    const configMock = mock.method(NotificationEngine.prototype, 'Config', async () => undefined);
    const sendMock = mock.method(
      NotificationEngine.prototype,
      'SendNotification',
      async (params: SendNotificationParams): Promise<NotificationResult> => {
        sentNotifs.push(params as CapturedSentNotification);
        return {
          success: true,
          inAppNotificationId: `digest-inapp-${sentNotifs.length}`,
          deliveryChannels: { inApp: true, email: false, sms: false },
        };
      },
    );

    let emailOptOut = false;
    const savedReplies: Array<{ BodyMarkdown: string; RootPostID: string | null }> = [];

    const rvHandler = async (params: RunViewParams): Promise<RunViewResult<Record<string, string | number | boolean | null>>> => {
      if (params.EntityName === 'MJ: User Notification Preferences') {
        return {
          Success: true,
          Results: emailOptOut
            ? [{ ID: 'pref-1', UserID: MEMBER_ID, Enabled: true, InAppEnabled: true, EmailEnabled: false }]
            : [],
          RowCount: emailOptOut ? 1 : 0,
          TotalRowCount: emailOptOut ? 1 : 0,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.Forums) {
        return {
          Success: true,
          Results: [
            {
              ID: FORUM_ID,
              SpaceID: SPACE_ID,
              Name: 'Tax Policy',
              Slug: 'tax-policy',
              Status: 'Active',
              VisibilityBand: 'Shared',
              InheritsSpaceMembers: true,
              PostingPolicy: 'Open',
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
              ID: POST_ID,
              ForumID: FORUM_ID,
              RootPostID: null,
              ReplyDepth: 0,
              Title: '2027 State Nexus Updates',
              BodyMarkdown: 'Updated economic nexus thresholds for 2027.',
              SummaryMarkdown: 'Summary of 2027 nexus thresholds.',
              AuthorUserID: MOD_ID,
              VisibilityBand: 'Shared',
              Status: 'Published',
              IsLocked: false,
              ReplyCount: 3,
              ReactionScore: 10,
              LastActivityAt: '2026-12-30T10:00:00.000Z',
            },
          ],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === 'MJ: Users') {
        return {
          Success: true,
          Results: [{ ID: MEMBER_ID, Name: 'Alice Member', Email: 'alice@example.org' }],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === 'MJ_BizApps_Collaboration: Spaces') {
        return {
          Success: true,
          Results: [{ ID: SPACE_ID, ParentID: null, InheritsMembership: false, ClosedAt: null }],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === 'MJ_BizApps_Collaboration: Space Members') {
        return {
          Success: true,
          Results: [{ ID: 'sm-1', SpaceID: SPACE_ID, UserID: MEMBER_ID, SpaceRoleTypeID: SPACE_ROLE_ID, Status: 'Active' }],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === 'MJ_BizApps_Collaboration: Space Role Types') {
        return {
          Success: true,
          Results: [{ ID: SPACE_ROLE_ID, CanSeeTeamBand: false, CanContribute: true, IsActive: true }],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumRoleTypes) {
        return {
          Success: true,
          Results: [
            {
              ID: ROLE_MEMBER_ID,
              Name: 'Member',
              CanConfigureForum: false,
              CanModerateQueue: false,
              CanCreateRootPost: true,
              CanReply: true,
              IsActive: true,
            },
          ],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      return { Success: true, Results: [], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' };
    };

    const rvMock = mock.method(RunView.prototype, 'RunView', rvHandler);
    const rvsMock = mock.method(RunView.prototype, 'RunViews', async (list: RunViewParams[]) =>
      Promise.all(list.map((q) => rvHandler(q))),
    );
    const entityMock = mock.method(Metadata.prototype, 'GetEntityObject', async () => {
      const rec = {
        ID: '99999999-aaaa-4aaa-8aaa-999999999999',
        ForumID: '',
        PostTypeID: '',
        RootPostID: null as string | null,
        ParentPostID: null as string | null,
        ReplyDepth: 0,
        AuthorUserID: null as string | null,
        BodyMarkdown: '',
        VisibilityBand: 'Shared',
        Status: 'Published',
        Save: async () => {
          savedReplies.push({ BodyMarkdown: rec.BodyMarkdown, RootPostID: rec.RootPostID });
          return true;
        },
      };
      return rec as never;
    });

    try {
      const memberUser = createUser(MEMBER_ID, 'Alice Member', 'alice@example.org');
      const sendAction = new SendPersonalizedCommunityDigestAction();
      const sendParams = new RunActionParams();
      sendParams.ContextUser = memberUser;
      sendParams.Params = [
        { Name: 'AllowedForumIDs', Value: FORUM_ID, Type: 'Input' },
        { Name: 'RecipientUserIDs', Value: MEMBER_ID, Type: 'Input' },
        { Name: 'UseTestDriver', Value: 'true', Type: 'Input' },
      ];

      const res = await sendAction.Run(sendParams);
      assert.equal(res.Success, true, res.Message);

      // 1. Bridged into Unified Inbox via NotificationEngine forcing in-app ONLY (never duplicate email)
      //    and never persisting the signed Reply-To bearer token into ResourceConfiguration!
      assert.equal(sentNotifs.length, 1);
      assert.equal(sentNotifs[0].userId, MEMBER_ID);
      assert.equal(sentNotifs[0].typeNameOrId, COMMUNITY_NOTIFICATION_TYPE_NAMES.PersonalizedDigest);
      assert.equal(sentNotifs[0].priority, 'Low');
      assert.equal(sentNotifs[0].needsAction, false);
      assert.deepEqual(sentNotifs[0].forceDeliveryChannels, { inApp: true, email: false, sms: false });
      assert.deepEqual(sentNotifs[0].allowedDeliveryChannels, { email: false, sms: false });
      assert.equal(
        'replyToAddress' in (sentNotifs[0].resourceConfiguration ?? {}),
        false,
        'Signed Reply-To bearer token must never be stored in MJ: User Notifications',
      );

      // 2. Email dispatched with intact Reply-To header
      const outbox = CommunityTestCommunicationProvider.GetSentMessages();
      assert.equal(outbox.length, 1);
      assert.ok(outbox[0].replyTo && outbox[0].replyTo.startsWith('reply+'));

      // 3. Reply-To token round-trips identically through ProcessInboundDigestReplyAction
      const replyAction = new ProcessInboundDigestReplyAction();
      const replyParams = new RunActionParams();
      replyParams.ContextUser = memberUser;
      replyParams.Params = [
        { Name: 'ReplyToAddress', Value: outbox[0].replyTo, Type: 'Input' },
        { Name: 'SenderEmail', Value: 'alice@example.org', Type: 'Input' },
        { Name: 'RawBodyText', Value: 'Confirmed for Q1 filing!', Type: 'Input' },
      ];
      const replyRes = await replyAction.Run(replyParams);
      assert.equal(replyRes.Success, true, replyRes.Message);
      assert.equal(savedReplies.length, 1);
      assert.equal(savedReplies[0].RootPostID, POST_ID);
      assert.equal(savedReplies[0].BodyMarkdown, 'Confirmed for Q1 filing!');

      // 4. Honoring user EmailEnabled = false preference suppresses email while still notifying Unified Inbox
      CommunityTestCommunicationProvider.ClearSentMessages();
      sentNotifs.length = 0;
      emailOptOut = true;
      const optOutRes = await sendAction.Run(sendParams);
      assert.equal(optOutRes.Success, true, optOutRes.Message);
      assert.equal(sentNotifs.length, 1, 'In-app Unified Inbox digest should still be delivered');
      assert.equal(
        CommunityTestCommunicationProvider.GetSentMessages().length,
        0,
        'Email must be suppressed when user opted out of Personalized Digest email',
      );
    } finally {
      configMock.mock.restore();
      sendMock.mock.restore();
      rvMock.mock.restore();
      rvsMock.mock.restore();
      entityMock.mock.restore();
    }
  });
});

describe('ModerationEscalationAction — Moderator Notifications, AuthZ & ActionCompletedAt', () => {
  it('enforces moderator auth on moderator_card escalation, stamps ActionCompletedAt, and notifies forum admins', async () => {
    const sentNotifs: CapturedSentNotification[] = [];
    const stampedIds: string[] = [];
    const configMock = mock.method(NotificationEngine.prototype, 'Config', async () => undefined);
    const sendMock = mock.method(
      NotificationEngine.prototype,
      'SendNotification',
      async (params: SendNotificationParams): Promise<NotificationResult> => {
        sentNotifs.push(params as CapturedSentNotification);
        return {
          success: true,
          inAppNotificationId: `mod-notif-${sentNotifs.length}`,
          deliveryChannels: { inApp: true, email: true, sms: false },
        };
      },
    );

    const rvHandler = async (params: RunViewParams): Promise<RunViewResult<Record<string, string | boolean | null | Array<{ Name: string; Value: Date | null }> | (() => Promise<boolean>)>>> => {
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
        return {
          Success: true,
          Results: [
            {
              ID: POST_ID,
              ForumID: FORUM_ID,
              AuthorUserID: MEMBER_ID,
              Title: 'Suspicious credential post',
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
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPostFlags) {
        return {
          Success: true,
          Results: [
            {
              ID: FLAG_ID,
              PostID: POST_ID,
              ReasonCategory: 'Needs Redaction',
              ReasonDetails: 'Initial flag',
              Status: 'Open',
            },
          ],
          RowCount: 1,
          TotalRowCount: 1,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumMembers) {
        const filter = params.ExtraFilter ?? '';
        if (filter.includes(MEMBER_ID)) {
          return {
            Success: true,
            Results: [{ UserID: MEMBER_ID, ForumRoleTypeID: ROLE_MEMBER_ID, Status: 'Active' }],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        if (filter.includes(MOD_ID)) {
          return {
            Success: true,
            Results: [{ UserID: MOD_ID, ForumRoleTypeID: ROLE_MOD_ID, Status: 'Active' }],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
          };
        }
        return {
          Success: true,
          Results: [
            { UserID: MOD_ID, ForumRoleTypeID: ROLE_MOD_ID, Status: 'Active' },
            { UserID: ADMIN_ID, ForumRoleTypeID: ROLE_ADMIN_ID, Status: 'Active' },
          ],
          RowCount: 2,
          TotalRowCount: 2,
          ExecutionTime: 1,
          ErrorMessage: '',
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumRoleTypes) {
        const filter = params.ExtraFilter ?? '';
        const all = [
          { ID: ROLE_MEMBER_ID, CanConfigureForum: false, CanModerateQueue: false, IsActive: true },
          { ID: ROLE_MOD_ID, CanConfigureForum: false, CanModerateQueue: true, IsActive: true },
          { ID: ROLE_ADMIN_ID, CanConfigureForum: true, CanModerateQueue: true, IsActive: true },
        ];
        const filtered = all.filter((r) => filter.includes(r.ID));
        return {
          Success: true,
          Results: filtered.length > 0 ? filtered : all,
          RowCount: filtered.length > 0 ? filtered.length : all.length,
          TotalRowCount: filtered.length > 0 ? filtered.length : all.length,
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
              ID: 'existing-mod-notif',
              ResourceRecordID: FLAG_ID,
              Fields: [field],
              Save: async () => {
                if (field.Value) stampedIds.push(FLAG_ID);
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
    };

    const rvMock = mock.method(RunView.prototype, 'RunView', rvHandler);
    const rvsMock = mock.method(RunView.prototype, 'RunViews', async (list: RunViewParams[]) =>
      Promise.all(list.map((q) => rvHandler(q))),
    );
    const entityMock = mock.method(Metadata.prototype, 'GetEntityObject', async () => ({
      ID: FLAG_ID,
      ReasonDetails: 'Initial flag',
      Save: async () => true,
    }) as never);

    try {
      const action = new ModerationEscalationAction();

      // Non-moderator attempting moderator_card escalation MUST be rejected with FORBIDDEN
      const nonModParams = new RunActionParams();
      nonModParams.ContextUser = createUser(MEMBER_ID, 'Regular Member', 'member@example.org');
      nonModParams.Params = [
        { Name: 'PostID', Value: POST_ID, Type: 'Input' },
        { Name: 'FlagID', Value: FLAG_ID, Type: 'Input' },
        { Name: 'EscalationSource', Value: 'moderator_card', Type: 'Input' },
      ];
      const forbiddenRes = await action.Run(nonModParams);
      assert.equal(forbiddenRes.Success, false);
      assert.equal(forbiddenRes.ResultCode, 'FORBIDDEN');
      assert.equal(stampedIds.length, 0);
      assert.equal(sentNotifs.length, 0);

      // Active moderator escalating from card -> stamps ActionCompletedAt & notifies forum admin (excluding acting mod)
      const modParams = new RunActionParams();
      modParams.ContextUser = createUser(MOD_ID, 'Moderator One', 'mod@example.org');
      modParams.Params = [
        { Name: 'PostID', Value: POST_ID, Type: 'Input' },
        { Name: 'FlagID', Value: FLAG_ID, Type: 'Input' },
        { Name: 'EscalationSource', Value: 'moderator_card', Type: 'Input' },
        { Name: 'ModeratorNote', Value: 'Needs legal redaction approval', Type: 'Input' },
      ];
      const escRes = await action.Run(modParams);
      assert.equal(escRes.Success, true, escRes.Message);
      assert.equal(escRes.ResultCode, 'ESCALATED');
      assert.equal(stampedIds.length, 1);
      assert.equal(sentNotifs.length, 1);
      assert.equal(sentNotifs[0].userId, ADMIN_ID);
      assert.equal(sentNotifs[0].typeNameOrId, COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation);
      assert.equal(sentNotifs[0].priority, 'High');
      assert.equal(sentNotifs[0].needsAction, true);
      assert.equal(sentNotifs[0].resourceConfiguration?.['escalated'], true);
      // M1: Needs Redaction must withhold raw secret from notification message & excerpt
      assert.equal(sentNotifs[0].message.includes('Sup3rSecret'), false);
      assert.equal(String(sentNotifs[0].resourceConfiguration?.['postExcerpt'] ?? '').includes('Sup3rSecret'), false);

      // Stale card referencing a non-open FlagID must fail with FLAG_ALREADY_RESOLVED (never silently create new flag)
      const staleParams = new RunActionParams();
      staleParams.ContextUser = createUser(MOD_ID, 'Moderator One', 'mod@example.org');
      staleParams.Params = [
        { Name: 'PostID', Value: POST_ID, Type: 'Input' },
        { Name: 'FlagID', Value: '33333333-3333-4333-8333-333333333399', Type: 'Input' },
        { Name: 'EscalationSource', Value: 'moderator_card', Type: 'Input' },
      ];
      const staleRes = await action.Run(staleParams);
      assert.equal(staleRes.Success, false);
      assert.equal(staleRes.ResultCode, 'FLAG_ALREADY_RESOLVED');
    } finally {
      configMock.mock.restore();
      sendMock.mock.restore();
      rvMock.mock.restore();
      rvsMock.mock.restore();
      entityMock.mock.restore();
    }
  });
});
