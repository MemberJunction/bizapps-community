/**
 * Verifies repo-root `mj.config.cjs`, `testing.checkModules` loading, and full
 * `IntegrationCheckRegistry` registration parity for every `IT-COMMUNITY-*.json` test.
 * Also executes `community-world` (CW1–CW4), `community-artifact-viewer` (AV2), and
 * `community-adversarial-boundaries` (AB2, AB3) against realistic mock providers & temp manifests.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ARCH_COMMUNITY_SPACES,
  ARCH_FORUM_MEMBERS,
  ARCH_FORUM_ROLE_TYPES,
  ARCH_FORUMS,
  ARCH_IDEA_CAMPAIGNS,
  ARCH_INTERACTIVE_POSTS,
  ARCH_MEMBERS,
  ARCH_POSTS,
  ARCH_TOPIC_TAGS,
} from '../../../scripts/world/arch-world-data.mjs';
import {
  ARCH_INTERACTIVE_ARTIFACT_ID,
  ARCH_INTERACTIVE_ARTIFACT_VERSION_ID,
  buildCommunityWorldManifest,
  memberSlug,
  REQUIRED_UPSTREAM_APP_SLUGS,
  serializeWorldManifest,
} from '../world/export-world-manifest.mjs';
import {
  COMMUNITY_INTEGRATION_BUNDLES,
  COMMUNITY_WORLD_CHECKS,
  COMMUNITY_ARTIFACT_VIEWER_CHECKS,
  COMMUNITY_ADVERSARIAL_BOUNDARIES_CHECKS,
  RegisterAllCommunityIntegrationChecks,
  ResolveIntegrationCheckRegistry,
} from '../index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..');
const IT_TESTS_DIR = join(REPO_ROOT, 'metadata-optional', 'integration-test', 'tests');
const MJ_CONFIG_PATH = join(REPO_ROOT, 'mj.config.cjs');
const FIXED_GIT_SHA = '0000000000000000000000000000000000000000';
const FIXED_GENERATED_AT = '2026-12-22T00:00:00.000Z';

function loadFreshMjConfig(envOverrides = {}) {
  const req = createRequire(import.meta.url);
  const savedEnv = {};
  for (const [k, v] of Object.entries(envOverrides)) {
    savedEnv[k] = process.env[k];
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    delete req.cache[req.resolve(MJ_CONFIG_PATH)];
    return req(MJ_CONFIG_PATH);
  } finally {
    for (const [k, prev] of Object.entries(savedEnv)) {
      if (prev === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = prev;
      }
    }
    delete req.cache[req.resolve(MJ_CONFIG_PATH)];
  }
}

const ENTITY_PERMISSIONS_FIELDS = new Set([
  'ID',
  'EntityID',
  'RoleID',
  'CanCreate',
  'CanRead',
  'CanUpdate',
  'CanDelete',
  'ReadRLSFilterID',
  'CreateRLSFilterID',
  'UpdateRLSFilterID',
  'DeleteRLSFilterID',
  '__mj_CreatedAt',
  '__mj_UpdatedAt',
  'Type',
  'Entity',
  'RoleName',
  'RoleSQLName',
  'CreateRLSFilter',
  'ReadRLSFilter',
  'UpdateRLSFilter',
  'DeleteRLSFilter',
]);

const ENTITY_FIELD_ALLOW_LISTS = new Map([
  ['MJ: Entity Permissions', ENTITY_PERMISSIONS_FIELDS],
]);

function buildArchWorldRowsByEntity() {
  return new Map([
    ['MJ: Users', ARCH_MEMBERS.map((m) => ({ ID: m.ID, Email: m.Email }))],
    ['MJ_BizApps_Community: Community Spaces', ARCH_COMMUNITY_SPACES.map((s) => ({ ID: s.ID, Slug: s.Slug }))],
    ['MJ_BizApps_Community: Forum Role Types', ARCH_FORUM_ROLE_TYPES.map((r) => ({ ID: r.ID, Code: r.Code }))],
    ['MJ_BizApps_Community: Forums', ARCH_FORUMS.map((f) => ({ ID: f.ID }))],
    ['MJ_BizApps_Community: Forum Topic Tags', ARCH_TOPIC_TAGS.map((t) => ({ ID: t.ID }))],
    ['MJ_BizApps_Community: Forum Idea Campaigns', ARCH_IDEA_CAMPAIGNS.map((c) => ({ ID: c.ID }))],
    ['MJ_BizApps_Community: Forum Members', ARCH_FORUM_MEMBERS.map((fm) => ({ ID: fm.ID }))],
    ['MJ_BizApps_Community: Forum Posts', ARCH_POSTS.map((p) => ({ ID: p.ID }))],
    ['MJ_BizApps_Community: Forum Interactive Posts', ARCH_INTERACTIVE_POSTS.map((ip) => ({ ID: ip.ID }))],
    ['MJ: Artifacts', [{ ID: ARCH_INTERACTIVE_ARTIFACT_ID, Name: 'IBC 2027 Mass Timber Readiness Challenge' }]],
    [
      'MJ: Artifact Versions',
      [{ ID: ARCH_INTERACTIVE_ARTIFACT_VERSION_ID, ArtifactID: ARCH_INTERACTIVE_ARTIFACT_ID, VersionNumber: 1 }],
    ],
    ['MJ_BizApps_Community: Forum Artifact Posts', []],
    [
      'MJ: Entity Permissions',
      [
        {
          ID: 'C8A17500-4E12-4B8F-9A10-100000000002',
          Entity: 'MJ_BizApps_Community: Forums',
          RoleName: 'Space Participant',
          CanRead: true,
          CanDelete: false,
          ReadRLSFilterID: 'C8A17400-4E12-4B8F-9A10-100000000001',
        },
        {
          ID: 'C8A17500-4E12-4B8F-9A10-100000000004',
          Entity: 'MJ_BizApps_Community: Forum Posts',
          RoleName: 'Space Participant',
          CanRead: true,
          CanDelete: false,
          ReadRLSFilterID: 'C8A17400-4E12-4B8F-9A10-100000000002',
        },
        {
          ID: 'C8A17500-4E12-4B8F-9A10-100000000091',
          Entity: 'MJ_BizApps_Community: Forums',
          RoleName: 'Developer',
          CanRead: true,
          CanDelete: true,
          ReadRLSFilterID: null,
        },
        {
          ID: 'C8A17500-4E12-4B8F-9A10-100000000092',
          Entity: 'MJ_BizApps_Community: Forum Posts',
          RoleName: 'Developer',
          CanRead: true,
          CanDelete: true,
          ReadRLSFilterID: null,
        },
      ],
    ],
  ]);
}

function assertAllowedField(entityName, column, allowList, context) {
  if (allowList && !allowList.has(column)) {
    throw new Error(`Invalid ${context} column "${column}" for entity "${entityName}".`);
  }
}

function makeMockProvider(rowsByEntity, recordedBatches = []) {
  return {
    async RunViews(paramsArray) {
      recordedBatches.push(paramsArray);
      return paramsArray.map((params) => {
        const allowList = ENTITY_FIELD_ALLOW_LISTS.get(params.EntityName);
        if (allowList && Array.isArray(params.Fields)) {
          for (const field of params.Fields) {
            assertAllowedField(params.EntityName, field, allowList, 'Fields');
          }
        }

        const allRows = rowsByEntity.get(params.EntityName) ?? [];
        const filter = String(params.ExtraFilter ?? '').trim();
        let filtered = allRows;
        if (filter.length > 0) {
          const clauses = filter.split(/\s+AND\s+/i);
          for (const clause of clauses) {
            const trimmed = clause.trim();
            const inMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+IN\s*\(([^)]+)\)$/i);
            const eqMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*'((?:''|[^'])*)'$/i);
            if (inMatch) {
              const column = inMatch[1];
              assertAllowedField(params.EntityName, column, allowList, 'ExtraFilter');
              const wanted = new Set(
                inMatch[2]
                  .split(',')
                  .map((token) => token.trim().replace(/^'+|'+$/g, '').replace(/''/g, "'").toUpperCase()),
              );
              filtered = filtered.filter((row) => wanted.has(String(row[column] ?? '').trim().toUpperCase()));
            } else if (eqMatch) {
              const column = eqMatch[1];
              assertAllowedField(params.EntityName, column, allowList, 'ExtraFilter');
              const wanted = eqMatch[2].replace(/''/g, "'");
              filtered = filtered.filter((row) => String(row[column] ?? '') === wanted);
            } else if (allowList) {
              throw new Error(`Unsupported ExtraFilter clause "${trimmed}" for entity "${params.EntityName}".`);
            }
          }
        }

        const maxRows = typeof params.MaxRows === 'number' ? params.MaxRows : filtered.length;
        const sliced = filtered.slice(0, maxRows);
        const projected = Array.isArray(params.Fields)
          ? sliced.map((row) => {
              const out = {};
              for (const field of params.Fields) {
                out[field] = row[field];
              }
              return out;
            })
          : sliced;
        return {
          Success: true,
          Results: projected,
          TotalRowCount: filtered.length,
        };
      });
    },
  };
}

describe('Integration check bundles & mj.config.cjs registration parity', () => {
  it('exposes valid mj.config.cjs with testing.checkModules, DB env wiring, and no outOfOrder: true', async () => {
    assert.equal(existsSync(MJ_CONFIG_PATH), true, 'Repo-root mj.config.cjs must exist.');
    const rawText = readFileSync(MJ_CONFIG_PATH, 'utf8');
    assert.doesNotMatch(
      rawText,
      /^\s*[^/]*outOfOrder\s*:\s*true/m,
      'mj.config.cjs must not enable outOfOrder: true.',
    );

    const cfgDefault = loadFreshMjConfig({
      DB_PLATFORM: undefined,
      DB_HOST: 'db.cert.internal',
      DB_PORT: '1434',
      DB_DATABASE: 'mj_community_cert',
      DB_USERNAME: 'mj_runner',
      DB_PASSWORD: 'test-password',
      MJ_CORE_SCHEMA: '__mj',
    });
    assert.equal(cfgDefault.dbPlatform, undefined);
    assert.equal(cfgDefault.dbHost, 'db.cert.internal');
    assert.equal(cfgDefault.dbPort, 1434);
    assert.equal(cfgDefault.dbDatabase, 'mj_community_cert');
    assert.equal(cfgDefault.dbUsername, 'mj_runner');
    assert.equal(cfgDefault.dbPassword, 'test-password');
    assert.equal(cfgDefault.coreSchema, '__mj');
    assert.equal(cfgDefault.entityPackageName, '@mj-biz-apps/community-entities');

    const cfgPg = loadFreshMjConfig({
      DB_PLATFORM: 'postgres',
      DB_PORT: undefined,
      PG_HOST: 'pg.cert.internal',
      PG_PORT: '5433',
      PG_DATABASE: 'mj_pg_cert',
      PG_USER: 'pg_runner',
      PG_PASSWORD: 'test-password',
      DB_HOST: undefined,
      DB_DATABASE: undefined,
      DB_USERNAME: undefined,
      DB_PASSWORD: undefined,
    });
    assert.equal(cfgPg.dbPlatform, 'postgresql');
    assert.equal(cfgPg.dbHost, 'pg.cert.internal');
    assert.equal(cfgPg.dbPort, 5433);
    assert.equal(cfgPg.dbDatabase, 'mj_pg_cert');
    assert.equal(cfgPg.dbUsername, 'pg_runner');
    assert.equal(cfgPg.dbPassword, 'test-password');

    const checkModules = cfgDefault?.testing?.checkModules;
    assert.ok(Array.isArray(checkModules) && checkModules.length > 0, 'testing.checkModules must be non-empty.');
    for (const specifier of checkModules) {
      assert.equal(isAbsolute(specifier), true, `checkModules entry should be absolute: ${specifier}`);
      assert.equal(existsSync(specifier), true, `checkModules target missing on disk: ${specifier}`);
      await import(pathToFileURL(specifier).href);
    }
  });

  it('registers every Configuration.checks[].type from IT-COMMUNITY-*.json as a non-empty bundle', async () => {
    const registry = await ResolveIntegrationCheckRegistry();
    const registeredBundles = new Set(registry.GetBundleNames());

    for (const expectedBundle of COMMUNITY_INTEGRATION_BUNDLES) {
      assert.equal(
        registeredBundles.has(expectedBundle),
        true,
        `Expected bundle "${expectedBundle}" to be registered on IntegrationCheckRegistry.`,
      );
      const bundle = registry.GetBundle(expectedBundle);
      assert.ok(bundle.length > 0, `Registered bundle "${expectedBundle}" must contain at least one check.`);
      for (const check of bundle) {
        assert.ok(check.Id.startsWith(`${expectedBundle}.`), `Bad check Id prefix: ${check.Id}`);
        assert.ok(typeof check.Name === 'string' && check.Name.trim().length > 0, `Missing Name on ${check.Id}`);
        assert.equal(typeof check.Fn, 'function', `Fn must be a function on ${check.Id}`);
      }
    }

    const itFiles = readdirSync(IT_TESTS_DIR)
      .filter((f) => f.startsWith('IT-COMMUNITY-') && f.endsWith('.json'))
      .sort();
    assert.ok(itFiles.length >= 2, 'Expected IT-COMMUNITY-*.json files.');

    for (const filename of itFiles) {
      const parsed = JSON.parse(readFileSync(join(IT_TESTS_DIR, filename), 'utf8'));
      const config = parsed?.fields?.Configuration;
      assert.equal(
        config?.bundleRegistrationStatus,
        'registered',
        `${filename} must declare bundleRegistrationStatus: "registered".`,
      );
      const checks = config?.checks ?? [];
      assert.ok(checks.length > 0, `${filename} must declare at least one check bundle.`);
      for (const sel of checks) {
        const bundle = registry.GetBundle(sel.type);
        assert.ok(
          Array.isArray(bundle) && bundle.length > 0,
          `${filename} references unregistered or empty bundle "${sel.type}".`,
        );
      }
    }

    // Lifecycle & idempotency check
    const lifecycle = registry.GetLifecycle('community-world');
    assert.ok(lifecycle, 'community-world must register a BundleLifecycle.');
    assert.equal(lifecycle.SupportsPreserveData, true, 'community-world lifecycle must support noTeardown preservation.');

    // Calling registration a second time must be idempotent (zero duplicate-check throw)
    await RegisterAllCommunityIntegrationChecks(registry);
  });

  it('loads checkModules cleanly via @memberjunction/testing-cli LoadCheckModules', async () => {
    const reqFromHere = createRequire(import.meta.url);
    const cliPkg = reqFromHere.resolve('@memberjunction/cli/package.json');
    const reqFromCli = createRequire(cliPkg);
    const testingCliPkg = reqFromCli.resolve('@memberjunction/testing-cli/package.json');
    const reqFromTestingCli = createRequire(testingCliPkg);
    const loaderPath = reqFromTestingCli.resolve('@memberjunction/testing-cli/dist/utils/check-module-loader.js');
    const { LoadCheckModules } = await import(pathToFileURL(loaderPath).href);

    const cfg = loadFreshMjConfig({});
    const summary = await LoadCheckModules(cfg.testing.checkModules, REPO_ROOT);
    assert.deepEqual(summary.Failed, [], `LoadCheckModules reported failures: ${JSON.stringify(summary.Failed)}`);
    assert.deepEqual(summary.Loaded, cfg.testing.checkModules);
  });

  it('executes community-world CW1-CW4 with batched Simple RunViews and fails loudly on missing IDs or manifest', async () => {
    const fullRows = buildArchWorldRowsByEntity();
    const batches = [];
    const ctx = {
      User: { ID: ARCH_MEMBERS[0].ID, Name: ARCH_MEMBERS[0].Name },
      Provider: makeMockProvider(fullRows, batches),
      Config: {},
    };

    const cw1 = COMMUNITY_WORLD_CHECKS.find((c) => c.Id === 'community-world.CW1');
    const cw2 = COMMUNITY_WORLD_CHECKS.find((c) => c.Id === 'community-world.CW2');
    const cw3 = COMMUNITY_WORLD_CHECKS.find((c) => c.Id === 'community-world.CW3');
    const cw4 = COMMUNITY_WORLD_CHECKS.find((c) => c.Id === 'community-world.CW4');

    await cw1.Fn(ctx);
    await cw2.Fn(ctx);
    await cw3.Fn(ctx);

    assert.equal(batches.length, 3, 'CW1, CW2, and CW3 must each issue exactly one RunViews batch.');
    for (const batch of batches) {
      for (const query of batch) {
        assert.equal(query.ResultType, 'simple', `Expected ResultType 'simple' on ${query.EntityName}`);
        assert.equal(query.CacheLocal, false, `Expected CacheLocal: false on ${query.EntityName}`);
        assert.match(query.ExtraFilter, /^ID IN \(/, `Expected validated ID IN (...) on ${query.EntityName}`);
      }
    }

    // Negative check: drop one canonical Forum and ensure CW2 fails loudly
    const incompleteRows = buildArchWorldRowsByEntity();
    incompleteRows.set('MJ_BizApps_Community: Forums', ARCH_FORUMS.slice(1).map((f) => ({ ID: f.ID })));
    await assert.rejects(
      () => cw2.Fn({ ...ctx, Provider: makeMockProvider(incompleteRows) }),
      /Missing 1 canonical ARCH-WORLD row\(s\) in "MJ_BizApps_Community: Forums"/,
    );

    // CW4: pass with valid emitted manifest, fail with missing file
    const tempDir = mkdtempSync(join(tmpdir(), 'mj-community-world-check-'));
    try {
      const manifestPath = join(tempDir, 'world-manifest.community.json');
      const manifest = buildCommunityWorldManifest({
        generatedAt: FIXED_GENERATED_AT,
        gitSha: FIXED_GIT_SHA,
      });
      writeFileSync(manifestPath, serializeWorldManifest(manifest), 'utf8');
      await cw4.Fn({ ...ctx, Config: { worldManifestPath: manifestPath } });

      await assert.rejects(
        () => cw4.Fn({ ...ctx, Config: { worldManifestPath: join(tempDir, 'missing.json') } }),
        /WorldManifest not found/,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('CW4 validates merged manifests with extra/shared upstream identities and fails on missing or mismatched canonical identities', async () => {
    const cw4 = COMMUNITY_WORLD_CHECKS.find((c) => c.Id === 'community-world.CW4');
    const ctx = {
      User: { ID: ARCH_MEMBERS[0].ID, Name: ARCH_MEMBERS[0].Name },
      Provider: makeMockProvider(buildArchWorldRowsByEntity()),
      Config: {},
    };
    const rachel = ARCH_MEMBERS.find((m) => memberSlug(m) === 'rachel-goldstein');
    assert.ok(rachel, 'Expected ARCH_MEMBERS to include rachel-goldstein');

    const makeUpstream = (appSlug, identities = {}) => {
      const layer = {
        AppSlug: appSlug,
        Version: '6.3.0-edge.1',
        GitSha: FIXED_GIT_SHA,
        HasNewCommitsSincePriorEdge: true,
        DependsOn: ['core-mj'],
      };
      return {
        SchemaVersion: 1,
        GeneratedAt: FIXED_GENERATED_AT,
        Layer: layer,
        Layers: [layer],
        Identities: identities,
        Records: {},
        SecurityExpectations: [],
        UiCoverageMap: [],
      };
    };

    const upstreams = [
      makeUpstream('mj-bizapps-common', {
        'common-admin': {
          UserId: '11111111-1111-4111-8111-111111111111',
          Email: 'common.admin@example.org',
          AppSlug: 'mj-bizapps-common',
          Description: 'Extra upstream identity',
          RoleNames: ['Space Participant'],
        },
        // Shared canonical identity owned by upstream AppSlug — mergeManifests keeps this entry
        'rachel-goldstein': {
          UserId: rachel.ID,
          Email: rachel.Email,
          AppSlug: 'mj-bizapps-common',
          Description: 'Shared canonical identity from upstream layer',
          RoleNames: ['Space Participant'],
        },
      }),
      makeUpstream('mj-bizapps-tasks', {
        'tasks-owner': {
          UserId: '22222222-2222-4222-8222-222222222222',
          Email: 'tasks.owner@example.org',
          AppSlug: 'mj-bizapps-tasks',
          Description: 'Extra tasks identity',
          RoleNames: ['Space Participant'],
        },
      }),
      makeUpstream('mj-bizapps-collaboration'),
      makeUpstream('mj-bizapps-forms'),
    ];

    const tempDir = mkdtempSync(join(tmpdir(), 'mj-community-cw4-merged-'));
    try {
      const merged = buildCommunityWorldManifest({
        generatedAt: FIXED_GENERATED_AT,
        gitSha: FIXED_GIT_SHA,
        upstreamManifests: upstreams,
        requireUpstreamManifests: true,
      });
      assert.equal(Object.keys(merged.Identities).length, 9, 'Expected 7 canonical + 2 extra upstream identities.');
      assert.equal(
        merged.Identities['rachel-goldstein'].AppSlug,
        'mj-bizapps-common',
        'Upstream merge must keep shared canonical entry under upstream AppSlug.',
      );

      const mergedPath = join(tempDir, 'world-manifest.merged.json');
      writeFileSync(mergedPath, serializeWorldManifest(merged), 'utf8');

      // Passes with extra upstream identities, shared AppSlug, and requireUpstreamLayers enabled
      await cw4.Fn({
        ...ctx,
        Config: { worldManifestPath: mergedPath, requireUpstreamLayers: true },
      });

      // Negative check: drop one canonical identity from the merged manifest
      const missingIdentity = {
        ...merged,
        Identities: { ...merged.Identities },
      };
      delete missingIdentity.Identities['samuel-okafor'];
      const missingPath = join(tempDir, 'world-manifest.missing-id.json');
      writeFileSync(missingPath, serializeWorldManifest(missingIdentity), 'utf8');
      await assert.rejects(
        () => cw4.Fn({ ...ctx, Config: { worldManifestPath: missingPath } }),
        /Manifest missing canonical identity "samuel-okafor"/,
      );

      // Negative check: mismatch UserId on a canonical identity
      const wrongUserId = {
        ...merged,
        Identities: {
          ...merged.Identities,
          'samuel-okafor': {
            ...merged.Identities['samuel-okafor'],
            UserId: '33333333-3333-4333-8333-333333333333',
          },
        },
      };
      const wrongUserPath = join(tempDir, 'world-manifest.wrong-user.json');
      writeFileSync(wrongUserPath, serializeWorldManifest(wrongUserId), 'utf8');
      await assert.rejects(
        () => cw4.Fn({ ...ctx, Config: { worldManifestPath: wrongUserPath } }),
        /Manifest identity "samuel-okafor" UserId mismatch/,
      );

      // Negative check: requireUpstreamLayers fails on community-only manifest
      const communityOnly = buildCommunityWorldManifest({
        generatedAt: FIXED_GENERATED_AT,
        gitSha: FIXED_GIT_SHA,
      });
      const communityOnlyPath = join(tempDir, 'world-manifest.community-only.json');
      writeFileSync(communityOnlyPath, serializeWorldManifest(communityOnly), 'utf8');

      // Without requireUpstreamLayers, community-only manifest still passes
      await cw4.Fn({ ...ctx, Config: { worldManifestPath: communityOnlyPath } });

      // With requireUpstreamLayers: true, all 4 missing upstream layers are reported
      await assert.rejects(
        () => cw4.Fn({ ...ctx, Config: { worldManifestPath: communityOnlyPath, requireUpstreamLayers: true } }),
        (err) => {
          assert.match(err.message, /missing required upstream layer\(s\)/);
          for (const slug of REQUIRED_UPSTREAM_APP_SLUGS) {
            assert.ok(err.message.includes(slug), `Expected error to mention missing layer "${slug}": ${err.message}`);
          }
          return true;
        },
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('CW4 resolves manifest path via MJ_WORLD_MANIFEST_PATH > WORLD_MANIFEST_OUTPUT > WORLD_MANIFEST_PATH > config', async () => {
    const cw4 = COMMUNITY_WORLD_CHECKS.find((c) => c.Id === 'community-world.CW4');
    const ctx = {
      User: { ID: ARCH_MEMBERS[0].ID, Name: ARCH_MEMBERS[0].Name },
      Provider: makeMockProvider(buildArchWorldRowsByEntity()),
      Config: {},
    };
    const tempDir = mkdtempSync(join(tmpdir(), 'mj-community-cw4-env-'));
    const envKeys = ['MJ_WORLD_MANIFEST_PATH', 'WORLD_MANIFEST_OUTPUT', 'WORLD_MANIFEST_PATH'];
    const saved = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
    try {
      const validPath = join(tempDir, 'valid-manifest.json');
      const missingPath = join(tempDir, 'missing-manifest.json');
      const manifest = buildCommunityWorldManifest({
        generatedAt: FIXED_GENERATED_AT,
        gitSha: FIXED_GIT_SHA,
      });
      writeFileSync(validPath, serializeWorldManifest(manifest), 'utf8');

      // WORLD_MANIFEST_OUTPUT honored ahead of WORLD_MANIFEST_PATH and Config.worldManifestPath
      delete process.env.MJ_WORLD_MANIFEST_PATH;
      process.env.WORLD_MANIFEST_OUTPUT = validPath;
      process.env.WORLD_MANIFEST_PATH = missingPath;
      await cw4.Fn({ ...ctx, Config: { worldManifestPath: missingPath } });

      // Whitespace-only MJ_WORLD_MANIFEST_PATH falls through to WORLD_MANIFEST_OUTPUT
      process.env.MJ_WORLD_MANIFEST_PATH = '   ';
      process.env.WORLD_MANIFEST_OUTPUT = validPath;
      await cw4.Fn({ ...ctx, Config: { worldManifestPath: missingPath } });

      // MJ_WORLD_MANIFEST_PATH takes precedence over WORLD_MANIFEST_OUTPUT
      process.env.MJ_WORLD_MANIFEST_PATH = missingPath;
      process.env.WORLD_MANIFEST_OUTPUT = validPath;
      await assert.rejects(
        () => cw4.Fn({ ...ctx, Config: { worldManifestPath: validPath } }),
        new RegExp(`WorldManifest not found at .*missing-manifest\\.json`),
      );
    } finally {
      for (const k of envKeys) {
        if (saved[k] === undefined) {
          delete process.env[k];
        } else {
          process.env[k] = saved[k];
        }
      }
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('executes community-artifact-viewer.AV2 and community-adversarial-boundaries.AB2/AB3 accurately', async () => {
    const fullRows = buildArchWorldRowsByEntity();
    const ctx = {
      User: { ID: ARCH_MEMBERS[0].ID, Name: ARCH_MEMBERS[0].Name },
      Provider: makeMockProvider(fullRows),
      Config: {},
    };

    const av2 = COMMUNITY_ARTIFACT_VIEWER_CHECKS.find((c) => c.Id === 'community-artifact-viewer.AV2');
    const ab2 = COMMUNITY_ADVERSARIAL_BOUNDARIES_CHECKS.find((c) => c.Id === 'community-adversarial-boundaries.AB2');
    const ab3 = COMMUNITY_ADVERSARIAL_BOUNDARIES_CHECKS.find((c) => c.Id === 'community-adversarial-boundaries.AB3');

    await av2.Fn(ctx);
    await ab2.Fn(ctx);
    await ab3.Fn(ctx);

    // Negative check: AB3 must fail if CanDelete flips to true on Forums
    const badPerms = buildArchWorldRowsByEntity();
    badPerms.set('MJ: Entity Permissions', [
      {
        ID: 'C8A17500-4E12-4B8F-9A10-100000000002',
        Entity: 'MJ_BizApps_Community: Forums',
        RoleName: 'Space Participant',
        CanRead: true,
        CanDelete: true,
        ReadRLSFilterID: 'C8A17400-4E12-4B8F-9A10-100000000001',
      },
      {
        ID: 'C8A17500-4E12-4B8F-9A10-100000000004',
        Entity: 'MJ_BizApps_Community: Forum Posts',
        RoleName: 'Space Participant',
        CanRead: true,
        CanDelete: false,
        ReadRLSFilterID: 'C8A17400-4E12-4B8F-9A10-100000000002',
      },
      {
        ID: 'C8A17500-4E12-4B8F-9A10-100000000091',
        Entity: 'MJ_BizApps_Community: Forums',
        RoleName: 'Developer',
        CanRead: true,
        CanDelete: false,
        ReadRLSFilterID: 'C8A17400-4E12-4B8F-9A10-100000000001',
      },
    ]);
    await assert.rejects(
      () => ab3.Fn({ ...ctx, Provider: makeMockProvider(badPerms) }),
      /must not have CanDelete on Forums/,
    );

    // Negative check: mock provider rejects nonexistent Role column in Fields or ExtraFilter
    const strictProvider = makeMockProvider(fullRows);
    await assert.rejects(
      () =>
        strictProvider.RunViews([
          {
            EntityName: 'MJ: Entity Permissions',
            ExtraFilter: "Entity = 'MJ_BizApps_Community: Forums' AND Role = 'Space Participant'",
            Fields: ['ID', 'Entity', 'RoleName'],
          },
        ]),
      /Invalid ExtraFilter column "Role" for entity "MJ: Entity Permissions"/,
    );
    await assert.rejects(
      () =>
        strictProvider.RunViews([
          {
            EntityName: 'MJ: Entity Permissions',
            ExtraFilter: "Entity = 'MJ_BizApps_Community: Forums' AND RoleName = 'Space Participant'",
            Fields: ['ID', 'Entity', 'Role'],
          },
        ]),
      /Invalid Fields column "Role" for entity "MJ: Entity Permissions"/,
    );

    // Verify Entity and RoleName predicates isolate matching rows from other roles
    const [forumsOnly] = await strictProvider.RunViews([
      {
        EntityName: 'MJ: Entity Permissions',
        ExtraFilter: "Entity = 'MJ_BizApps_Community: Forums' AND RoleName = 'Space Participant'",
        Fields: ['ID', 'Entity', 'RoleName', 'CanDelete'],
      },
    ]);
    assert.equal(forumsOnly.Results.length, 1);
    assert.equal(forumsOnly.Results[0].RoleName, 'Space Participant');
    assert.equal(forumsOnly.Results[0].CanDelete, false);
    assert.equal(forumsOnly.Results[0].ReadRLSFilterID, undefined);

    // Negative check: AB3 fails when Space Participant rows are missing even if another role exists
    const otherRoleOnly = buildArchWorldRowsByEntity();
    otherRoleOnly.set('MJ: Entity Permissions', [
      {
        ID: 'C8A17500-4E12-4B8F-9A10-100000000091',
        Entity: 'MJ_BizApps_Community: Forums',
        RoleName: 'Developer',
        CanRead: true,
        CanDelete: false,
        ReadRLSFilterID: 'C8A17400-4E12-4B8F-9A10-100000000001',
      },
      {
        ID: 'C8A17500-4E12-4B8F-9A10-100000000092',
        Entity: 'MJ_BizApps_Community: Forum Posts',
        RoleName: 'Developer',
        CanRead: true,
        CanDelete: false,
        ReadRLSFilterID: 'C8A17400-4E12-4B8F-9A10-100000000002',
      },
    ]);
    await assert.rejects(
      () => ab3.Fn({ ...ctx, Provider: makeMockProvider(otherRoleOnly) }),
      /Missing Space Participant entity permission row for MJ_BizApps_Community: Forums/,
    );
  });
});
