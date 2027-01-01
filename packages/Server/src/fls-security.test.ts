import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { Metadata, ProviderBase, RunView, type CompositeKey, type RunViewParams, type UserInfo } from '@memberjunction/core';
import { COMMUNITY_ENTITY_NAMES, type IForumPostSummary } from '@mj-biz-apps/community-entities';

if (!process.env.DB_DATABASE) process.env.DB_DATABASE = 'mj_ci_unit_test';
if (!process.env.DB_USERNAME) process.env.DB_USERNAME = 'mj_ci_unit_test';
if (!process.env.DB_PASSWORD) process.env.DB_PASSWORD = 'mj_ci_unit_test_placeholder';

const {
  CommunityAttachmentServerService,
  CommunityGraduationResolver,
  CommunityPublicEdgeService,
} = await import('../dist/index.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..');

const SPACE_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_USER_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const RESTRICTED_USER_ID = 'aaaaaaaa-0000-4000-8000-000000000002';
const AUTHOR_USER_ID = 'aaaaaaaa-0000-4000-8000-000000000003';
const SHARED_FORUM_ID = 'bbbbbbbb-1111-4111-8111-111111111111';
const PRIVATE_FORUM_ID = 'bbbbbbbb-2222-4222-8222-222222222222';
const MEMBER_ROLE_ID = 'cccccccc-1111-4111-8111-111111111111';
const QUESTION_POST_ID = 'dddddddd-1111-4111-8111-111111111111';
const ANSWER_POST_ID = 'dddddddd-2222-4222-8222-222222222222';
const SHARED_POST_ID = 'dddddddd-3333-4333-8333-333333333333';
const TEAM_POST_ID = 'dddddddd-4444-4444-8444-444444444444';
const PRIVATE_POST_ID = 'dddddddd-5555-4555-8555-555555555555';
const SHARED_SPACE_ITEM_ID = 'eeeeeeee-1111-4111-8111-111111111111';
const TEAM_SPACE_ITEM_ID = 'eeeeeeee-2222-4222-8222-222222222222';
const PRIVATE_SPACE_ITEM_ID = 'eeeeeeee-3333-4333-8333-333333333333';
const FILE_ID_SHARED = 'ffffffff-1111-4111-8111-111111111111';
const ENTITY_FILES_ID = '99999999-2222-4222-8222-222222222222';

function walkServerTs(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.turbo' || name === 'generated') {
      continue;
    }
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walkServerTs(full, out);
    } else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

function makeUser(id: string, name: string): UserInfo {
  return { ID: id, Name: name, Email: `${name.toLowerCase()}@example.com`, UserRoles: [] } as UserInfo;
}

const RESTRICTED_USER = makeUser(RESTRICTED_USER_ID, 'RestrictedReader');

describe('Field-Level Security (FLS) & restricted-user enforcement on real paths', () => {
  it('verifies MJ Core ProviderBase.ApplyFieldSecurityProjection honors FieldLevelSecurityApplies on IS-A children', () => {
    // IS-A child entity: own EnableFieldLevelSecurity is FALSE, yet FieldLevelSecurityApplies
    // (and MJ next's EffectiveReadFieldSecurityApplies) is TRUE because an ancestor carries
    // field-level denials.
    const inheritedFlsEntity = {
      Name: 'MJ_BizApps_Community: Forum Question Posts',
      EnableFieldLevelSecurity: false,
      FieldLevelSecurityApplies: true,
      EffectiveReadFieldSecurityApplies: true,
      GetDeniedReadFields(user: UserInfo): Set<string> {
        if (user.ID === RESTRICTED_USER_ID) {
          return new Set(['inboundemailalias', 'internalmoderationnotes']);
        }
        return new Set();
      },
      GetEffectiveDeniedReadFields(user: UserInfo): Set<string> {
        return this.GetDeniedReadFields(user);
      },
    };

    const fakeProvider = Object.create(ProviderBase.prototype) as ProviderBase & {
      ResolveRunViewEntitySync: () => typeof inheritedFlsEntity;
    };
    fakeProvider.ResolveRunViewEntitySync = () => inheritedFlsEntity;

    const rawRows = [
      {
        ID: QUESTION_POST_ID,
        Title: 'Visible Question',
        InboundEmailAlias: 'secret@internal.local',
        InternalModerationNotes: 'Trust & Safety flag',
      },
    ];

    const projected = fakeProvider.ApplyFieldSecurityProjection(
      rawRows,
      { EntityName: inheritedFlsEntity.Name, ResultType: 'simple' },
      RESTRICTED_USER,
    );

    assert.equal(projected.length, 1);
    assert.equal(projected[0].ID, QUESTION_POST_ID);
    assert.equal(projected[0].Title, 'Visible Question');
    assert.equal('InboundEmailAlias' in projected[0], false);
    assert.equal('InternalModerationNotes' in projected[0], false);
  });

  it('enforces authenticated contextUser and UUID validation on CommunityGraduationResolver mutations', async () => {
    const resolver = new CommunityGraduationResolver();
    const unauthContext = { userPayload: undefined };

    const gradUnauth = await resolver.GraduateCommunityThread(
      {
        RootPostID: QUESTION_POST_ID,
        TargetSpaceTypeCode: 'working-group',
        TargetSpaceName: 'WG',
      },
      unauthContext,
    );
    assert.equal(gradUnauth.Success, false);
    assert.match(gradUnauth.ErrorMessage ?? '', /authenticated user/i);

    const canonUnauth = await resolver.PromoteCommunityAnswerToCanon(
      { QuestionPostID: QUESTION_POST_ID, CanonAnswerPostID: ANSWER_POST_ID },
      unauthContext,
    );
    assert.equal(canonUnauth.Success, false);
    assert.match(canonUnauth.ErrorMessage ?? '', /authenticated user/i);

    const reactUnauth = await resolver.ToggleCommunityPostReaction(
      { PostID: QUESTION_POST_ID, ReactionType: 'Upvote' },
      unauthContext,
    );
    assert.equal(reactUnauth.Success, false);
    assert.match(reactUnauth.ErrorMessage ?? '', /authenticated user/i);

    // Malformed contextUser.ID must fail UUID validation instead of interpolating into ExtraFilter
    const resolverWithBadUserId = Object.create(resolver) as InstanceType<typeof CommunityGraduationResolver> & {
      GetUserFromPayload: () => UserInfo;
    };
    resolverWithBadUserId.GetUserFromPayload = () =>
      ({ ID: "' OR '1'='1", Name: 'Attacker', Email: 'a@b.c', UserRoles: [] }) as UserInfo;

    const sqlInjAttempt = await resolverWithBadUserId.ToggleCommunityPostReaction(
      { PostID: QUESTION_POST_ID, ReactionType: 'Upvote' },
      unauthContext,
    );
    assert.equal(sqlInjAttempt.Success, false);
    assert.match(sqlInjAttempt.ErrorMessage ?? '', /UUID|contextUser\.ID/i);
  });

  it('returns Success: false with LatestResult.CompleteMessage when reaction.Save() or reaction.Delete() is denied for a restricted user', async () => {
    const resolver = new CommunityGraduationResolver() as InstanceType<typeof CommunityGraduationResolver> & {
      GetUserFromPayload: () => UserInfo;
    };
    resolver.GetUserFromPayload = () => RESTRICTED_USER;

    const seenRunViewParams: RunViewParams[] = [];
    const seenRunViewUsers: Array<UserInfo | undefined> = [];
    const seenEntityUsers: Array<UserInfo | undefined> = [];
    let existingReactionIds: Array<{ ID: string }> = [];

    const rvMock = mock.method(RunView.prototype, 'RunView', async (params: RunViewParams, user?: UserInfo) => {
      seenRunViewParams.push(params);
      seenRunViewUsers.push(user);
      return { Success: true, Results: existingReactionIds };
    });

    const mdMock = mock.method(
      Metadata.prototype,
      'GetEntityObject',
      async (_entityName: string, keyOrUser?: CompositeKey | UserInfo, maybeUser?: UserInfo) => {
        const user = maybeUser ?? (keyOrUser as UserInfo | undefined);
        seenEntityUsers.push(user);
        return {
          PostID: '',
          UserID: '',
          ReactionKind: '',
          LatestResult: {
            CompleteMessage:
              existingReactionIds.length > 0
                ? 'Permission denied: muted member cannot remove reaction.'
                : 'Permission denied: caller lacks write access to forum post.',
          },
          Save: async () => false,
          Delete: async () => false,
        };
      },
    );

    try {
      // Denied Save() on create path
      existingReactionIds = [];
      const deniedSave = await resolver.ToggleCommunityPostReaction(
        { PostID: QUESTION_POST_ID, ReactionType: 'Upvote' },
        { userPayload: undefined },
      );
      assert.equal(deniedSave.Success, false);
      assert.equal(deniedSave.Reacted, undefined);
      assert.match(deniedSave.ErrorMessage ?? '', /lacks write access/i);

      // Denied Delete() on remove path
      existingReactionIds = [{ ID: ANSWER_POST_ID }];
      const deniedDelete = await resolver.ToggleCommunityPostReaction(
        { PostID: QUESTION_POST_ID, ReactionType: 'Upvote' },
        { userPayload: undefined },
      );
      assert.equal(deniedDelete.Success, false);
      assert.equal(deniedDelete.Reacted, undefined);
      assert.match(deniedDelete.ErrorMessage ?? '', /muted member cannot remove reaction/i);

      assert.equal(seenRunViewUsers.length, 2);
      assert.equal(seenEntityUsers.length, 2);
      assert.ok(seenRunViewUsers.every((u) => u === RESTRICTED_USER));
      assert.ok(seenEntityUsers.every((u) => u === RESTRICTED_USER));
      assert.ok(seenRunViewParams.every((p) => (p.ExtraFilter ?? '').includes("ReactionKind = 'Upvote'")));
      assert.ok(seenRunViewParams.every((p) => !(p.ExtraFilter ?? '').includes('ReactionType')));
    } finally {
      rvMock.mock.restore();
      mdMock.mock.restore();
    }
  });

  it('blocks a restricted contextUser from graduating threads or promoting canon answers and forwards contextUser verbatim', async () => {
    const resolver = new CommunityGraduationResolver() as InstanceType<typeof CommunityGraduationResolver> & {
      GetUserFromPayload: () => UserInfo;
    };
    resolver.GetUserFromPayload = () => RESTRICTED_USER;

    const seenEntityUsers: Array<UserInfo | undefined> = [];
    const seenRunViewUsers: Array<UserInfo | undefined> = [];

    const mdMock = mock.method(
      Metadata.prototype,
      'GetEntityObject',
      async (entityName: string, keyOrUser?: CompositeKey | UserInfo, maybeUser?: UserInfo) => {
        const user = maybeUser ?? (keyOrUser as UserInfo | undefined);
        seenEntityUsers.push(user);
        if (entityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
          return {
            ID: QUESTION_POST_ID,
            ParentPostID: null,
            ForumID: SHARED_FORUM_ID,
            AuthorUserID: AUTHOR_USER_ID, // NOT the restricted caller
            Title: 'Public Question',
            BodyMarkdown: 'Body',
            SummaryMarkdown: null,
            PromotedToSpaceID: null,
            LinkedTaskID: null,
          };
        }
        if (entityName === COMMUNITY_ENTITY_NAMES.Forums) {
          return { ID: SHARED_FORUM_ID, SpaceID: SPACE_ID, Name: 'General' };
        }
        if (entityName === COMMUNITY_ENTITY_NAMES.ForumQuestionPosts) {
          return { ID: QUESTION_POST_ID, AcceptedAnswerPostID: null, AICanonAnswerPostID: null };
        }
        if (entityName === COMMUNITY_ENTITY_NAMES.ForumAnswerPosts) {
          return {
            ID: ANSWER_POST_ID,
            QuestionPostID: QUESTION_POST_ID,
            AIEpistemicStatus: 'Novel Insight',
            IsAcceptedByAuthor: false,
          };
        }
        throw new Error(`Unexpected GetEntityObject(${entityName})`);
      },
    );

    const rvMock = mock.method(RunView.prototype, 'RunView', async (params: RunViewParams, user?: UserInfo) => {
      seenRunViewUsers.push(user);
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumMembers) {
        return { Success: true, Results: [{ ForumRoleTypeID: MEMBER_ROLE_ID }] };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumRoleTypes) {
        return { Success: true, Results: [{ CanModerateQueue: false, CanPromoteToSpace: false }] };
      }
      if (params.EntityName === 'MJ_BizApps_Collaboration: Spaces') {
        return { Success: true, Results: [{ ID: SPACE_ID, SpaceTypeID: MEMBER_ROLE_ID }] };
      }
      if (params.EntityName === 'MJ_BizApps_Collaboration: Space Types') {
        return {
          Success: true,
          Results: [
            {
              ID: MEMBER_ROLE_ID,
              Code: 'community',
              Configuration: JSON.stringify({ Children: { AllowedTypeCodes: ['working-group'] } }),
            },
          ],
        };
      }
      return { Success: true, Results: [] };
    });

    try {
      const gradResult = await resolver.GraduateCommunityThread(
        {
          RootPostID: QUESTION_POST_ID,
          TargetSpaceTypeCode: 'working-group',
          TargetSpaceName: 'Unauthorized WG',
        },
        { userPayload: undefined },
      );
      assert.equal(gradResult.Success, false);
      assert.match(gradResult.ErrorMessage ?? '', /CanPromoteToSpace/i);

      const canonResult = await resolver.PromoteCommunityAnswerToCanon(
        { QuestionPostID: QUESTION_POST_ID, CanonAnswerPostID: ANSWER_POST_ID },
        { userPayload: undefined },
      );
      assert.equal(canonResult.Success, false);
      assert.match(canonResult.ErrorMessage ?? '', /question author or a forum moderator/i);

      assert.ok(seenEntityUsers.length > 0);
      assert.ok(seenRunViewUsers.length > 0);
      assert.ok(seenEntityUsers.every((u) => u === RESTRICTED_USER));
      assert.ok(seenRunViewUsers.every((u) => u === RESTRICTED_USER));
    } finally {
      mdMock.mock.restore();
      rvMock.mock.restore();
    }
  });

  it('prevents QuerySpaceMediaLibrary from leaking Team-band, PrivateForum, or ProviderKey fields to a restricted contextUser', async () => {
    const service = new CommunityAttachmentServerService();
    const seenUsers: Array<UserInfo | undefined> = [];

    const rvBatchMock = mock.method(
      RunView.prototype,
      'RunViews',
      async (paramsList: RunViewParams[], user?: UserInfo) => {
        seenUsers.push(user);
        return paramsList.map((params) => {
          if (params.EntityName === 'MJ_BizApps_Collaboration: Spaces') {
            return { Success: true, Results: [{ ID: SPACE_ID, OwnerID: OWNER_USER_ID, Name: 'Community Space' }] };
          }
          if (params.EntityName === 'MJ_BizApps_Collaboration: Space Members') {
            return {
              Success: true,
              Results: [{ ID: 'sm-1', SpaceID: SPACE_ID, UserID: RESTRICTED_USER_ID, Band: 'Shared', Status: 'Active' }],
            };
          }
          if (params.EntityName === 'MJ: Files') {
            // ProviderKey is included here to prove the service DTO never leaks it even if present.
            return {
              Success: true,
              Results: [
                {
                  ID: FILE_ID_SHARED,
                  Name: 'public-guide.pdf',
                  ContentType: 'application/pdf',
                  ProviderKey: 's3://internal-bucket/secret-object-key',
                  Status: 'Uploaded',
                },
              ],
            };
          }
          return { Success: true, Results: [] };
        });
      },
    );

    const rvMock = mock.method(RunView.prototype, 'RunView', async (params: RunViewParams, user?: UserInfo) => {
      seenUsers.push(user);
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.Forums) {
        return {
          Success: true,
          Results: [
            {
              ID: SHARED_FORUM_ID,
              SpaceID: SPACE_ID,
              Name: 'Public Forum',
              VisibilityBand: 'Shared',
              InheritsSpaceMembers: true,
              PostingPolicy: 'Open',
              Status: 'Active',
            },
            {
              ID: PRIVATE_FORUM_ID,
              SpaceID: SPACE_ID,
              Name: 'Private Forum',
              VisibilityBand: 'PrivateForum',
              InheritsSpaceMembers: false,
              PostingPolicy: 'Open',
              Status: 'Active',
            },
          ],
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumMembers) {
        return { Success: true, Results: [] };
      }
      if (params.EntityName === 'MJ_BizApps_Collaboration: Space Items') {
        return {
          Success: true,
          Results: [
            {
              ID: SHARED_SPACE_ITEM_ID,
              SpaceID: SPACE_ID,
              EntityID: ENTITY_FILES_ID,
              RecordID: FILE_ID_SHARED,
              Band: 'Shared',
              Folder: 'Library',
              ArtifactVersionID: null,
              __mj_CreatedAt: '2026-12-01T00:00:00.000Z',
            },
            {
              ID: TEAM_SPACE_ITEM_ID,
              SpaceID: SPACE_ID,
              EntityID: ENTITY_FILES_ID,
              RecordID: FILE_ID_SHARED,
              Band: 'Team',
              Folder: 'Library',
              ArtifactVersionID: null,
              __mj_CreatedAt: '2026-12-02T00:00:00.000Z',
            },
            {
              ID: PRIVATE_SPACE_ITEM_ID,
              SpaceID: SPACE_ID,
              EntityID: ENTITY_FILES_ID,
              RecordID: FILE_ID_SHARED,
              Band: 'Shared',
              Folder: 'Library',
              ArtifactVersionID: null,
              __mj_CreatedAt: '2026-12-03T00:00:00.000Z',
            },
          ],
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPostAttachments) {
        return {
          Success: true,
          Results: [
            { ID: 'att-shared', PostID: SHARED_POST_ID, SpaceItemID: SHARED_SPACE_ITEM_ID, Caption: 'Guide', Sequence: 1 },
            { ID: 'att-team', PostID: TEAM_POST_ID, SpaceItemID: TEAM_SPACE_ITEM_ID, Caption: 'Team Secret', Sequence: 1 },
            { ID: 'att-priv', PostID: PRIVATE_POST_ID, SpaceItemID: PRIVATE_SPACE_ITEM_ID, Caption: 'Private Secret', Sequence: 1 },
          ],
        };
      }
      if (params.EntityName === COMMUNITY_ENTITY_NAMES.ForumPosts) {
        return {
          Success: true,
          Results: [
            {
              ID: SHARED_POST_ID,
              ForumID: SHARED_FORUM_ID,
              ParentPostID: null,
              AuthorUserID: AUTHOR_USER_ID,
              Title: 'Public Post',
              VisibilityBand: 'Shared',
              Status: 'Published',
              IsLocked: false,
            },
            {
              ID: TEAM_POST_ID,
              ForumID: SHARED_FORUM_ID,
              ParentPostID: null,
              AuthorUserID: AUTHOR_USER_ID,
              Title: 'Team Post',
              VisibilityBand: 'Team',
              Status: 'Published',
              IsLocked: false,
            },
            {
              ID: PRIVATE_POST_ID,
              ForumID: PRIVATE_FORUM_ID,
              ParentPostID: null,
              AuthorUserID: AUTHOR_USER_ID,
              Title: 'Private Post',
              VisibilityBand: 'Shared',
              Status: 'Published',
              IsLocked: false,
            },
          ],
        };
      }
      if (params.EntityName === 'MJ: Entities') {
        return { Success: true, Results: [{ ID: ENTITY_FILES_ID, Name: 'MJ: Files' }] };
      }
      return { Success: true, Results: [] };
    });

    try {
      const result = await service.QuerySpaceMediaLibrary({
        spaceId: SPACE_ID,
        contextUser: RESTRICTED_USER,
        folder: 'All',
      });

      assert.equal(result.totalCount, 1);
      assert.equal(result.items.length, 1);
      assert.equal(result.items[0].id, 'att-shared');
      assert.equal('ProviderKey' in result.items[0], false);
      assert.equal(JSON.stringify(result.items).includes('secret-object-key'), false);

      assert.ok(seenUsers.length > 0);
      assert.ok(seenUsers.every((u) => u === RESTRICTED_USER));
    } finally {
      rvBatchMock.mock.restore();
      rvMock.mock.restore();
    }
  });

  it('strips Team-band, Draft, PendingModeration, and internal author fields from public edge projections', () => {
    const edge = new CommunityPublicEdgeService();
    const posts: IForumPostSummary[] = [
      {
        ID: 'p-shared',
        ForumID: 'f-1',
        PostTypeID: 'pt-1',
        RootPostID: null,
        ParentPostID: null,
        ReplyDepth: 0,
        AuthorUserID: 'author-secret-uuid',
        AuthorPersonID: 'person-secret-uuid',
        AuthorAgentID: null,
        Title: 'Public Thread',
        Slug: 'public-thread',
        BodyMarkdown: 'Full confidential body beyond teaser length '.repeat(5),
        SummaryMarkdown: null,
        SummaryGeneratedAt: null,
        SummaryReplyWatermark: 0,
        VisibilityBand: 'Shared',
        Status: 'Published',
        IsPinned: false,
        IsLocked: false,
        IsFeatured: false,
        ReplyCount: 2,
        ParticipantCount: 2,
        ReactionScore: 5,
        ViewCount: 10,
        LastActivityAt: null,
        PromotedToSpaceID: null,
        LinkedTaskID: null,
      },
      {
        ID: 'p-team',
        ForumID: 'f-1',
        PostTypeID: 'pt-1',
        RootPostID: null,
        ParentPostID: null,
        ReplyDepth: 0,
        AuthorUserID: 'author-secret-uuid',
        AuthorPersonID: null,
        AuthorAgentID: null,
        Title: 'Internal Team Only',
        Slug: 'internal-team',
        BodyMarkdown: 'Should never appear on public edge',
        SummaryMarkdown: null,
        SummaryGeneratedAt: null,
        SummaryReplyWatermark: 0,
        VisibilityBand: 'Team',
        Status: 'Published',
        IsPinned: false,
        IsLocked: false,
        IsFeatured: false,
        ReplyCount: 0,
        ParticipantCount: 1,
        ReactionScore: 0,
        ViewCount: 1,
        LastActivityAt: null,
        PromotedToSpaceID: null,
        LinkedTaskID: null,
      },
      {
        ID: 'p-draft',
        ForumID: 'f-1',
        PostTypeID: 'pt-1',
        RootPostID: null,
        ParentPostID: null,
        ReplyDepth: 0,
        AuthorUserID: 'author-secret-uuid',
        AuthorPersonID: null,
        AuthorAgentID: null,
        Title: 'Draft Post',
        Slug: 'draft-post',
        BodyMarkdown: 'Unpublished draft',
        SummaryMarkdown: null,
        SummaryGeneratedAt: null,
        SummaryReplyWatermark: 0,
        VisibilityBand: 'Shared',
        Status: 'Draft',
        IsPinned: false,
        IsLocked: false,
        IsFeatured: false,
        ReplyCount: 0,
        ParticipantCount: 1,
        ReactionScore: 0,
        ViewCount: 0,
        LastActivityAt: null,
        PromotedToSpaceID: null,
        LinkedTaskID: null,
      },
    ];

    const projected = edge.ProjectPublicThreadList({
      spaceVisibility: 'Open',
      spaceAnonymousReadMode: 'Teaser Only',
      forum: { Slug: 'general', VisibilityBand: 'Shared', AnonymousReadMode: 'Teaser Only' },
      posts,
      teaserMaxChars: 40,
    });

    assert.equal(projected.length, 1);
    assert.equal(projected[0].postId, 'p-shared');
    assert.equal(projected[0].isTeaser, true);
    assert.ok(projected[0].contentMarkdown.length < posts[0].BodyMarkdown.length);
    assert.equal('AuthorUserID' in projected[0], false);
    assert.equal('AuthorPersonID' in projected[0], false);
  });

  function isNullishUserArg(expr: ts.Expression): boolean {
    if (expr.kind === ts.SyntaxKind.NullKeyword) {
      return true;
    }
    if (ts.isIdentifier(expr) && expr.text === 'undefined') {
      return true;
    }
    if (ts.isVoidExpression(expr)) {
      return true;
    }
    return false;
  }

  function looksLikeCompositeKeyArg(expr: ts.Expression, sf: ts.SourceFile): boolean {
    if (ts.isNewExpression(expr) || ts.isObjectLiteralExpression(expr)) {
      return true;
    }
    const text = expr.getText(sf);
    return /\bCompositeKey\b|\bFromID\b|\bFromKeyValuePair|\bKeyValues\b|Key\b/i.test(text);
  }

  function scanSourceForContextUserViolations(file: string, src: string): string[] {
    const violations: string[] = [];
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (method === 'RunView' || method === 'RunViews') {
          if (node.arguments.length < 2) {
            violations.push(`${file}:${line}: ${method} missing contextUser argument`);
          } else if (isNullishUserArg(node.arguments[1])) {
            violations.push(`${file}:${line}: ${method} passes literal null/undefined as contextUser`);
          }
        } else if (method === 'GetEntityObject') {
          if (node.arguments.length < 2) {
            violations.push(`${file}:${line}: GetEntityObject missing contextUser argument`);
          } else if (node.arguments.length === 2) {
            if (looksLikeCompositeKeyArg(node.arguments[1], sf)) {
              violations.push(`${file}:${line}: keyed GetEntityObject requires 3 arguments (missing contextUser)`);
            } else if (isNullishUserArg(node.arguments[1])) {
              violations.push(`${file}:${line}: GetEntityObject passes literal null/undefined as contextUser`);
            }
          } else {
            if (isNullishUserArg(node.arguments[2])) {
              violations.push(`${file}:${line}: keyed GetEntityObject passes literal null/undefined as contextUser`);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    }

    visit(sf);
    return violations;
  }

  it('propagates non-nullish contextUser on every RunView/RunViews/GetEntityObject call (including 3-arg keyed loads) and specifies Fields on Server/Actions RunView calls', () => {
    // Negative self-checks proving the AST guard catches omitted, 2-arg keyed, and null/undefined contextUser calls.
    const syntheticViolations = scanSourceForContextUserViolations(
      'synthetic.ts',
      `
      await rv.RunView({ EntityName: 'MJ: Users' }, undefined);
      await rv.RunViews([], null);
      await md.GetEntityObject('MJ: Users', CompositeKey.FromID(id));
      await md.GetEntityObject('MJ: Users', CompositeKey.FromID(id), undefined);
      await md.GetEntityObject('MJ: Users', null);
      await md.GetEntityObject('MJ: Users', new CompositeKey([]));
      await md.GetEntityObject('MJ: Users', compositeKey);
      `,
    );
    assert.equal(syntheticViolations.length, 7);

    const serverDirs = [
      join(REPO_ROOT, 'packages', 'Server', 'src'),
      join(REPO_ROOT, 'packages', 'Actions', 'src'),
      join(REPO_ROOT, 'packages', 'CoreEntitiesServer', 'src'),
    ];
    const files = serverDirs.flatMap((dir) => walkServerTs(dir));
    assert.ok(files.length > 0);

    const missingContextUser: string[] = [];
    const missingFieldsProjection: string[] = [];

    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      missingContextUser.push(...scanSourceForContextUserViolations(file, src));

      const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      function visitFields(node: ts.Node): void {
        if (
          (file.includes(join('Server', 'src')) || file.includes(join('Actions', 'src'))) &&
          ts.isObjectLiteralExpression(node)
        ) {
          const propNames = node.properties
            .filter(ts.isPropertyAssignment)
            .map((p) => p.name.getText(sf));
          if (propNames.includes('EntityName') && !propNames.includes('Fields')) {
            const entityProp = node.properties.find(
              (p): p is ts.PropertyAssignment =>
                ts.isPropertyAssignment(p) && p.name.getText(sf) === 'EntityName',
            );
            const entityText = entityProp?.initializer.getText(sf) ?? '';
            // `MJ: Files` column sets vary across MJ host versions; callers never receive raw rows
            // or `ProviderKey` (only sanitized `ResolveAuthoritativeFileUrl(...)` output).
            if (entityText === 'MJ_FILES_ENTITY') {
              return;
            }
            const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
            missingFieldsProjection.push(`${file}:${line}: RunView query missing explicit Fields projection`);
          }
        }
        ts.forEachChild(node, visitFields);
      }

      visitFields(sf);
    }

    assert.deepEqual(missingContextUser, []);
    assert.deepEqual(missingFieldsProjection, []);
  });
});
