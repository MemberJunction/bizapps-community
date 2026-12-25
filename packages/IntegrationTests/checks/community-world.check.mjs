/**
 * Integration Check Bundle: `community-world`
 *
 * Database-backed `ARCH-WORLD` verification and `world-manifest.community.json` validation
 * executed by `IntegrationTestDriver` for `IT-COMMUNITY-0001`.
 *
 * Uses dialect-neutral batched `RunView.FromMetadataProvider(ctx.Provider).RunViews([...])`
 * queries with `ResultType: 'simple'`, `CacheLocal: false`, narrow `Fields`, and validated
 * RFC-4122 `ID IN (...)` filters so the exact same bundle verifies both SQL Server and PostgreSQL.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  CANONICAL_IDENTITY_EMAIL_SLUGS,
  COMMUNITY_APP_SLUG,
  DEFAULT_WORLD_MANIFEST_FILENAME,
  REQUIRED_UPSTREAM_APP_SLUGS,
  loadWorldManifestFile,
  memberSlug,
  resolveRepoRoot,
} from '../world/export-world-manifest.mjs';
import {
  BuildUuidInFilter,
  ChunkItems,
  CreateProviderRunView,
  ExecuteRunViewsBatch,
  NormalizeAndValidateUuids,
  RegisterBundle,
} from './registry-loader.mjs';

export const COMMUNITY_WORLD_BUNDLE = 'community-world';

function buildChunkedPresenceQueries(specs) {
  const queries = [];
  const meta = [];
  for (const spec of specs) {
    const expectedIds = NormalizeAndValidateUuids(spec.ids, spec.entityName);
    const chunks = ChunkItems(expectedIds);
    for (const chunk of chunks) {
      queries.push({
        EntityName: spec.entityName,
        ExtraFilter: BuildUuidInFilter('ID', chunk, spec.entityName),
        Fields: spec.fields ?? ['ID'],
        ResultType: 'simple',
        CacheLocal: false,
        MaxRows: chunk.length,
      });
      meta.push({ entityName: spec.entityName, expectedChunk: chunk });
    }
  }
  return { queries, meta };
}

function assertAllChunkIdsReturned(meta, results, specs) {
  const foundByEntity = new Map();
  const rowsByEntity = new Map();

  for (let i = 0; i < meta.length; i += 1) {
    const { entityName } = meta[i];
    if (!foundByEntity.has(entityName)) {
      foundByEntity.set(entityName, new Set());
      rowsByEntity.set(entityName, []);
    }
    const idSet = foundByEntity.get(entityName);
    const entityRows = rowsByEntity.get(entityName);
    for (const row of results[i].Results ?? []) {
      if (typeof row?.ID === 'string') {
        idSet.add(row.ID.trim().toUpperCase());
        entityRows.push(row);
      }
    }
  }

  for (const spec of specs) {
    const expectedIds = NormalizeAndValidateUuids(spec.ids, spec.entityName);
    const found = foundByEntity.get(spec.entityName) ?? new Set();
    const missing = expectedIds.filter((id) => !found.has(id));
    assert.equal(
      missing.length,
      0,
      `Missing ${missing.length} canonical ARCH-WORLD row(s) in "${spec.entityName}": ${missing.slice(0, 5).join(', ')}` +
      ' — run scripts/world/certify-seed-world.mjs (or scripts/world/arch-world-loader.mjs --apply-db) first.',
    );
  }

  return rowsByEntity;
}

function resolveManifestPathForCheck(ctx) {
  const repoRoot = resolveRepoRoot();
  const envPath =
    process.env.MJ_WORLD_MANIFEST_PATH?.trim() ||
    process.env.WORLD_MANIFEST_OUTPUT?.trim() ||
    process.env.WORLD_MANIFEST_PATH?.trim() ||
    '';
  const cfgRaw = typeof ctx?.Config?.worldManifestPath === 'string' ? ctx.Config.worldManifestPath.trim() : '';
  const candidate = envPath || cfgRaw || DEFAULT_WORLD_MANIFEST_FILENAME;
  return isAbsolute(candidate) ? candidate : resolve(repoRoot, candidate);
}

/**
 * Ordered checks for the `community-world` bundle.
 */
export const COMMUNITY_WORLD_CHECKS = Object.freeze([
  {
    Id: 'community-world.CW1',
    Name: 'CW1 — ARCH-WORLD canonical MJ: Users, Community Spaces, and Forum Role Types exist in DB',
    RequiresMutation: false,
    Fn: async (ctx) => {
      const rv = CreateProviderRunView(ctx);
      const specs = [
        {
          entityName: 'MJ: Users',
          ids: ARCH_MEMBERS.map((m) => m.ID),
          fields: ['ID', 'Email'],
        },
        {
          entityName: 'MJ_BizApps_Community: Community Spaces',
          ids: ARCH_COMMUNITY_SPACES.map((s) => s.ID),
          fields: ['ID', 'Slug'],
        },
        {
          entityName: 'MJ_BizApps_Community: Forum Role Types',
          ids: ARCH_FORUM_ROLE_TYPES.map((r) => r.ID),
          fields: ['ID', 'Code'],
        },
      ];
      const { queries, meta } = buildChunkedPresenceQueries(specs);
      const results = await ExecuteRunViewsBatch(rv, queries, ctx.User, 'community-world.CW1');
      const rowsByEntity = assertAllChunkIdsReturned(meta, results, specs);

      const userEmailById = new Map(
        (rowsByEntity.get('MJ: Users') ?? []).map((u) => [u.ID.trim().toUpperCase(), String(u.Email ?? '').trim().toLowerCase()]),
      );
      for (const member of ARCH_MEMBERS) {
        const actualEmail = userEmailById.get(member.ID.trim().toUpperCase());
        assert.equal(
          actualEmail,
          member.Email.trim().toLowerCase(),
          `ARCH-WORLD user ${member.ID} email mismatch: expected "${member.Email}", found "${String(actualEmail)}"`,
        );
      }
    },
  },
  {
    Id: 'community-world.CW2',
    Name: 'CW2 — ARCH-WORLD Forums, Topic Tags, Idea Campaigns, Forum Members, Posts, and Interactive Posts exist in DB',
    RequiresMutation: false,
    Fn: async (ctx) => {
      const rv = CreateProviderRunView(ctx);
      const specs = [
        { entityName: 'MJ_BizApps_Community: Forums', ids: ARCH_FORUMS.map((f) => f.ID) },
        { entityName: 'MJ_BizApps_Community: Forum Topic Tags', ids: ARCH_TOPIC_TAGS.map((t) => t.ID) },
        { entityName: 'MJ_BizApps_Community: Forum Idea Campaigns', ids: ARCH_IDEA_CAMPAIGNS.map((c) => c.ID) },
        { entityName: 'MJ_BizApps_Community: Forum Members', ids: ARCH_FORUM_MEMBERS.map((fm) => fm.ID) },
        { entityName: 'MJ_BizApps_Community: Forum Posts', ids: ARCH_POSTS.map((p) => p.ID) },
        { entityName: 'MJ_BizApps_Community: Forum Interactive Posts', ids: ARCH_INTERACTIVE_POSTS.map((ip) => ip.ID) },
      ];
      const { queries, meta } = buildChunkedPresenceQueries(specs);
      const results = await ExecuteRunViewsBatch(rv, queries, ctx.User, 'community-world.CW2');
      assertAllChunkIdsReturned(meta, results, specs);
    },
  },
  {
    Id: 'community-world.CW3',
    Name: 'CW3 — ARCH-WORLD interactive quiz Artifact and Artifact Version v1 exist and align in DB',
    RequiresMutation: false,
    Fn: async (ctx) => {
      const rv = CreateProviderRunView(ctx);
      const artifactFilter = BuildUuidInFilter('ID', [ARCH_INTERACTIVE_ARTIFACT_ID], 'ARCH_INTERACTIVE_ARTIFACT_ID');
      const versionFilter = BuildUuidInFilter('ID', [ARCH_INTERACTIVE_ARTIFACT_VERSION_ID], 'ARCH_INTERACTIVE_ARTIFACT_VERSION_ID');
      const results = await ExecuteRunViewsBatch(
        rv,
        [
          {
            EntityName: 'MJ: Artifacts',
            ExtraFilter: artifactFilter,
            Fields: ['ID', 'Name'],
            ResultType: 'simple',
            CacheLocal: false,
            MaxRows: 1,
          },
          {
            EntityName: 'MJ: Artifact Versions',
            ExtraFilter: versionFilter,
            Fields: ['ID', 'ArtifactID', 'VersionNumber'],
            ResultType: 'simple',
            CacheLocal: false,
            MaxRows: 1,
          },
        ],
        ctx.User,
        'community-world.CW3',
      );

      const artifactRow = results[0].Results?.[0];
      assert.ok(artifactRow, `Missing ARCH-WORLD quiz Artifact ${ARCH_INTERACTIVE_ARTIFACT_ID} in MJ: Artifacts.`);
      assert.equal(
        String(artifactRow.ID).trim().toUpperCase(),
        ARCH_INTERACTIVE_ARTIFACT_ID.toUpperCase(),
      );

      const versionRow = results[1].Results?.[0];
      assert.ok(versionRow, `Missing ARCH-WORLD quiz Artifact Version ${ARCH_INTERACTIVE_ARTIFACT_VERSION_ID} in MJ: Artifact Versions.`);
      assert.equal(
        String(versionRow.ArtifactID).trim().toUpperCase(),
        ARCH_INTERACTIVE_ARTIFACT_ID.toUpperCase(),
        'ARCH-WORLD quiz Artifact Version must reference ARCH_INTERACTIVE_ARTIFACT_ID',
      );
      assert.equal(
        Number(versionRow.VersionNumber),
        1,
        'ARCH-WORLD quiz Artifact Version must be VersionNumber 1',
      );
    },
  },
  {
    Id: 'community-world.CW4',
    Name: 'CW4 — Emitted world-manifest.community.json is valid and matches canonical ARCH-WORLD IDs',
    RequiresMutation: false,
    Fn: async (ctx) => {
      const manifestPath = resolveManifestPathForCheck(ctx);
      assert.equal(
        existsSync(manifestPath),
        true,
        `WorldManifest not found at ${manifestPath}. Run scripts/world/certify-seed-world.mjs or packages/IntegrationTests/world/export-world-manifest.mjs first.`,
      );
      const manifest = loadWorldManifestFile(manifestPath);
      assert.equal(manifest.Layer.AppSlug, COMMUNITY_APP_SLUG, `Unexpected Layer.AppSlug: ${manifest.Layer.AppSlug}`);
      if (ctx?.Config?.requireUpstreamLayers === true) {
        const presentLayers = new Set(manifest.Layers.map((l) => l.AppSlug));
        const missingUpstreams = REQUIRED_UPSTREAM_APP_SLUGS.filter((slug) => !presentLayers.has(slug));
        assert.equal(
          missingUpstreams.length,
          0,
          `WorldManifest at ${manifestPath} is missing required upstream layer(s): ${missingUpstreams.join(', ')}`,
        );
      }

      const memberBySlug = new Map(ARCH_MEMBERS.map((m) => [memberSlug(m), m]));
      for (const slug of CANONICAL_IDENTITY_EMAIL_SLUGS) {
        const expectedMember = memberBySlug.get(slug);
        assert.ok(expectedMember, `ARCH_MEMBERS missing canonical identity slug "${slug}"`);
        assert.equal(
          Object.hasOwn(manifest.Identities, slug),
          true,
          `Manifest missing canonical identity "${slug}" in ${manifestPath}`,
        );
        const identity = manifest.Identities[slug];
        assert.equal(
          String(identity.UserId).trim().toUpperCase(),
          expectedMember.ID.trim().toUpperCase(),
          `Manifest identity "${slug}" UserId mismatch: expected ${expectedMember.ID}, found ${String(identity.UserId)}`,
        );
      }

      const recordIds = new Set(
        Object.values(manifest.Records).map((r) => String(r.Id).trim().toUpperCase()),
      );
      for (const member of ARCH_MEMBERS) {
        assert.equal(
          recordIds.has(member.ID.toUpperCase()),
          true,
          `Manifest missing ARCH-WORLD member ${member.ID} (${member.Email})`,
        );
      }
      for (const space of ARCH_COMMUNITY_SPACES) {
        assert.equal(
          recordIds.has(space.ID.toUpperCase()),
          true,
          `Manifest missing ARCH-WORLD space ${space.ID} (${space.Slug})`,
        );
      }
      for (const forum of ARCH_FORUMS) {
        assert.equal(
          recordIds.has(forum.ID.toUpperCase()),
          true,
          `Manifest missing ARCH-WORLD forum ${forum.ID} (${forum.Slug})`,
        );
      }
      assert.equal(
        recordIds.has(ARCH_INTERACTIVE_ARTIFACT_ID.toUpperCase()),
        true,
        `Manifest missing quiz artifact ${ARCH_INTERACTIVE_ARTIFACT_ID}`,
      );
      assert.equal(
        recordIds.has(ARCH_INTERACTIVE_ARTIFACT_VERSION_ID.toUpperCase()),
        true,
        `Manifest missing quiz artifact version ${ARCH_INTERACTIVE_ARTIFACT_VERSION_ID}`,
      );
    },
  },
]);

export const COMMUNITY_WORLD_LIFECYCLE = Object.freeze({
  SupportsPreserveData: true,
  Setup: async () => {},
  Teardown: async () => {},
});

/**
 * Registers the `community-world` check bundle and lifecycle on `IntegrationCheckRegistry`.
 */
export async function RegisterCommunityWorldChecks(registry) {
  return RegisterBundle(
    COMMUNITY_WORLD_BUNDLE,
    COMMUNITY_WORLD_CHECKS,
    COMMUNITY_WORLD_LIFECYCLE,
    registry,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const manifestDefault = join(resolveRepoRoot(), DEFAULT_WORLD_MANIFEST_FILENAME);
  console.log(
    `community-world bundle defines ${COMMUNITY_WORLD_CHECKS.length} checks (default manifest: ${manifestDefault}).`,
  );
}
