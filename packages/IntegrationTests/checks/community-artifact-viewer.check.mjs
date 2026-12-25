/**
 * Integration Check Bundle: `community-artifact-viewer`
 *
 * Wraps the functional viewer check module (`forum-artifact-post-viewer.check.mjs`) and adds
 * a live database metadata parity check across the artifact-backed Community entities so
 * `IT-COMMUNITY-0002` runs end-to-end under `IntegrationTestDriver`.
 */
import assert from 'node:assert/strict';
import {
  CreateProviderRunView,
  ExecuteRunViewsBatch,
  RegisterBundle,
} from './registry-loader.mjs';

export const COMMUNITY_ARTIFACT_VIEWER_BUNDLE = 'community-artifact-viewer';

const ARTIFACT_VIEWER_ENTITIES = Object.freeze([
  'MJ: Artifacts',
  'MJ: Artifact Versions',
  'MJ_BizApps_Community: Forum Artifact Posts',
  'MJ_BizApps_Community: Forum Interactive Posts',
  'MJ_BizApps_Community: Forum Posts',
]);

/**
 * Ordered checks for the `community-artifact-viewer` bundle.
 */
export const COMMUNITY_ARTIFACT_VIEWER_CHECKS = Object.freeze([
  {
    Id: 'community-artifact-viewer.AV1',
    Name: 'AV1 — Functional artifact viewer batching, pinned version, interactive post, relational replies, and stale-token checks',
    RequiresMutation: false,
    Fn: async () => {
      const mod = await import('./forum-artifact-post-viewer.check.mjs');
      const summary = await mod.RunForumArtifactPostViewerChecks();
      assert.equal(summary?.passed, true, 'RunForumArtifactPostViewerChecks() must pass.');
      assert.equal(summary.checkCount, 5, `Expected 5 artifact viewer checks, got ${summary.checkCount}.`);
      for (const item of summary.checks) {
        assert.equal(item.passed, true, `Artifact viewer sub-check failed: ${item.check}`);
      }
    },
  },
  {
    Id: 'community-artifact-viewer.AV2',
    Name: 'AV2 — Live DB exposes all artifact-backed Community and MJ: Artifact entities via batched RunViews',
    RequiresMutation: false,
    Fn: async (ctx) => {
      const rv = CreateProviderRunView(ctx);
      const queries = ARTIFACT_VIEWER_ENTITIES.map((entityName) => ({
        EntityName: entityName,
        Fields: ['ID'],
        ResultType: 'simple',
        CacheLocal: false,
        MaxRows: 1,
      }));
      await ExecuteRunViewsBatch(rv, queries, ctx.User, 'community-artifact-viewer.AV2');
    },
  },
]);

/**
 * Registers the `community-artifact-viewer` check bundle on `IntegrationCheckRegistry`.
 */
export async function RegisterCommunityArtifactViewerChecks(registry) {
  return RegisterBundle(
    COMMUNITY_ARTIFACT_VIEWER_BUNDLE,
    COMMUNITY_ARTIFACT_VIEWER_CHECKS,
    undefined,
    registry,
  );
}
