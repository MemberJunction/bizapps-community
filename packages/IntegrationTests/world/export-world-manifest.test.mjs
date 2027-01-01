import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ARCH_ANSWER_POSTS,
  ARCH_COMMUNITY_SPACES,
  ARCH_FORUM_MEMBERS,
  ARCH_FORUM_ROLE_TYPES,
  ARCH_INTERACTIVE_POSTS,
  ARCH_MEMBERS,
  ARCH_POSTS,
  ARCH_SPACE_MEMBERS,
} from '../../../scripts/world/arch-world-data.mjs';
import {
  ARCH_INTERACTIVE_ARTIFACT_ID,
  ARCH_INTERACTIVE_ARTIFACT_VERSION_ID,
  buildCommunityWorldManifest,
  CANONICAL_IDENTITY_EMAIL_SLUGS,
  COMMUNITY_APP_SLUG,
  COMMUNITY_DEPENDS_ON,
  COMMUNITY_MJ_ROLE_NAMES,
  DEFAULT_WORLD_MANIFEST_FILENAME,
  FULL_GIT_SHA_RE,
  isValidGitSha,
  isValidRfc4122Uuid,
  isValidUuid,
  mergeManifests,
  readAppVersion,
  REQUIRED_UPSTREAM_APP_SLUGS,
  resolveUpstreamManifestPaths,
  resolveWorldManifestOutputPath,
  resolveWorldVariables,
  serializeWorldManifest,
  validateWorldManifest,
} from './export-world-manifest.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..', '..');
const SNAPSHOT_PATH = join(HERE, '__fixtures__', 'world-manifest.community.snapshot.json');
const FIXED_GENERATED_AT = '2026-12-22T00:00:00.000Z';
const FIXED_GIT_SHA = '0000000000000000000000000000000000000000';
const RAW_UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const PLACEHOLDER_RE = /\{\{(world\.[A-Za-z0-9_.-]+)\}\}/g;

function makeUpstreamManifest({
  appSlug,
  version,
  gitSha,
  dependsOn,
  identities = {},
  records = {},
  securityExpectations = [],
  uiCoverageMap = [],
}) {
  const layer = {
    AppSlug: appSlug,
    Version: version,
    GitSha: gitSha,
    HasNewCommitsSincePriorEdge: true,
    DependsOn: dependsOn,
  };
  return {
    SchemaVersion: 1,
    GeneratedAt: FIXED_GENERATED_AT,
    Layer: layer,
    Layers: [layer],
    Identities: identities,
    Records: records,
    SecurityExpectations: securityExpectations,
    UiCoverageMap: uiCoverageMap,
  };
}

describe('mj-bizapps-community WorldManifest emitter', () => {
  it('matches the locked byte-for-byte snapshot fixture', () => {
    const manifest = buildCommunityWorldManifest({
      version: '7.0.0',
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    const actual = serializeWorldManifest(manifest);
    const expected = readFileSync(SNAPSHOT_PATH, 'utf8');
    assert.equal(actual, expected);
  });

  it('reads Layer.Version from mj-app.json and uses strict PascalCase fields', () => {
    const expectedVersion = readAppVersion(REPO_ROOT);
    const manifest = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });

    assert.equal(manifest.SchemaVersion, 1);
    assert.equal(manifest.GeneratedAt, FIXED_GENERATED_AT);
    assert.equal(manifest.Layer.AppSlug, 'mj-bizapps-community');
    assert.equal(manifest.Layer.AppSlug, COMMUNITY_APP_SLUG);
    assert.equal(manifest.Layer.Version, expectedVersion);
    assert.match(manifest.Layer.GitSha, FULL_GIT_SHA_RE);
    assert.equal(manifest.Layer.HasNewCommitsSincePriorEdge, true);
    assert.deepEqual(manifest.Layer.DependsOn, [...COMMUNITY_DEPENDS_ON]);
    assert.equal(manifest.Layers.length, 1);
    assert.equal(manifest.Layers[0].AppSlug, 'mj-bizapps-community');
    assert.equal(Object.keys(manifest.Identities).length, 7);
    assert.equal(Object.keys(manifest.Records).length, 115);

    for (const [key, identity] of Object.entries(manifest.Identities)) {
      assert.equal(isValidRfc4122Uuid(identity.UserId), true, `Identity ${key} must be RFC-4122 UUID`);
      assert.equal(identity.AppSlug, COMMUNITY_APP_SLUG);
      assert.ok(identity.Email.includes('@'));
    }

    const peopleRecords = Object.entries(manifest.Records).filter(([k]) =>
      k.startsWith('mj-bizapps-community.people.'),
    );
    assert.equal(peopleRecords.length, 26, 'All 26 ARCH-WORLD MJ: Users members must remain in Records');
    for (const [key, record] of peopleRecords) {
      assert.equal(record.Entity, 'MJ: Users', `${key} must reference MJ: Users`);
    }

    const loaderSource = readFileSync(
      join(REPO_ROOT, 'scripts', 'world', 'arch-world-loader.mjs'),
      'utf8',
    );
    assert.ok(
      loaderSource.includes(`ARCH_INTERACTIVE_ARTIFACT_ID = '${ARCH_INTERACTIVE_ARTIFACT_ID}'`),
      'ARCH_INTERACTIVE_ARTIFACT_ID must match scripts/world/arch-world-loader.mjs',
    );
    assert.ok(
      loaderSource.includes(
        `ARCH_INTERACTIVE_ARTIFACT_VERSION_ID = '${ARCH_INTERACTIVE_ARTIFACT_VERSION_ID}'`,
      ),
      'ARCH_INTERACTIVE_ARTIFACT_VERSION_ID must match scripts/world/arch-world-loader.mjs',
    );

    for (const [key, record] of Object.entries(manifest.Records)) {
      assert.ok(key.startsWith('mj-bizapps-community.'), `Unexpected record key: ${key}`);
      assert.equal(record.AppSlug, COMMUNITY_APP_SLUG);
      assert.equal(isValidRfc4122Uuid(record.Id), true, `Record ${key} must be RFC-4122 UUID`);
      assert.equal(typeof record.KeyFields.Name, 'string');
    }

    for (const exp of manifest.SecurityExpectations) {
      assert.ok(exp.Identity in manifest.Identities, `Security expectation references unknown identity: ${exp.Identity}`);
    }
  });

  it('uses only real MJ role names in Identities[].RoleNames (never ARCH_FORUM_ROLE_TYPES)', () => {
    const manifest = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    const allowedMjRoles = new Set(COMMUNITY_MJ_ROLE_NAMES);
    const forbiddenForumRoles = new Set(ARCH_FORUM_ROLE_TYPES.map((r) => r.Name));

    for (const [slug, identity] of Object.entries(manifest.Identities)) {
      assert.ok(
        Array.isArray(identity.RoleNames) && identity.RoleNames.length > 0,
        `Identity "${slug}" must declare real MJ RoleNames`,
      );
      for (const roleName of identity.RoleNames) {
        assert.equal(
          allowedMjRoles.has(roleName),
          true,
          `Identity "${slug}" has unexpected non-MJ RoleName "${roleName}"`,
        );
        assert.equal(
          forbiddenForumRoles.has(roleName),
          false,
          `Identity "${slug}" must not use forum-level role "${roleName}" in RoleNames`,
        );
      }
    }
  });

  it('enforces all 4 required upstream layers when requireUpstreamManifests / --require-upstreams is set', () => {
    assert.throws(
      () =>
        buildCommunityWorldManifest({
          generatedAt: FIXED_GENERATED_AT,
          gitSha: FIXED_GIT_SHA,
          requireUpstreamManifests: true,
        }),
      new RegExp(REQUIRED_UPSTREAM_APP_SLUGS.join(', ')),
    );

    const partial = [
      makeUpstreamManifest({
        appSlug: 'mj-bizapps-common',
        version: '7.1.0',
        gitSha: '2222222222222222222222222222222222222222',
        dependsOn: ['core-mj'],
      }),
      makeUpstreamManifest({
        appSlug: 'mj-bizapps-tasks',
        version: '7.0.0',
        gitSha: '3333333333333333333333333333333333333333',
        dependsOn: ['core-mj', 'mj-bizapps-common'],
      }),
    ];
    assert.throws(
      () =>
        buildCommunityWorldManifest({
          generatedAt: FIXED_GENERATED_AT,
          gitSha: FIXED_GIT_SHA,
          upstreamManifests: partial,
          requireUpstreamManifests: true,
        }),
      /mj-bizapps-collaboration, mj-bizapps-forms/,
    );

    const allFour = [
      ...partial,
      makeUpstreamManifest({
        appSlug: 'mj-bizapps-collaboration',
        version: '7.2.0',
        gitSha: '4444444444444444444444444444444444444444',
        dependsOn: ['core-mj', 'mj-bizapps-common', 'mj-bizapps-tasks'],
      }),
      makeUpstreamManifest({
        appSlug: 'mj-bizapps-forms',
        version: '7.0.0',
        gitSha: '5555555555555555555555555555555555555555',
        dependsOn: ['core-mj', 'mj-bizapps-common', 'mj-bizapps-tasks', 'mj-bizapps-collaboration'],
      }),
    ];
    const merged = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
      upstreamManifests: allFour,
      requireUpstreamManifests: true,
    });
    assert.equal(merged.Layers.length, 5);

    const cliResult = spawnSync(
      process.execPath,
      [join(HERE, 'export-world-manifest.mjs'), '--require-upstreams', '--git-sha', FIXED_GIT_SHA],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          CORE_MJ_WORLD_MANIFEST_PATH: '',
          COMMON_WORLD_MANIFEST_PATH: '',
          TASKS_WORLD_MANIFEST_PATH: '',
          COLLABORATION_WORLD_MANIFEST_PATH: '',
          FORMS_WORLD_MANIFEST_PATH: '',
        },
      },
    );
    assert.notEqual(cliResult.status, 0, 'CLI must exit non-zero when --require-upstreams is missing layers');
    assert.match(cliResult.stderr, /mj-bizapps-common, mj-bizapps-tasks, mj-bizapps-collaboration, mj-bizapps-forms/);
  });

  it('ignores empty or whitespace-only WORLD_MANIFEST_OUTPUT and falls back to default path', () => {
    const saved = process.env.WORLD_MANIFEST_OUTPUT;
    const expectedDefault = join(REPO_ROOT, DEFAULT_WORLD_MANIFEST_FILENAME);
    try {
      process.env.WORLD_MANIFEST_OUTPUT = '';
      assert.equal(resolveWorldManifestOutputPath(), expectedDefault);
      process.env.WORLD_MANIFEST_OUTPUT = '   \t  ';
      assert.equal(resolveWorldManifestOutputPath(), expectedDefault);
      process.env.WORLD_MANIFEST_OUTPUT = '/tmp/custom-community.json';
      assert.equal(resolveWorldManifestOutputPath(), '/tmp/custom-community.json');
    } finally {
      if (saved === undefined) {
        delete process.env.WORLD_MANIFEST_OUTPUT;
      } else {
        process.env.WORLD_MANIFEST_OUTPUT = saved;
      }
    }
  });

  it('merges 4-way upstream manifests (common, tasks, collaboration, forms) plus optional core-mj', () => {
    const coreMj = makeUpstreamManifest({
      appSlug: 'core-mj',
      version: '6.3.0-edge.4',
      gitSha: '1111111111111111111111111111111111111111',
      dependsOn: [],
      identities: {
        'core-admin': {
          UserId: '10000000-0000-0000-0000-000000000001',
          Email: 'admin@core.example',
          AppSlug: 'core-mj',
        },
      },
      records: {
        'core-mj.roles.admin': {
          Entity: 'MJ: Roles',
          Id: 'core-role-composite|admin',
          AppSlug: 'core-mj',
          KeyFields: { Name: 'UI' },
        },
      },
    });
    const common = makeUpstreamManifest({
      appSlug: 'mj-bizapps-common',
      version: '7.1.0',
      gitSha: '2222222222222222222222222222222222222222',
      dependsOn: ['core-mj'],
      records: {
        'mj-bizapps-common.organizations.bcp': {
          Entity: 'MJ_BizApps_Common: Organizations',
          Id: '20000000-0000-4000-8000-000000000001',
          AppSlug: 'mj-bizapps-common',
          KeyFields: { Name: 'Blue Cloud Partners' },
        },
      },
    });
    const tasks = makeUpstreamManifest({
      appSlug: 'mj-bizapps-tasks',
      version: '7.0.0',
      gitSha: '3333333333333333333333333333333333333333',
      dependsOn: ['core-mj', 'mj-bizapps-common'],
      records: {
        'mj-bizapps-tasks.tasks.alpha': {
          Entity: 'MJ_BizApps_Tasks: Tasks',
          Id: 'TASK|COMPOSITE|001',
          AppSlug: 'mj-bizapps-tasks',
          KeyFields: { Name: 'Alpha Task' },
        },
      },
    });
    const collab = makeUpstreamManifest({
      appSlug: 'mj-bizapps-collaboration',
      version: '7.2.0',
      gitSha: '4444444444444444444444444444444444444444',
      dependsOn: ['core-mj', 'mj-bizapps-common', 'mj-bizapps-tasks'],
      identities: {
        ada: {
          UserId: 'D2000001-0000-4000-8000-000000000001',
          Email: 'ada.owner@collab-world.example',
          AppSlug: 'mj-bizapps-collaboration',
        },
      },
      records: {
        'mj-bizapps-collaboration.spaces.northwind': {
          Entity: 'MJ_BizApps_Collaboration: Spaces',
          Id: '40000000-0000-4000-8000-000000000001',
          AppSlug: 'mj-bizapps-collaboration',
          KeyFields: { Name: 'Northwind' },
        },
      },
      uiCoverageMap: [
        {
          AppName: 'Collaboration',
          DashboardOrResource: 'Spaces',
          RequiredTestIds: ['REG-COLLAB-0001'],
        },
      ],
    });
    const forms = makeUpstreamManifest({
      appSlug: 'mj-bizapps-forms',
      version: '7.0.0',
      gitSha: '5555555555555555555555555555555555555555',
      dependsOn: ['core-mj', 'mj-bizapps-common', 'mj-bizapps-tasks', 'mj-bizapps-collaboration'],
      records: {
        'mj-bizapps-forms.forms.intake': {
          Entity: 'MJ_BizApps_Forms: Forms',
          Id: '50000000-0000-4000-8000-000000000001',
          AppSlug: 'mj-bizapps-forms',
          KeyFields: { Name: 'Partner Intake Form' },
        },
      },
    });

    const merged = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
      upstreamManifests: [coreMj, common, tasks, collab, forms],
    });

    assert.deepEqual(
      merged.Layers.map((l) => l.AppSlug),
      ['core-mj', 'mj-bizapps-common', 'mj-bizapps-tasks', 'mj-bizapps-collaboration', 'mj-bizapps-forms', 'mj-bizapps-community'],
    );
    assert.equal(merged.Identities['core-admin'].UserId, '10000000-0000-0000-0000-000000000001');
    assert.equal(merged.Records['core-mj.roles.admin'].Id, 'core-role-composite|admin');
    assert.equal(merged.Records['mj-bizapps-tasks.tasks.alpha'].Id, 'TASK|COMPOSITE|001');
    assert.equal(merged.Records['mj-bizapps-forms.forms.intake'].Id, '50000000-0000-4000-8000-000000000001');
    assert.equal(Object.keys(merged.Records).length, 115 + 5);
    assert.equal(Object.keys(merged.Identities).length, 7 + 2);
  });

  it('rejects malformed or nil upstream identity UUIDs and non-RFC-4122 community IDs', () => {
    assert.equal(isValidUuid('00000000-0000-0000-0000-000000000000'), false);
    assert.equal(isValidUuid('not-a-uuid'), false);
    assert.equal(isValidUuid('10000000-0000-0000-0000-000000000001'), true);
    assert.equal(isValidRfc4122Uuid('10000000-0000-0000-0000-000000000001'), false);

    const badUpstream = makeUpstreamManifest({
      appSlug: 'core-mj',
      version: '6.3.0',
      gitSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      dependsOn: [],
      identities: {
        bad: {
          UserId: 'not-a-uuid',
          Email: 'bad@core.example',
          AppSlug: 'core-mj',
        },
      },
    });
    const badRes = validateWorldManifest(badUpstream);
    assert.equal(badRes.valid, false);
    assert.ok(badRes.errors.some((e) => e.includes('8-4-4-4-12')));

    const badCommunity = makeUpstreamManifest({
      appSlug: COMMUNITY_APP_SLUG,
      version: '7.0.0',
      gitSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      dependsOn: [...COMMUNITY_DEPENDS_ON],
      records: {
        'mj-bizapps-community.forums.bad': {
          Entity: 'MJ_BizApps_Community: Forums',
          Id: 'composite-not-allowed-for-self',
          AppSlug: COMMUNITY_APP_SLUG,
          KeyFields: { Name: 'Bad' },
        },
      },
    });
    const selfRes = validateWorldManifest(badCommunity);
    assert.equal(selfRes.valid, false);
    assert.ok(selfRes.errors.some((e) => e.includes('RFC-4122')));
  });

  it('warns on missing configured upstream files but fails on missing explicit env paths', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'rf-community-manifest-'));
    const savedCommonEnv = process.env.COMMON_WORLD_MANIFEST_PATH;
    const savedWarnings = [];
    const origWarn = console.warn;
    console.warn = (...args) => savedWarnings.push(args.join(' '));

    try {
      delete process.env.COMMON_WORLD_MANIFEST_PATH;
      const missingConfigured = join(tmpDir, 'missing-common.json');
      const paths = resolveUpstreamManifestPaths({
        config: { commonManifestPath: missingConfigured },
      });
      assert.deepEqual(paths, []);
      assert.ok(savedWarnings.some((w) => w.includes('missing-common.json')));

      const existingPath = join(tmpDir, 'present-common.json');
      writeFileSync(
        existingPath,
        JSON.stringify(
          makeUpstreamManifest({
            appSlug: 'mj-bizapps-common',
            version: '7.1.0',
            gitSha: '2222222222222222222222222222222222222222',
            dependsOn: ['core-mj'],
          }),
        ),
      );
      process.env.COMMON_WORLD_MANIFEST_PATH = existingPath;
      assert.deepEqual(resolveUpstreamManifestPaths({}), [existingPath]);

      process.env.COMMON_WORLD_MANIFEST_PATH = missingConfigured;
      assert.throws(() => resolveUpstreamManifestPaths({}), /COMMON_WORLD_MANIFEST_PATH/);
    } finally {
      console.warn = origWarn;
      if (savedCommonEnv === undefined) {
        delete process.env.COMMON_WORLD_MANIFEST_PATH;
      } else {
        process.env.COMMON_WORLD_MANIFEST_PATH = savedCommonEnv;
      }
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects conflicting layers, identities, and records during merge', () => {
    const self = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    const conflictingLayer = makeUpstreamManifest({
      appSlug: COMMUNITY_APP_SLUG,
      version: '9.9.9',
      gitSha: 'ffffffffffffffffffffffffffffffffffffffff',
      dependsOn: [...COMMUNITY_DEPENDS_ON],
    });
    assert.throws(() => mergeManifests([conflictingLayer], self), /Conflicting layer metadata/);

    const conflictingIdentity = makeUpstreamManifest({
      appSlug: 'mj-bizapps-common',
      version: '7.1.0',
      gitSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      dependsOn: ['core-mj'],
      identities: {
        'rachel-goldstein': {
          UserId: '99999999-9999-4999-8999-999999999999',
          Email: 'rachel@other.example',
          AppSlug: 'mj-bizapps-common',
        },
      },
    });
    assert.throws(() => mergeManifests([conflictingIdentity], self), /Conflicting identity UUID/);
  });

  it('cross-checks UiCoverageMap against REG-COMMUNITY-*.json and enforces KeyFields.Name in judge criteria', () => {
    const manifest = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    const regDir = join(REPO_ROOT, 'metadata-optional', 'regression-test', 'tests');
    const regFiles = readdirSync(regDir).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
    const regByTestId = new Map();

    for (const filename of regFiles) {
      const parsed = JSON.parse(readFileSync(join(regDir, filename), 'utf8'));
      const testId = parsed?.fields?.Configuration?.testId;
      assert.ok(testId, `Missing Configuration.testId in ${filename}`);
      regByTestId.set(testId, { filename, parsed });

      // Every {{world.*}} placeholder in the entire file must resolve cleanly
      const allPlaceholders = JSON.stringify(parsed).matchAll(PLACEHOLDER_RE);
      for (const match of allPlaceholders) {
        const resolved = resolveWorldVariables(`{{${match[1]}}}`, manifest);
        assert.ok(resolved.length > 0, `Empty resolution for {{${match[1]}}} in ${filename}`);
      }

      // No bare record UUID or bare {{world.records.<key>}} in judgeValidationCriteria or oracle criteria
      const judgeCriteria = [
        ...(parsed?.fields?.ExpectedOutcomes?.judgeValidationCriteria ?? []),
        ...(parsed?.fields?.Configuration?.oracles ?? []).flatMap((o) => o?.config?.criteria ?? []),
      ];
      assert.ok(judgeCriteria.length > 0, `Expected judge criteria in ${filename}`);
      for (const criterion of judgeCriteria) {
        assert.equal(
          RAW_UUID_RE.test(criterion),
          false,
          `Raw UUID literal forbidden in judge criterion (${filename}): ${criterion}`,
        );
        for (const match of criterion.matchAll(PLACEHOLDER_RE)) {
          const path = match[1];
          assert.ok(
            path.startsWith('world.records.') && path.includes('.KeyFields.'),
            `Judge criterion must use .KeyFields.Name (found {{${path}}} in ${filename})`,
          );
        }
      }
    }

    // Every UiCoverageMap RequiredTestId must map to a real REG-* test that genuinely visits that surface
    for (const entry of manifest.UiCoverageMap) {
      assert.ok(entry.RequiredTestIds.length > 0, `UiCoverageMap entry for ${entry.AppName} must list RequiredTestIds`);
      for (const requiredId of entry.RequiredTestIds) {
        assert.ok(requiredId.startsWith('REG-'), `RequiredTestId must be a REG-* test: ${requiredId}`);
        const reg = regByTestId.get(requiredId);
        assert.ok(reg, `UiCoverageMap RequiredTestId "${requiredId}" has no matching metadata-optional regression test file`);
        const startUrl = String(reg.parsed?.fields?.InputDefinition?.startUrl ?? '');
        const goal = String(reg.parsed?.fields?.InputDefinition?.goal ?? '');
        assert.ok(
          startUrl.includes('/app/community'),
          `${requiredId} startUrl must target real /app/community route (saw "${startUrl}")`,
        );
        if (entry.DashboardOrResource) {
          assert.ok(
            goal.toLowerCase().includes(entry.DashboardOrResource.toLowerCase()),
            `${requiredId} goal must genuinely visit "${entry.DashboardOrResource}"`,
          );
        }
      }
    }

    // Confirm unknown placeholder fails loudly
    assert.throws(
      () => resolveWorldVariables('{{world.records.mj-bizapps-community.forums.does-not-exist}}', manifest),
      /Unknown WorldManifest record placeholder/,
    );

    // Cross-check tab-specific assertions against the actual ARCH-WORLD dataset & UI queries
    const postBySlug = new Map(ARCH_POSTS.filter((p) => p.Slug).map((p) => [p.Slug, p]));
    const answerPostIds = new Set(ARCH_ANSWER_POSTS.map((a) => a.ID));
    const interactivePostSlugs = new Set(
      ARCH_INTERACTIVE_POSTS.map((ip) => ARCH_POSTS.find((p) => p.ID === ip.ID)?.Slug).filter(Boolean),
    );

    for (const [testId, { filename, parsed }] of regByTestId.entries()) {
      const goal = String(parsed?.fields?.InputDefinition?.goal ?? '');
      const criteria = [
        ...(parsed?.fields?.ExpectedOutcomes?.judgeValidationCriteria ?? []),
        ...(parsed?.fields?.Configuration?.oracles ?? []).flatMap((o) => o?.config?.criteria ?? []),
      ];

      // Every posts.<slug> referenced in REG-* must be a Published root post with a non-null Title
      // (matching CommunityHubResource's Feed query) or an IdeaProposal with a non-null Title.
      for (const match of JSON.stringify(parsed).matchAll(/world\.records\.mj-bizapps-community\.posts\.([a-z0-9-]+)/g)) {
        const slug = match[1];
        const post = postBySlug.get(slug);
        assert.ok(post, `${filename} references unknown ARCH-WORLD post slug "${slug}"`);
        assert.ok(
          typeof post.Title === 'string' && post.Title.trim().length > 0,
          `${filename} asserts post "${slug}" with null/empty Title`,
        );
        assert.equal(
          post.Status,
          'Published',
          `${filename} asserts post "${slug}" with Status="${post.Status}" (Feed requires Published)`,
        );
        assert.equal(
          post.ParentPostID,
          null,
          `${filename} asserts non-root post "${slug}"`,
        );
        assert.equal(
          answerPostIds.has(post.ID),
          false,
          `${filename} must not assert ForumAnswerPost "${slug}" via posts.*`,
        );
      }

      if (testId === 'REG-COMMUNITY-0001') {
        assert.match(goal, /world\.records\.mj-bizapps-community\.spaces\./, 'REG-COMMUNITY-0001 must assert actual Feed spaces');
        assert.match(goal, /\+ New Post.*Publication Forum/i, 'REG-COMMUNITY-0001 must scope forum names to + New Post dropdown');
      }

      if (testId === 'REG-COMMUNITY-0002') {
        // Playbooks tab criteria must reference only interactive-posts.* (ForumInteractivePost),
        // contain at least one interactive-posts.* ref, and never assert plain ForumPost docs
        const playbookClauses = [
          ...criteria.filter((c) => /playbooks tab/i.test(c)),
          ...criteria
            .filter((c) => !/playbooks tab/i.test(c) && /\bplaybooks\b/i.test(c))
            .flatMap((c) => c.match(/\bPlaybooks\b[\s\S]*$/i) ?? []),
          ...(goal.match(/Switch to the Playbooks tab[\s\S]*$/i) ?? []),
        ];
        assert.ok(playbookClauses.length >= 2, 'REG-COMMUNITY-0002 must include Playbooks tab assertions');
        for (const text of playbookClauses) {
          assert.equal(
            /world\.records\.mj-bizapps-community\.posts\./.test(text),
            false,
            `REG-COMMUNITY-0002 Playbooks tab must not assert plain ForumPost records: ${text}`,
          );
          const interactiveRefs = [
            ...text.matchAll(/world\.records\.mj-bizapps-community\.interactive-posts\.([a-z0-9-]+)/g),
          ];
          assert.ok(
            interactiveRefs.length >= 1,
            `REG-COMMUNITY-0002 Playbooks assertion must reference at least one interactive-posts.* record: ${text}`,
          );
          for (const match of interactiveRefs) {
            assert.ok(
              interactivePostSlugs.has(match[1]),
              `Playbooks tab references non-interactive slug "${match[1]}"`,
            );
          }
        }

        // Q&A tab assertions must NOT claim null-Title ForumAnswerPost rows render a parent Question title
        const qaSentences = criteria.filter((c) => /q&a tab/i.test(c));
        assert.ok(qaSentences.length > 0, 'REG-COMMUNITY-0002 must include Q&A tab assertions');
        for (const text of qaSentences) {
          assert.equal(
            /world\.records\.mj-bizapps-community\.posts\./.test(text),
            false,
            `REG-COMMUNITY-0002 Q&A tab must not assert parent question post titles: ${text}`,
          );
          assert.ok(
            text.includes('Community Answer'),
            `REG-COMMUNITY-0002 Q&A tab criterion should assert 'Community Answer' fallback heading: ${text}`,
          );
        }

        // Tie 'Canon Verified', 'IBC 2027 Section 602.4.2', and 'ANSI/APA PRG 320' directly to ARCH_ANSWER_POSTS
        const postById = new Map(ARCH_POSTS.map((p) => [p.ID, p]));
        const hasCanonVerified = ARCH_ANSWER_POSTS.some((ans) => ans.AIEpistemicStatus === 'Canon Verified');
        assert.equal(hasCanonVerified, true, 'ARCH_ANSWER_POSTS must include a Canon Verified answer');
        const hasCanonIbcAndAnsi = ARCH_ANSWER_POSTS.some((ans) => {
          const body = postById.get(ans.ID)?.BodyMarkdown ?? '';
          return (
            ans.AIEpistemicStatus === 'Canon Verified' &&
            body.includes('IBC 2027 Section 602.4.2') &&
            body.includes('ANSI/APA PRG 320')
          );
        });
        assert.equal(
          hasCanonIbcAndAnsi,
          true,
          'ARCH_ANSWER_POSTS must include a Canon Verified answer mentioning IBC 2027 Section 602.4.2 and ANSI/APA PRG 320',
        );

        // All seeded ARCH_ANSWER_POSTS currently have null Title, confirming the honest assertion above
        for (const ans of ARCH_ANSWER_POSTS) {
          const ansPost = postById.get(ans.ID);
          assert.equal(ansPost?.Title ?? null, null, 'If answer titles are populated, update REG-COMMUNITY-0002 Q&A assertions');
        }
      }
    }
  });

  it('validates IT-COMMUNITY-*.json metadata and root .gitignore anchor', () => {
    const itDir = join(REPO_ROOT, 'metadata-optional', 'integration-test', 'tests');
    const itFiles = readdirSync(itDir).filter((f) => f.endsWith('.json') && !f.startsWith('.')).sort();
    assert.deepEqual(itFiles, ['IT-COMMUNITY-0001.json', 'IT-COMMUNITY-0002.json']);

    const it1 = JSON.parse(readFileSync(join(itDir, 'IT-COMMUNITY-0001.json'), 'utf8'));
    assert.equal(it1.fields.Status, 'Active');
    assert.equal(it1.fields.Configuration.noTeardown, true);
    assert.equal(
      it1.fields.Configuration.bundleRegistrationStatus,
      'registered',
    );
    assert.equal(it1.fields.Configuration.checks[0].type, 'community-world');
    assert.equal(it1.fields.Configuration.checks[0].config.worldCode, 'ARCH-WORLD');
    assert.equal(it1.fields.Configuration.checks[0].config.verifyPersistedIds, true);
    assert.equal(it1.fields.Configuration.checks[0].config.worldManifestPath, 'world-manifest.community.json');
    assert.equal(it1.fields.Configuration.checks[0].config.worldManifestOutput, undefined);
    assert.ok(
      String(it1.fields.InputDefinition?.prerequisite ?? '').includes(
        'scripts/world/arch-world-loader.mjs --apply-db',
      ),
      'IT-COMMUNITY-0001 must document arch-world-loader.mjs --apply-db prerequisite',
    );
    assert.ok(
      String(it1.fields.InputDefinition?.prerequisite ?? '').includes(
        'export-world-manifest.mjs',
      ),
      'IT-COMMUNITY-0001 must document export-world-manifest.mjs prerequisite',
    );

    const it2 = JSON.parse(readFileSync(join(itDir, 'IT-COMMUNITY-0002.json'), 'utf8'));
    assert.equal(it2.fields.Status, 'Active');
    assert.equal(
      it2.fields.Configuration.bundleRegistrationStatus,
      'registered',
    );

    const gitignore = readFileSync(join(REPO_ROOT, '.gitignore'), 'utf8');
    assert.ok(
      gitignore.split(/\r?\n/).includes('/world-manifest.*.json'),
      'Root .gitignore must anchor /world-manifest.*.json',
    );
  });

  it('binds REG-COMMUNITY-0002 to the quiz Artifact owner with active membership in all 3 open spaces', () => {
    const manifest = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    const reg2Path = join(REPO_ROOT, 'metadata-optional', 'regression-test', 'tests', 'REG-COMMUNITY-0002.json');
    const reg2 = JSON.parse(readFileSync(reg2Path, 'utf8'));
    const bindings = reg2?.fields?.InputDefinition?.auth?.bindings ?? [];
    assert.equal(bindings.length, 1, 'REG-COMMUNITY-0002 must declare exactly one auth binding');
    assert.equal(bindings[0]?.method?.Type, 'APIKey');
    assert.equal(bindings[0]?.method?.HeaderName, 'X-MJ-Dev-User');

    const boundEmail = String(bindings[0]?.method?.Key ?? '').trim();
    assert.equal(boundEmail, 'rachel.goldstein@agpa-guild.org');

    const memberIndex = ARCH_MEMBERS.findIndex(
      (m) => String(m.Email).trim().toLowerCase() === boundEmail.toLowerCase(),
    );
    assert.equal(memberIndex, 21, 'REG-COMMUNITY-0002 bound identity must resolve to ARCH_MEMBERS[21]');
    const boundMember = ARCH_MEMBERS[memberIndex];

    // Verify REG-COMMUNITY-0002 references the seeded quiz artifact
    const serializedReg2 = JSON.stringify(reg2);
    assert.match(
      serializedReg2,
      /world\.records\.mj-bizapps-community\.artifacts\.ibc-2027-mass-timber-readiness-challenge/,
      'REG-COMMUNITY-0002 must reference the seeded quiz artifact',
    );
    const quizArtifact = manifest.Records['mj-bizapps-community.artifacts.ibc-2027-mass-timber-readiness-challenge'];
    assert.equal(quizArtifact?.Entity, 'MJ: Artifacts');
    assert.equal(quizArtifact?.Id, ARCH_INTERACTIVE_ARTIFACT_ID);

    // Verify arch-world-loader.mjs assigns Artifact & ArtifactVersion ownership to dataset.Members[memberIndex]
    const loaderSource = readFileSync(
      join(REPO_ROOT, 'scripts', 'world', 'arch-world-loader.mjs'),
      'utf8',
    );
    const ownerMatches = [...loaderSource.matchAll(/const ownerId = dataset\.Members\[(\d+)\]\.ID;/g)];
    assert.ok(ownerMatches.length >= 3, 'Expected SQL Server, Postgres, and SQLite ownerId assignments');
    for (const match of ownerMatches) {
      assert.equal(
        Number(match[1]),
        memberIndex,
        `arch-world-loader.mjs ownerId index ${match[1]} must match REG-COMMUNITY-0002 bound member index ${memberIndex}`,
      );
    }

    const artifactOwnerInserts = [
      ...loaderSource.matchAll(/VALUES\s*\([^)]*ARCH_INTERACTIVE_ARTIFACT_ID[^)]*'\$\{ownerId\}'[^)]*\)/g),
    ];
    assert.equal(
      artifactOwnerInserts.length,
      6,
      'Expected 6 Artifact/ArtifactVersion INSERT statements (3 dialects x 2 tables) owned by ${ownerId}',
    );

    // Verify the bound identity is an Active member of all 3 open ARCH-WORLD spaces
    const openSpaces = ARCH_COMMUNITY_SPACES.filter((s) => s.Visibility === 'Open');
    assert.equal(openSpaces.length, 3, 'Expected exactly 3 open ARCH-WORLD spaces');
    for (const space of openSpaces) {
      const membership = ARCH_SPACE_MEMBERS.find(
        (sm) => sm.SpaceID === space.ID && sm.UserID === boundMember.ID && sm.Status === 'Active',
      );
      assert.ok(
        membership,
        `REG-COMMUNITY-0002 bound identity "${boundEmail}" must be an Active member of open space "${space.Slug}"`,
      );
    }
  });

  it('verifies every community deny expectation against entity-permissions metadata or explicit server-side enforcement', () => {
    const manifest = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    const permissionsPath = join(
      REPO_ROOT,
      'metadata',
      'entity-permissions',
      '.entity-permissions.json',
    );
    const permissionRows = JSON.parse(readFileSync(permissionsPath, 'utf8'));
    const ENTITY_LOOKUP_PREFIX = '@lookup:MJ: Entities.Name=';
    const ROLE_LOOKUP_PREFIX = '@lookup:MJ: Roles.Name=';

    const permissionMap = new Map();
    for (const row of permissionRows) {
      const rawEntity = String(row?.fields?.EntityID ?? '');
      const rawRole = String(row?.fields?.RoleID ?? '');
      const entityName = rawEntity.startsWith(ENTITY_LOOKUP_PREFIX)
        ? rawEntity.slice(ENTITY_LOOKUP_PREFIX.length)
        : rawEntity;
      const roleName = rawRole.startsWith(ROLE_LOOKUP_PREFIX)
        ? rawRole.slice(ROLE_LOOKUP_PREFIX.length)
        : rawRole;
      permissionMap.set(`${entityName}|${roleName}`, row.fields);
    }

    const OPERATION_FIELDS = {
      read: { canField: 'CanRead', rlsField: 'ReadRLSFilterID' },
      create: { canField: 'CanCreate', rlsField: 'CreateRLSFilterID' },
      update: { canField: 'CanUpdate', rlsField: 'UpdateRLSFilterID' },
      delete: { canField: 'CanDelete', rlsField: 'DeleteRLSFilterID' },
    };

    const forumPostServerEntitySource = readFileSync(
      join(
        REPO_ROOT,
        'packages',
        'CoreEntitiesServer',
        'src',
        'entities',
        'ForumPostServerEntity.ts',
      ),
      'utf8',
    );
    const enforcesMutedOrRemoved = forumPostServerEntitySource.includes(
      "member.Status === 'Removed' || member.Status === 'Muted'",
    );
    assert.equal(
      enforcesMutedOrRemoved,
      true,
      'ForumPostServerEntity.ts must reject writes from Muted or Removed members',
    );

    const victorMember = ARCH_MEMBERS.find((m) => m.Email === 'victor.kroll@agpa-guild.org');
    assert.ok(victorMember, 'Expected victor-kroll in ARCH_MEMBERS');
    const victorHasMutedOrRemovedForumStatus = ARCH_FORUM_MEMBERS.some(
      (fm) => fm.UserID === victorMember.ID && (fm.Status === 'Muted' || fm.Status === 'Removed'),
    );
    assert.equal(
      victorHasMutedOrRemovedForumStatus,
      true,
      'Expected victor-kroll to have Muted or Removed status in ARCH_FORUM_MEMBERS',
    );

    // Explicit allow-list of community deny rows enforced in ServerEntity.Validate()
    // rather than entity-permission metadata / RLS filters.
    const SERVER_SIDE_ENFORCED_DENIES = new Map([
      [
        'victor-kroll|MJ_BizApps_Community: Forum Posts|create',
        'ForumPostServerEntity.ts denies create when member.Status is Muted or Removed',
      ],
      [
        'victor-kroll|MJ_BizApps_Community: Forum Posts|update',
        'ForumPostServerEntity.ts denies update when member.Status is Muted or Removed',
      ],
    ]);

    const communityDenies = manifest.SecurityExpectations.filter(
      (exp) => exp.Expect === 'deny' && exp.Entity.startsWith('MJ_BizApps_Community:'),
    );
    assert.ok(communityDenies.length >= 4, 'Expected at least 4 community deny expectations');

    const seenAllowListedKeys = new Set();
    for (const exp of communityDenies) {
      const identity = manifest.Identities[exp.Identity];
      assert.ok(identity, `Unknown identity "${exp.Identity}" on deny expectation`);
      assert.ok(
        Array.isArray(identity.RoleNames) && identity.RoleNames.length > 0,
        `Identity "${exp.Identity}" must declare RoleNames`,
      );
      const fieldsForOp = OPERATION_FIELDS[exp.Operation];
      assert.ok(
        fieldsForOp,
        `Unsupported operation "${exp.Operation}" for metadata permission check on ${exp.Entity}`,
      );

      const key = `${exp.Identity}|${exp.Entity}|${exp.Operation}`;
      for (const roleName of identity.RoleNames) {
        const perm = permissionMap.get(`${exp.Entity}|${roleName}`);
        if (!perm) continue;
        const granted = perm[fieldsForOp.canField] === true;
        const rlsFilterId =
          typeof perm[fieldsForOp.rlsField] === 'string' ? perm[fieldsForOp.rlsField].trim() : '';
        if (granted && !rlsFilterId) {
          assert.ok(
            SERVER_SIDE_ENFORCED_DENIES.has(key),
            `Deny expectation "${key}" contradicts metadata/entity-permissions/.entity-permissions.json: ` +
              `role "${roleName}" grants ${fieldsForOp.canField}=true with no ${fieldsForOp.rlsField} ` +
              'and no allow-listed server-side enforcement.',
          );
          seenAllowListedKeys.add(key);
        }
      }
    }

    for (const key of SERVER_SIDE_ENFORCED_DENIES.keys()) {
      assert.ok(
        seenAllowListedKeys.has(key),
        `Stale SERVER_SIDE_ENFORCED_DENIES allow-list entry: "${key}"`,
      );
    }
  });

  it('enforces strict 40-hex GitSha in validator, builder, env, and CLI', () => {
    const invalidShas = [
      '',
      '   ',
      'unknown',
      'abc123',
      'a'.repeat(39),
      'a'.repeat(41),
      'g'.repeat(40),
    ];

    assert.equal(isValidGitSha('0123456789abcdef0123456789abcdef01234567'), true);
    assert.equal(isValidGitSha('0123456789ABCDEF0123456789ABCDEF01234567'), true);

    for (const bad of invalidShas) {
      assert.equal(isValidGitSha(bad), false, `Expected isValidGitSha("${bad}") to be false`);
      const badManifest = makeUpstreamManifest({
        appSlug: COMMUNITY_APP_SLUG,
        version: '7.0.0',
        gitSha: bad,
        dependsOn: [...COMMUNITY_DEPENDS_ON],
      });
      const res = validateWorldManifest(badManifest);
      assert.equal(res.valid, false, `Expected validateWorldManifest to reject GitSha "${bad}"`);
      assert.ok(
        res.errors.some((e) => e.includes('40-hex')),
        `Expected 40-hex error message for "${bad}", got: ${res.errors.join('; ')}`,
      );
      assert.throws(
        () =>
          buildCommunityWorldManifest({
            generatedAt: FIXED_GENERATED_AT,
            gitSha: bad,
          }),
        /40-hex/,
      );
    }

    const savedGitSha = process.env.GIT_SHA;
    try {
      process.env.GIT_SHA = 'not-a-valid-sha';
      assert.throws(
        () => buildCommunityWorldManifest({ generatedAt: FIXED_GENERATED_AT }),
        /40-hex/,
      );

      delete process.env.GIT_SHA;
      const fromGitHead = buildCommunityWorldManifest({ generatedAt: FIXED_GENERATED_AT });
      assert.match(fromGitHead.Layer.GitSha, FULL_GIT_SHA_RE);
    } finally {
      if (savedGitSha === undefined) {
        delete process.env.GIT_SHA;
      } else {
        process.env.GIT_SHA = savedGitSha;
      }
    }

    const badCli = spawnSync(
      process.execPath,
      [join(HERE, 'export-world-manifest.mjs'), '--git-sha', 'unknown'],
      { encoding: 'utf8' },
    );
    assert.notEqual(badCli.status, 0, 'CLI must exit non-zero for non-40-hex --git-sha');
    assert.match(badCli.stderr, /40-hex/);
  });

  it('declares canonical AppSlug and certification metadata in mj-app.json', () => {
    const mjApp = JSON.parse(readFileSync(join(REPO_ROOT, 'mj-app.json'), 'utf8'));
    assert.equal(mjApp.name, COMMUNITY_APP_SLUG);
    assert.equal(mjApp.name, 'mj-bizapps-community');

    const depKeys = Object.keys(mjApp.dependencies ?? {}).sort();
    assert.deepEqual(depKeys, [...REQUIRED_UPSTREAM_APP_SLUGS].sort());

    const cert = mjApp.certification;
    assert.ok(cert && typeof cert === 'object', 'mj-app.json must include a certification block');
    assert.ok(
      Array.isArray(cert.suiteNames) && cert.suiteNames.length > 0 && cert.suiteNames.every((s) => typeof s === 'string' && s.trim().length > 0),
      'certification.suiteNames must be a non-empty string array',
    );
    assert.equal(typeof cert.worldSeedScript, 'string');
    assert.equal(existsSync(join(REPO_ROOT, cert.worldSeedScript)), true, 'certification.worldSeedScript must exist');
    assert.equal(cert.worldManifestPath, DEFAULT_WORLD_MANIFEST_FILENAME);
    assert.equal(typeof cert.regressionSuiteName, 'string');
    assert.ok(cert.regressionSuiteName.trim().length > 0);
    assert.equal(cert.uiRegressionEnabled, true);
    assert.ok(
      Array.isArray(cert.testMetadataDirs) && cert.testMetadataDirs.length > 0,
      'certification.testMetadataDirs must list optional test metadata directories',
    );
    for (const dir of cert.testMetadataDirs) {
      assert.equal(existsSync(join(REPO_ROOT, dir)), true, `certification.testMetadataDirs entry must exist: ${dir}`);
    }
    assert.equal(cert.worldSeedScript, 'scripts/world/certify-seed-world.mjs');
  });

  it('ships MJ: Test Suites metadata matching mj-app.json certification names and test memberships', () => {
    const mjApp = JSON.parse(readFileSync(join(REPO_ROOT, 'mj-app.json'), 'utf8'));
    const cert = mjApp.certification;

    const suiteSpecs = [
      {
        dir: join(REPO_ROOT, 'metadata-optional', 'integration-test'),
        suiteFile: 'bizapps-community-integration-tests.json',
        expectedSuiteName: cert.suiteNames[0],
        expectedTestNames: [
          JSON.parse(readFileSync(join(REPO_ROOT, 'metadata-optional/integration-test/tests/IT-COMMUNITY-0001.json'), 'utf8')).fields.Name,
          JSON.parse(readFileSync(join(REPO_ROOT, 'metadata-optional/integration-test/tests/IT-COMMUNITY-0002.json'), 'utf8')).fields.Name,
        ],
      },
      {
        dir: join(REPO_ROOT, 'metadata-optional', 'regression-test'),
        suiteFile: 'bizapps-community-regression-suite.json',
        expectedSuiteName: cert.regressionSuiteName,
        expectedTestNames: [
          JSON.parse(readFileSync(join(REPO_ROOT, 'metadata-optional/regression-test/tests/REG-COMMUNITY-0001.json'), 'utf8')).fields.Name,
          JSON.parse(readFileSync(join(REPO_ROOT, 'metadata-optional/regression-test/tests/REG-COMMUNITY-0002.json'), 'utf8')).fields.Name,
        ],
      },
    ];

    const seenPks = new Set();
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    for (const spec of suiteSpecs) {
      const parentSync = JSON.parse(readFileSync(join(spec.dir, '.mj-sync.json'), 'utf8'));
      const testsIdx = parentSync.directoryOrder.indexOf('tests');
      const suitesIdx = parentSync.directoryOrder.indexOf('test-suites');
      assert.ok(testsIdx >= 0, `${spec.dir}/.mj-sync.json must include "tests" in directoryOrder`);
      assert.ok(suitesIdx > testsIdx, `${spec.dir}/.mj-sync.json must order "test-suites" after "tests"`);

      const suitesSync = JSON.parse(readFileSync(join(spec.dir, 'test-suites', '.mj-sync.json'), 'utf8'));
      assert.equal(suitesSync.entity, 'MJ: Test Suites');
      assert.equal(suitesSync.pull.relatedEntities['MJ: Test Suite Tests'].foreignKey, 'SuiteID');

      const suiteDoc = JSON.parse(readFileSync(join(spec.dir, 'test-suites', spec.suiteFile), 'utf8'));
      assert.equal(suiteDoc.fields.Name, spec.expectedSuiteName);
      assert.equal(suiteDoc.fields.Status, 'Active');
      assert.match(suiteDoc.primaryKey.ID, uuidRe);
      assert.equal(seenPks.has(suiteDoc.primaryKey.ID.toUpperCase()), false);
      seenPks.add(suiteDoc.primaryKey.ID.toUpperCase());

      const members = suiteDoc.relatedEntities['MJ: Test Suite Tests'];
      assert.equal(Array.isArray(members), true);
      assert.equal(members.length, spec.expectedTestNames.length);
      for (let i = 0; i < spec.expectedTestNames.length; i += 1) {
        assert.equal(members[i].fields.SuiteID, '@parent:ID');
        assert.equal(members[i].fields.TestID, `@lookup:MJ: Tests.Name=${spec.expectedTestNames[i]}`);
        assert.equal(members[i].fields.Sequence, i + 1);
        assert.equal(members[i].fields.Status, 'Active');
        assert.match(members[i].primaryKey.ID, uuidRe);
        assert.equal(seenPks.has(members[i].primaryKey.ID.toUpperCase()), false);
        seenPks.add(members[i].primaryKey.ID.toUpperCase());
      }
    }
  });

  it('honors MJ_WORLD_MANIFEST_PATH before WORLD_MANIFEST_OUTPUT in resolveWorldManifestOutputPath', () => {
    const savedMj = process.env.MJ_WORLD_MANIFEST_PATH;
    const savedLegacy = process.env.WORLD_MANIFEST_OUTPUT;
    try {
      process.env.WORLD_MANIFEST_OUTPUT = '/tmp/legacy-manifest.json';
      process.env.MJ_WORLD_MANIFEST_PATH = '   ';
      assert.equal(resolveWorldManifestOutputPath(), '/tmp/legacy-manifest.json');

      process.env.MJ_WORLD_MANIFEST_PATH = '/tmp/mj-cert-manifest.json';
      assert.equal(resolveWorldManifestOutputPath(), '/tmp/mj-cert-manifest.json');
    } finally {
      if (savedMj === undefined) delete process.env.MJ_WORLD_MANIFEST_PATH;
      else process.env.MJ_WORLD_MANIFEST_PATH = savedMj;
      if (savedLegacy === undefined) delete process.env.WORLD_MANIFEST_OUTPUT;
      else process.env.WORLD_MANIFEST_OUTPUT = savedLegacy;
    }
  });

  it('enforces the certify-seed-world.mjs contract (dialect, DB env, UserRole grants, manifest emission, and no SQLite fallback)', async () => {
    const {
      CERTIFY_REG_UI_IDENTITY_SLUGS,
      buildCanonicalUserRoleGrantSql,
      buildDbConnectionConfig,
      resolveCertifyDialect,
      runCertifySeed,
    } = await import('../../../scripts/world/certify-seed-world.mjs');

    assert.equal(resolveCertifyDialect({ DB_PLATFORM: 'sqlserver' }), 'sqlserver');
    assert.equal(resolveCertifyDialect({ DB_PLATFORM: 'MSSQL' }), 'sqlserver');
    assert.equal(resolveCertifyDialect({ DB_PLATFORM: 'postgres' }), 'postgres');
    assert.equal(resolveCertifyDialect({ DB_PLATFORM: 'postgresql' }), 'postgres');
    assert.equal(resolveCertifyDialect({ DB_PLATFORM: 'pg' }), 'postgres');

    for (const badPlatform of [undefined, '', 'sqlite', 'memory', 'mysql']) {
      assert.throws(
        () => resolveCertifyDialect(badPlatform === undefined ? {} : { DB_PLATFORM: badPlatform }),
        /DB_PLATFORM/,
      );
    }

    assert.throws(() => buildDbConnectionConfig('sqlserver', {}), /Missing SQL Server/);
    assert.throws(() => buildDbConnectionConfig('postgres', {}), /Missing PostgreSQL/);

    const mssqlCfg = buildDbConnectionConfig('sqlserver', {
      DB_HOST: 'sql.internal',
      DB_PORT: '1434',
      DB_DATABASE: 'MJ_Cert',
      DB_USERNAME: 'sa',
      DB_PASSWORD: 'test-password',
    });
    assert.equal(mssqlCfg.kind, 'params');
    assert.equal(mssqlCfg.config.server, 'sql.internal');
    assert.equal(mssqlCfg.config.port, 1434);
    assert.equal(mssqlCfg.config.database, 'MJ_Cert');

    const pgCfg = buildDbConnectionConfig('postgres', {
      PG_HOST: 'pg.internal',
      PG_PORT: '5433',
      PG_DATABASE: 'mj_cert',
      PG_USER: 'mj',
      PG_PASSWORD: 'test-password',
    });
    assert.equal(pgCfg.kind, 'params');
    assert.equal(pgCfg.config.host, 'pg.internal');
    assert.equal(pgCfg.config.port, 5433);
    assert.equal(pgCfg.config.database, 'mj_cert');

    const pgUrlCfg = buildDbConnectionConfig('postgres', {
      DATABASE_URL: 'postgres://mj:test@db.internal:5432/mj_cert',
    });
    assert.equal(pgUrlCfg.kind, 'url');

    const sampleManifest = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    for (const dialect of ['sqlserver', 'postgres']) {
      const sqlText = buildCanonicalUserRoleGrantSql(dialect, sampleManifest.Identities);
      assert.match(sqlText, /Space Participant/);
      assert.match(sqlText, /'UI'/);
      for (const [slug, identity] of Object.entries(sampleManifest.Identities)) {
        assert.ok(sqlText.includes(identity.UserId), `Expected ${dialect} grant SQL to include ${slug}`);
      }
      for (const uiSlug of CERTIFY_REG_UI_IDENTITY_SLUGS) {
        const uiUserId = sampleManifest.Identities[uiSlug].UserId;
        assert.match(sqlText, new RegExp(`${uiUserId}[\\s\\S]{0,220}ui_role_id|${uiUserId}[\\s\\S]{0,220}@uiRoleId`));
      }
      const victorId = sampleManifest.Identities['victor-kroll'].UserId;
      const victorMatches = sqlText.match(new RegExp(victorId, 'g')) ?? [];
      assert.equal(
        victorMatches.length,
        dialect === 'sqlserver' ? 2 : 2,
        `victor-kroll must receive Space Participant only (not UI) in ${dialect}`,
      );
    }
    assert.throws(
      () => buildCanonicalUserRoleGrantSql('sqlserver', sampleManifest.Identities, { mjSchema: 'bad; DROP TABLE x' }),
      /Invalid mjSchema/,
    );

    const tempDir = mkdtempSync(join(tmpdir(), 'mj-community-cert-seed-'));
    try {
      const manifestOut = join(tempDir, 'world-manifest.community.json');
      const calls = [];
      const result = await runCertifySeed({
        env: {
          DB_PLATFORM: 'postgres',
          DB_HOST: 'pg.internal',
          DB_DATABASE: 'mj_cert',
          DB_USERNAME: 'mj',
          DB_PASSWORD: 'test-password',
          MJ_WORLD_MANIFEST_PATH: manifestOut,
        },
        gitSha: FIXED_GIT_SHA,
        generatedAt: FIXED_GENERATED_AT,
        executeSeed: async ({ dialect, connection }) => {
          calls.push(`seed:${dialect}:${connection.config.host}`);
        },
        executeRoleGrants: async ({ dialect, sql }) => {
          calls.push(`grants:${dialect}:${sql.includes('Space Participant')}`);
        },
      });
      assert.deepEqual(calls, ['seed:postgres:pg.internal', 'grants:postgres:true']);
      assert.equal(result.outputPath, manifestOut);
      assert.equal(existsSync(manifestOut), true);
      const written = JSON.parse(readFileSync(manifestOut, 'utf8'));
      const check = validateWorldManifest(written);
      assert.equal(check.valid, true, check.errors.join('; '));
      assert.equal(written.Layer.AppSlug, COMMUNITY_APP_SLUG);
      assert.equal(written.Layer.GitSha, FIXED_GIT_SHA);

      const failOut = join(tempDir, 'should-not-exist.json');
      await assert.rejects(
        () =>
          runCertifySeed({
            env: {
              DB_PLATFORM: 'sqlserver',
              DB_DATABASE: 'mj_cert',
              DB_USERNAME: 'sa',
              DB_PASSWORD: 'test-password',
              MJ_WORLD_MANIFEST_PATH: failOut,
            },
            gitSha: FIXED_GIT_SHA,
            executeSeed: async () => {
              throw new Error('simulated db seed failure');
            },
            executeRoleGrants: async () => {},
          }),
        /simulated db seed failure/,
      );
      assert.equal(existsSync(failOut), false, 'Manifest must not be written when seeding fails');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }

    const mjApp = JSON.parse(readFileSync(join(REPO_ROOT, 'mj-app.json'), 'utf8'));
    const seedScript = join(REPO_ROOT, mjApp.certification.worldSeedScript);
    const cleanEnv = { ...process.env };
    for (const k of [
      'DB_PLATFORM',
      'DB_HOST',
      'DB_PORT',
      'DB_DATABASE',
      'DB_USERNAME',
      'DB_USER',
      'DB_PASSWORD',
      'PG_HOST',
      'PGHOST',
      'PG_DATABASE',
      'PGDATABASE',
      'PG_USER',
      'PGUSER',
      'PG_PASSWORD',
      'PGPASSWORD',
      'DATABASE_URL',
      'ARCH_WORLD_MSSQL_URL',
      'ARCH_WORLD_PG_URL',
    ]) {
      delete cleanEnv[k];
    }

    const noEnvRun = spawnSync(process.execPath, [seedScript], { env: cleanEnv, encoding: 'utf8' });
    assert.notEqual(noEnvRun.status, 0, 'worldSeedScript must exit non-zero when DB_PLATFORM and DB vars are unset');
    assert.match(noEnvRun.stderr, /DB_PLATFORM/);

    const sqliteRun = spawnSync(process.execPath, [seedScript], {
      env: { ...cleanEnv, DB_PLATFORM: 'sqlite' },
      encoding: 'utf8',
    });
    assert.notEqual(sqliteRun.status, 0, 'worldSeedScript must refuse DB_PLATFORM=sqlite');
    assert.match(sqliteRun.stderr, /SQLite and in-memory fallbacks are disabled/);
  });

  it('scopes runCertifySeed role-grant SQL strictly to the 7 canonical community identities when upstream manifests are merged', async () => {
    const {
      CERTIFY_REG_UI_IDENTITY_SLUGS,
      selectCanonicalCommunityIdentities,
      runCertifySeed,
    } = await import('../../../scripts/world/certify-seed-world.mjs');

    const baseManifest = buildCommunityWorldManifest({
      generatedAt: FIXED_GENERATED_AT,
      gitSha: FIXED_GIT_SHA,
    });
    const sharedSlug = 'rachel-goldstein';
    const sharedIdentity = baseManifest.Identities[sharedSlug];

    const formsExtraId = 'D4000001-0000-4000-8000-000000000099';
    const upstreamNonRfcId = '10000000-0000-0000-0000-000000000001';
    assert.equal(isValidUuid(upstreamNonRfcId), true);
    assert.equal(isValidRfc4122Uuid(upstreamNonRfcId), false);

    // Missing canonical slug must throw explicitly
    const incomplete = { ...baseManifest.Identities };
    delete incomplete['victor-kroll'];
    assert.throws(
      () => selectCanonicalCommunityIdentities(incomplete),
      /Missing canonical community identity "victor-kroll"/,
    );

    const upstreamCollab = makeUpstreamManifest({
      appSlug: 'mj-bizapps-collaboration',
      version: '7.2.0',
      gitSha: '4444444444444444444444444444444444444444',
      dependsOn: ['core-mj', 'mj-bizapps-common', 'mj-bizapps-tasks'],
      identities: {
        // (c) shared canonical identity owned by an upstream AppSlug
        [sharedSlug]: {
          UserId: sharedIdentity.UserId,
          Email: sharedIdentity.Email,
          AppSlug: 'mj-bizapps-collaboration',
          RoleNames: ['Collaboration User'],
        },
        // (b) extra upstream-only identity with a non-RFC-4122 UUID
        'collab-legacy-user': {
          UserId: upstreamNonRfcId,
          Email: 'legacy@collab.example',
          AppSlug: 'mj-bizapps-collaboration',
          RoleNames: ['Collaboration User'],
        },
      },
    });
    const upstreamForms = makeUpstreamManifest({
      appSlug: 'mj-bizapps-forms',
      version: '7.0.0',
      gitSha: '5555555555555555555555555555555555555555',
      dependsOn: ['core-mj', 'mj-bizapps-common', 'mj-bizapps-tasks', 'mj-bizapps-collaboration'],
      identities: {
        // (a) extra upstream-only identity without 'Space Participant'
        'forms-only-reviewer': {
          UserId: formsExtraId,
          Email: 'reviewer@forms.example',
          AppSlug: 'mj-bizapps-forms',
          RoleNames: ['Forms Reviewer'],
        },
      },
    });

    const tempDir = mkdtempSync(join(tmpdir(), 'mj-community-cert-isolation-'));
    try {
      const collabPath = join(tempDir, 'world-manifest.collaboration.json');
      const formsPath = join(tempDir, 'world-manifest.forms.json');
      const manifestOut = join(tempDir, 'world-manifest.community.json');
      writeFileSync(collabPath, JSON.stringify(upstreamCollab, null, 2));
      writeFileSync(formsPath, JSON.stringify(upstreamForms, null, 2));

      for (const dialect of ['sqlserver', 'postgres']) {
        let capturedSql = '';
        const result = await runCertifySeed({
          env: {
            DB_PLATFORM: dialect,
            DB_HOST: 'db.internal',
            DB_DATABASE: 'mj_cert',
            DB_USERNAME: 'mj',
            DB_PASSWORD: 'test-password',
            MJ_WORLD_MANIFEST_PATH: manifestOut,
          },
          gitSha: FIXED_GIT_SHA,
          generatedAt: FIXED_GENERATED_AT,
          upstreamManifestPaths: [collabPath, formsPath],
          executeSeed: async () => {},
          executeRoleGrants: async ({ sql }) => {
            capturedSql = sql;
          },
        });

        // Merged manifest retains all 9 identities and keeps upstream AppSlug on the shared entry
        assert.equal(result.identityCount, 9);
        assert.equal(result.manifest.Identities[sharedSlug].AppSlug, 'mj-bizapps-collaboration');
        assert.equal(result.manifest.Identities['forms-only-reviewer'].UserId, formsExtraId);
        assert.equal(result.manifest.Identities['collab-legacy-user'].UserId, upstreamNonRfcId);

        // Role-grant SQL strictly grants the 7 canonical community identities (including shared upstream-owned slug)
        assert.equal(CANONICAL_IDENTITY_EMAIL_SLUGS.length, 7);
        for (const slug of CANONICAL_IDENTITY_EMAIL_SLUGS) {
          const userId = baseManifest.Identities[slug].UserId;
          assert.ok(
            capturedSql.includes(userId),
            `Expected ${dialect} role-grant SQL to include canonical identity "${slug}" (${userId})`,
          );
        }
        for (const uiSlug of CERTIFY_REG_UI_IDENTITY_SLUGS) {
          const uiUserId = baseManifest.Identities[uiSlug].UserId;
          assert.match(
            capturedSql,
            new RegExp(`${uiUserId}[\\s\\S]{0,220}ui_role_id|${uiUserId}[\\s\\S]{0,220}@uiRoleId`),
          );
        }

        // Upstream-only UserIds MUST NOT appear in the role-grant SQL
        assert.equal(
          capturedSql.includes(formsExtraId),
          false,
          `${dialect} role-grant SQL must not grant roles to upstream-only forms user`,
        );
        assert.equal(
          capturedSql.includes(upstreamNonRfcId),
          false,
          `${dialect} role-grant SQL must not grant roles to upstream-only non-RFC-4122 user`,
        );
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('loads real CommonJS pg and mssql drivers and honors MJ_ROOT with actionable missing-driver errors', async () => {
    const {
      importWorkspacePackage,
      loadDbDriver,
    } = await import('../../../scripts/world/certify-seed-world.mjs');

    // Real CommonJS-resolved pg via @memberjunction/postgresql-dataprovider (no MJ_ROOT needed)
    const { Client } = await loadDbDriver('postgres', {});
    assert.equal(typeof Client, 'function', 'Expected real CJS pg Client constructor to be a function');

    // Real CommonJS-resolved mssql via @memberjunction/sqlserver-dataprovider
    const { sqlClient } = await loadDbDriver('sqlserver', {});
    assert.equal(typeof sqlClient?.connect, 'function', 'Expected real CJS mssql connect() to be a function');

    // MJ_ROOT takes precedence and unwraps CommonJS module.exports.Client
    const fakeRoot = mkdtempSync(join(tmpdir(), 'mj-community-fake-mj-root-'));
    try {
      const fakePgDir = join(fakeRoot, 'node_modules', 'pg');
      mkdirSync(fakePgDir, { recursive: true });
      writeFileSync(
        join(fakePgDir, 'package.json'),
        JSON.stringify({ name: 'pg', version: '0.0.0-test', main: 'index.js' }),
      );
      writeFileSync(
        join(fakePgDir, 'index.js'),
        'function FakePgClient(cfg) { this.cfg = cfg; this.isFakeRoot = true; }\nmodule.exports = { Client: FakePgClient };\n',
      );
      const { Client: FakeClient } = await loadDbDriver('postgres', { MJ_ROOT: fakeRoot });
      assert.equal(typeof FakeClient, 'function');
      const instance = new FakeClient({ host: 'fake.internal' });
      assert.equal(instance.isFakeRoot, true);

      // Actionable error when driver cannot be resolved without MJ_ROOT
      await assert.rejects(
        () => importWorkspacePackage('nonexistent-mj-db-driver', {}),
        /set MJ_ROOT to the MemberJunction workspace root/i,
      );
      await assert.rejects(
        () => importWorkspacePackage('nonexistent-mj-db-driver', { MJ_ROOT: fakeRoot }),
        /MJ_ROOT=".*mj-community-fake-mj-root-.*" did not resolve "nonexistent-mj-db-driver"/,
      );
    } finally {
      rmSync(fakeRoot, { recursive: true, force: true });
    }
  });
});
