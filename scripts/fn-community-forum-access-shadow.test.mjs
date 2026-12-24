import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EvaluateCommunityForumCanPost } from './fn-community-forum-access-shadow.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RETIRED_TVF_PATTERN = /\b(?:fnCommunityForumAccess|fnCollaborationAccess|fnCollaborationSpaceStatuses)\b/;

function collectFiles(dir, predicate) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'sql_logging') continue;
      results.push(...collectFiles(full, predicate));
    } else if (predicate(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const BASE = {
  forumStatus: 'Active',
  spaceReadOnly: false,
  canContribute: true,
  forumMemberStatus: 'Active',
  canCreateRootPost: true,
  canReply: true,
  postingPolicy: 'Open',
  canConfigureForum: false,
};

describe('fnCommunityForumAccess.CanPost shadow logic', () => {
  it('allows an active member with contribute rights on an open forum', () => {
    assert.equal(EvaluateCommunityForumCanPost(BASE), true);
  });

  it('denies a non-member / non-contributor (CanContribute = 0 from fnCollaborationAccess)', () => {
    assert.equal(EvaluateCommunityForumCanPost({ ...BASE, canContribute: false }), false);
  });

  it('denies posting on a Locked forum regardless of membership', () => {
    assert.equal(EvaluateCommunityForumCanPost({ ...BASE, forumStatus: 'Locked' }), false);
  });

  it('denies posting when the parent Collaboration Space is read-only', () => {
    assert.equal(EvaluateCommunityForumCanPost({ ...BASE, spaceReadOnly: true }), false);
  });

  it('denies a Muted forum member', () => {
    assert.equal(EvaluateCommunityForumCanPost({ ...BASE, forumMemberStatus: 'Muted' }), false);
  });

  it('denies a member whose ForumRoleType grants neither CanCreateRootPost nor CanReply', () => {
    assert.equal(
      EvaluateCommunityForumCanPost({ ...BASE, canCreateRootPost: false, canReply: false }),
      false,
    );
  });

  it('denies posting on a ReadOnly-policy forum unless the member can configure the forum', () => {
    assert.equal(EvaluateCommunityForumCanPost({ ...BASE, postingPolicy: 'ReadOnly' }), false);
    assert.equal(
      EvaluateCommunityForumCanPost({ ...BASE, postingPolicy: 'ReadOnly', canConfigureForum: true }),
      true,
    );
  });
});

describe('retired SQL TVF regression guard (Slice 6A native RLS)', () => {
  it('forbids stale references to retired TVFs in active metadata, docs, plans, specs, and seed scripts', () => {
    const targets = [
      join(REPO_ROOT, 'AGENTS.md'),
      join(REPO_ROOT, 'CLAUDE.md'),
      join(REPO_ROOT, 'README.md'),
      join(REPO_ROOT, 'scripts', 'seed-more-cheese-community.mjs'),
      join(REPO_ROOT, 'scripts', 'seed-world.sql'),
      join(REPO_ROOT, 'scripts', 'seed-world.pg.sql'),
      join(REPO_ROOT, 'scripts', 'seed-world.test.mjs'),
      join(REPO_ROOT, 'scripts', 'pg-finalize.mjs'),
      join(REPO_ROOT, 'scripts', 'world', 'arch-world-integration.mjs'),
      ...collectFiles(join(REPO_ROOT, 'metadata'), (n) => n.endsWith('.json') || n.endsWith('.md')),
      ...collectFiles(join(REPO_ROOT, 'docs'), (n) => n.endsWith('.md')),
      ...collectFiles(join(REPO_ROOT, 'plans'), (n) => n.endsWith('.md')),
      ...collectFiles(join(REPO_ROOT, '.mj', 'specs'), (n) => n.endsWith('.md')),
    ].filter((f) => existsSync(f));

    const hits = [];
    for (const file of targets) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const match = RETIRED_TVF_PATTERN.exec(line);
        if (match) {
          hits.push(`${relative(REPO_ROOT, file)}:${idx + 1}: ${match[0]}`);
        }
      });
    }

    assert.deepEqual(hits, []);
  });

  it('ensures scripts/openapp-readiness.mjs does not claim fnCommunityForumAccess is present', () => {
    const readinessSrc = readFileSync(join(REPO_ROOT, 'scripts', 'openapp-readiness.mjs'), 'utf8');
    assert.equal(readinessSrc.includes('fnCommunityForumAccess present in both'), false);
    assert.match(readinessSrc, /fnCommunityForumAccessRetired/);
    assert.match(readinessSrc, /RecordAccessGrant/);
    assert.match(readinessSrc, /ENTITY_ACCESS_POLICIES_METADATA/);
  });

  it('ensures retired verify-fn-community-forum-access.sql is replaced by Slice 6A verification', () => {
    assert.equal(existsSync(join(REPO_ROOT, 'scripts', 'verify-fn-community-forum-access.sql')), false);
    const slice6aSqlPath = join(REPO_ROOT, 'scripts', 'verify-slice6a-record-access.sql');
    assert.equal(existsSync(slice6aSqlPath), true);
    const slice6aSql = readFileSync(slice6aSqlPath, 'utf8');
    assert.equal(/\[__mj_BizAppsCommunity\]\.\[fnCommunityForumAccess\]\s*\(/i.test(slice6aSql), false);
    assert.match(slice6aSql, /EntityAccessPolicy/);
    assert.match(slice6aSql, /RecordAccessGrant/);
    assert.match(slice6aSql, /RowLevelSecurityFilter/);

    const paritySrc = readFileSync(join(REPO_ROOT, 'scripts', 'verify-migration-parity.mjs'), 'utf8');
    assert.equal(paritySrc.includes('verify-fn-community-forum-access.sql'), false);
    assert.equal(paritySrc.includes('verifyFnCommunityForumAccessScript'), false);
    assert.match(paritySrc, /verify-slice6a-record-access\.sql/);
    assert.match(paritySrc, /verifySlice6aRecordAccessScript/);
  });
});
