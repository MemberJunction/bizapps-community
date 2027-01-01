/**
 * @mj-biz-apps/community-integration-tests — IntegrationCheckRegistry bundle entry point.
 *
 * Loaded by `mj test run` / `mj test suite` via repo-root `mj.config.cjs` (`testing.checkModules`).
 * Importing this module registers all three check bundles referenced by `IT-COMMUNITY-0001.json`
 * and `IT-COMMUNITY-0002.json`:
 *   - `community-world`                 CW1–CW4   DB-backed ARCH-WORLD verification & manifest check
 *   - `community-artifact-viewer`       AV1–AV2   Artifact viewer batching/pinning checks & live entity parity
 *   - `community-adversarial-boundaries` AB1–AB3  Adversarial RLS/boundary checks, SQLite FK check, live perm/RLS check
 */
import {
  COMMUNITY_ADVERSARIAL_BOUNDARIES_BUNDLE,
  COMMUNITY_ADVERSARIAL_BOUNDARIES_CHECKS,
  RegisterCommunityAdversarialBoundaryChecks,
} from './checks/community-adversarial-boundaries.check.mjs';
import {
  COMMUNITY_ARTIFACT_VIEWER_BUNDLE,
  COMMUNITY_ARTIFACT_VIEWER_CHECKS,
  RegisterCommunityArtifactViewerChecks,
} from './checks/community-artifact-viewer.check.mjs';
import {
  COMMUNITY_WORLD_BUNDLE,
  COMMUNITY_WORLD_CHECKS,
  COMMUNITY_WORLD_LIFECYCLE,
  RegisterCommunityWorldChecks,
} from './checks/community-world.check.mjs';
import { ResolveIntegrationCheckRegistry } from './checks/registry-loader.mjs';

export const COMMUNITY_INTEGRATION_BUNDLES = Object.freeze([
  COMMUNITY_WORLD_BUNDLE,
  COMMUNITY_ARTIFACT_VIEWER_BUNDLE,
  COMMUNITY_ADVERSARIAL_BOUNDARIES_BUNDLE,
]);

/**
 * Registers all three BizApps Community integration check bundles on the shared
 * `IntegrationCheckRegistry`. Idempotent across repeated calls.
 */
export async function RegisterAllCommunityIntegrationChecks(providedRegistry) {
  const registry = providedRegistry ?? (await ResolveIntegrationCheckRegistry());
  await RegisterCommunityWorldChecks(registry);
  await RegisterCommunityArtifactViewerChecks(registry);
  await RegisterCommunityAdversarialBoundaryChecks(registry);
  return registry;
}

export async function LoadCommunityIntegrationTests() {
  return RegisterAllCommunityIntegrationChecks();
}

export {
  COMMUNITY_ADVERSARIAL_BOUNDARIES_BUNDLE,
  COMMUNITY_ADVERSARIAL_BOUNDARIES_CHECKS,
  COMMUNITY_ARTIFACT_VIEWER_BUNDLE,
  COMMUNITY_ARTIFACT_VIEWER_CHECKS,
  COMMUNITY_WORLD_BUNDLE,
  COMMUNITY_WORLD_CHECKS,
  COMMUNITY_WORLD_LIFECYCLE,
  RegisterCommunityAdversarialBoundaryChecks,
  RegisterCommunityArtifactViewerChecks,
  RegisterCommunityWorldChecks,
  ResolveIntegrationCheckRegistry,
};

await RegisterAllCommunityIntegrationChecks();
