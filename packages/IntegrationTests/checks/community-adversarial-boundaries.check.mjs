/**
 * Integration Check Bundle: `community-adversarial-boundaries`
 *
 * Wraps the adversarial RLS/boundary check module (`forum-artifact-adversarial-boundaries.check.mjs`),
 * runs SQLite FK referential integrity verification on the isolated fixture world, and verifies
 * live database entity-permission & RLS filter bindings for `Space Participant` on
 * `MJ_BizApps_Community: Forums` and `MJ_BizApps_Community: Forum Posts`.
 */
import assert from 'node:assert/strict';
import { VerifyArtifactWorldSqliteReferentialIntegrity } from '../world/community-artifact-world-provider.mjs';
import {
  CreateProviderRunView,
  ExecuteRunViewsBatch,
  RegisterBundle,
} from './registry-loader.mjs';

export const COMMUNITY_ADVERSARIAL_BOUNDARIES_BUNDLE = 'community-adversarial-boundaries';

const FORUMS_READ_RLS_FILTER_ID = 'C8A17400-4E12-4B8F-9A10-100000000001';
const FORUM_POSTS_READ_RLS_FILTER_ID = 'C8A17400-4E12-4B8F-9A10-100000000002';

/**
 * Ordered checks for the `community-adversarial-boundaries` bundle.
 */
export const COMMUNITY_ADVERSARIAL_BOUNDARIES_CHECKS = Object.freeze([
  {
    Id: 'community-adversarial-boundaries.AB1',
    Name: 'AB1 — Cross-tenant RLS denial, muted/removed access, revoked fallback, invalid pin, SQL-injection, and chunking checks',
    RequiresMutation: false,
    Fn: async () => {
      const mod = await import('./forum-artifact-adversarial-boundaries.check.mjs');
      const summary = await mod.RunForumArtifactAdversarialBoundaryChecks();
      assert.equal(summary?.passed, true, 'RunForumArtifactAdversarialBoundaryChecks() must pass.');
      assert.equal(summary.checkCount, 5, `Expected 5 adversarial boundary checks, got ${summary.checkCount}.`);
      for (const item of summary.checks) {
        assert.equal(item.passed, true, `Adversarial boundary sub-check failed: ${item.check}`);
      }
    },
  },
  {
    Id: 'community-adversarial-boundaries.AB2',
    Name: 'AB2 — Isolated artifact world maintains zero SQLite FK violations with expected adversarial dangling IDs absent',
    RequiresMutation: false,
    Fn: async () => {
      const integrity = VerifyArtifactWorldSqliteReferentialIntegrity();
      assert.equal(integrity.foreignKeyViolations, 0, 'Expected zero SQLite FK violations.');
      assert.equal(integrity.revokedArtifactIdAbsent, true, 'Revoked artifact ID must remain absent from Artifact table.');
      assert.equal(integrity.nonExistentVersionAbsent, true, 'Non-existent pinned version ID must remain absent.');
      assert.equal(integrity.adversarialMissingArtifactPosts, 2);
      assert.equal(integrity.adversarialMissingInteractivePosts, 1);
    },
  },
  {
    Id: 'community-adversarial-boundaries.AB3',
    Name: 'AB3 — Live DB enforces Space Participant CanDelete=false and ReadRLSFilterID on Forums and Forum Posts',
    RequiresMutation: false,
    Fn: async (ctx) => {
      const rv = CreateProviderRunView(ctx);
      const results = await ExecuteRunViewsBatch(
        rv,
        [
          {
            EntityName: 'MJ: Entity Permissions',
            ExtraFilter:
              "Entity IN ('MJ_BizApps_Community: Forums','MJ_BizApps_Community: Forum Posts') AND RoleName = 'Space Participant'",
            Fields: ['ID', 'Entity', 'RoleName', 'CanRead', 'CanDelete', 'ReadRLSFilterID'],
            ResultType: 'simple',
            CacheLocal: false,
            MaxRows: 10,
          },
        ],
        ctx.User,
        'community-adversarial-boundaries.AB3',
      );

      const rows = results[0].Results ?? [];
      const byEntity = new Map(rows.map((r) => [String(r.Entity ?? ''), r]));

      const forumsPerm = byEntity.get('MJ_BizApps_Community: Forums');
      assert.ok(forumsPerm, 'Missing Space Participant entity permission row for MJ_BizApps_Community: Forums.');
      assert.equal(Boolean(forumsPerm.CanDelete), false, 'Space Participant must not have CanDelete on Forums.');
      assert.equal(
        String(forumsPerm.ReadRLSFilterID ?? '').trim().toUpperCase(),
        FORUMS_READ_RLS_FILTER_ID,
        'Forums ReadRLSFilterID mismatch for Space Participant.',
      );

      const postsPerm = byEntity.get('MJ_BizApps_Community: Forum Posts');
      assert.ok(postsPerm, 'Missing Space Participant entity permission row for MJ_BizApps_Community: Forum Posts.');
      assert.equal(Boolean(postsPerm.CanDelete), false, 'Space Participant must not have CanDelete on Forum Posts.');
      assert.equal(
        String(postsPerm.ReadRLSFilterID ?? '').trim().toUpperCase(),
        FORUM_POSTS_READ_RLS_FILTER_ID,
        'Forum Posts ReadRLSFilterID mismatch for Space Participant.',
      );
    },
  },
]);

/**
 * Registers the `community-adversarial-boundaries` check bundle on `IntegrationCheckRegistry`.
 */
export async function RegisterCommunityAdversarialBoundaryChecks(registry) {
  return RegisterBundle(
    COMMUNITY_ADVERSARIAL_BOUNDARIES_BUNDLE,
    COMMUNITY_ADVERSARIAL_BOUNDARIES_CHECKS,
    undefined,
    registry,
  );
}
