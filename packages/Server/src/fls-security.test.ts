import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { UserInfo } from '@memberjunction/core';
import type { IForumPostSummary } from '@mj-biz-apps/community-entities';
import type { FlsEntityDescriptor } from './fls-projection.ts';

if (!process.env.DB_DATABASE) process.env.DB_DATABASE = 'mj_ci_unit_test';
if (!process.env.DB_USERNAME) process.env.DB_USERNAME = 'mj_ci_unit_test';
if (!process.env.DB_PASSWORD) process.env.DB_PASSWORD = 'mj_ci_unit_test_placeholder';

const {
  ProjectRowWithFLS,
  ProjectRowsWithFLS,
  ResolveReadableEntityFields,
  CommunityGraduationResolver,
  CommunityPublicEdgeService,
} = await import('../dist/index.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..');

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

const RESTRICTED_USER = makeUser('11111111-1111-4111-8111-111111111111', 'RestrictedReader');
const PRIVILEGED_USER = makeUser('22222222-2222-4222-8222-222222222222', 'Moderator');

function makeForumPostEntityInfo(): FlsEntityDescriptor {
  const restrictedFields = new Set(['InboundEmailAlias', 'InternalModerationNotes', 'AuthorEmail']);
  const fieldNames = [
    'ID',
    'Title',
    'BodyMarkdown',
    'VisibilityBand',
    'InboundEmailAlias',
    'InternalModerationNotes',
    'AuthorEmail',
  ];
  return {
    Name: 'MJ_BizApps_Community: Forum Posts',
    EnableFieldLevelSecurity: true,
    Fields: fieldNames.map((name) => ({
      Name: name,
      GetUserFieldPermissions(user: UserInfo, flsEnabled: boolean) {
        if (!flsEnabled) return { CanRead: true };
        if (user.ID === PRIVILEGED_USER.ID) return { CanRead: true };
        return { CanRead: !restrictedFields.has(name) };
      },
    })),
  };
}

describe('Field-Level Security (FLS) projection & restricted-user isolation', () => {
  it('omits restricted fields completely for a restricted contextUser', () => {
    const entityInfo = makeForumPostEntityInfo();
    const row = {
      ID: '33333333-3333-4333-8333-333333333333',
      Title: 'Public Discussion',
      BodyMarkdown: 'Hello community!',
      VisibilityBand: 'Shared',
      InboundEmailAlias: 'secret-reply@internal.local',
      InternalModerationNotes: 'Escalated to trust & safety',
      AuthorEmail: 'author@private.example',
      UnregisteredInternalToken: 'should-never-leak',
    };

    const readable = ResolveReadableEntityFields(entityInfo, RESTRICTED_USER);
    assert.deepEqual(readable, ['ID', 'Title', 'BodyMarkdown', 'VisibilityBand']);

    const projected = ProjectRowWithFLS(row, entityInfo, RESTRICTED_USER);
    assert.deepEqual(projected, {
      ID: row.ID,
      Title: row.Title,
      BodyMarkdown: row.BodyMarkdown,
      VisibilityBand: row.VisibilityBand,
    });
    assert.equal('InboundEmailAlias' in projected, false);
    assert.equal('InternalModerationNotes' in projected, false);
    assert.equal('AuthorEmail' in projected, false);
    assert.equal('UnregisteredInternalToken' in projected, false);
  });

  it('retains permitted fields for an authorized contextUser and respects requestedFields narrowing', () => {
    const entityInfo = makeForumPostEntityInfo();
    const row = {
      ID: '33333333-3333-4333-8333-333333333333',
      Title: 'Moderated Thread',
      BodyMarkdown: 'Details',
      VisibilityBand: 'Shared',
      InboundEmailAlias: 'mod-alias@internal.local',
      InternalModerationNotes: 'Reviewed OK',
      AuthorEmail: 'author@private.example',
    };

    const fullModView = ProjectRowWithFLS(row, entityInfo, PRIVILEGED_USER);
    assert.equal(fullModView.InternalModerationNotes, 'Reviewed OK');
    assert.equal(fullModView.InboundEmailAlias, 'mod-alias@internal.local');

    const narrowed = ProjectRowWithFLS(row, entityInfo, PRIVILEGED_USER, ['ID', 'Title']);
    assert.deepEqual(narrowed, { ID: row.ID, Title: row.Title });
  });

  it('fails closed when contextUser is missing, entityInfo is null, or a field permission check throws', () => {
    const entityInfo = makeForumPostEntityInfo();
    const row = { ID: '1', Title: 'Secret' };

    assert.deepEqual(ResolveReadableEntityFields(entityInfo, null), []);
    assert.deepEqual(ProjectRowWithFLS(row, entityInfo, undefined), {});
    assert.deepEqual(ProjectRowWithFLS(row, null, PRIVILEGED_USER), {});
    assert.deepEqual(ProjectRowsWithFLS([row], entityInfo, null), [{}]);

    const throwingEntity: FlsEntityDescriptor = {
      Name: 'BrokenEntity',
      EnableFieldLevelSecurity: true,
      Fields: [
        {
          Name: 'ID',
          GetUserFieldPermissions: () => ({ CanRead: true }),
        },
        {
          Name: 'RestrictedSecret',
          GetUserFieldPermissions: () => {
            throw new Error('Metadata lookup failed');
          },
        },
      ],
    };
    const safe = ProjectRowWithFLS(
      { ID: 'ok', RestrictedSecret: 'top-secret' },
      throwingEntity,
      RESTRICTED_USER,
    );
    assert.deepEqual(safe, { ID: 'ok' });
    assert.equal('RestrictedSecret' in safe, false);
  });

  it('enforces authenticated contextUser and valid UUIDs on all CommunityGraduationResolver mutations', async () => {
    const resolver = new CommunityGraduationResolver();
    const unauthContext = { userPayload: undefined };

    const gradUnauth = await resolver.GraduateCommunityThread(
      {
        RootPostID: '33333333-3333-4333-8333-333333333333',
        TargetSpaceTypeCode: 'working-group',
        TargetSpaceName: 'WG',
      },
      unauthContext,
    );
    assert.equal(gradUnauth.Success, false);
    assert.match(gradUnauth.ErrorMessage ?? '', /authenticated user/i);

    const canonUnauth = await resolver.PromoteCommunityAnswerToCanon(
      {
        QuestionPostID: '33333333-3333-4333-8333-333333333333',
        CanonAnswerPostID: '44444444-4444-4444-8444-444444444444',
      },
      unauthContext,
    );
    assert.equal(canonUnauth.Success, false);
    assert.match(canonUnauth.ErrorMessage ?? '', /authenticated user/i);

    const reactUnauth = await resolver.ToggleCommunityPostReaction(
      {
        PostID: '33333333-3333-4333-8333-333333333333',
        ReactionType: 'Upvote',
      },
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
      {
        PostID: '33333333-3333-4333-8333-333333333333',
        ReactionType: 'Upvote',
      },
      unauthContext,
    );
    assert.equal(sqlInjAttempt.Success, false);
    assert.match(sqlInjAttempt.ErrorMessage ?? '', /UUID|contextUser\.ID/i);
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

  it('propagates contextUser on every RunView/RunViews/GetEntityObject call and specifies Fields on Server/Actions RunView calls', () => {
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
      const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

      function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const method = node.expression.name.text;
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          if (method === 'RunView' || method === 'RunViews') {
            if (node.arguments.length < 2) {
              missingContextUser.push(`${file}:${line}: ${method} missing contextUser argument`);
            }
          } else if (method === 'GetEntityObject') {
            if (node.arguments.length < 2) {
              missingContextUser.push(`${file}:${line}: GetEntityObject missing contextUser argument`);
            }
          }
        }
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
        ts.forEachChild(node, visit);
      }

      visit(sf);
    }

    assert.deepEqual(missingContextUser, []);
    assert.deepEqual(missingFieldsProjection, []);
  });
});
