/**
 * Shared loader for `IntegrationCheckRegistry` and dialect-neutral batched `RunView`
 * helpers used by BizApps Community integration check bundles.
 *
 * Resolution order for `IntegrationCheckRegistry`:
 *   1. Active process-global singleton (`globalThis.___SINGLETON__IntegrationCheckRegistry`),
 *      guaranteeing registration lands on the exact same instance created by the running
 *      `mj test` CLI even when CLI and repo resolve different minor/edge copies.
 *   2. Direct ESM import of `@memberjunction/testing-integration/registry` (adopter / hoisted layout).
 *   3. Transitive pnpm resolution via `@memberjunction/cli` -> `@memberjunction/testing-cli`
 *      -> `@memberjunction/testing-integration/registry` (repo strict pnpm layout without
 *      requiring a separate install inside this private package).
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { RunView } from '@memberjunction/core';

const SINGLETON_GLOBAL_KEY = '___SINGLETON__IntegrationCheckRegistry';
const RFC4122_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const DEFAULT_ID_CHUNK_SIZE = 50;

function isRegistryLike(candidate) {
  return (
    candidate !== null &&
    typeof candidate === 'object' &&
    typeof candidate.Register === 'function' &&
    typeof candidate.GetBundle === 'function' &&
    typeof candidate.GetBundleNames === 'function'
  );
}

/**
 * Resolves the active `IntegrationCheckRegistry` singleton without creating a split-brain copy.
 */
export async function ResolveIntegrationCheckRegistry() {
  const existing = globalThis[SINGLETON_GLOBAL_KEY];
  if (isRegistryLike(existing)) {
    return existing;
  }

  try {
    const directMod = await import('@memberjunction/testing-integration/registry');
    if (directMod?.IntegrationCheckRegistry?.Instance) {
      return directMod.IntegrationCheckRegistry.Instance;
    }
  } catch (directErr) {
    const errCode = directErr && typeof directErr === 'object' ? directErr.code : undefined;
    if (errCode !== 'ERR_MODULE_NOT_FOUND' && errCode !== 'MODULE_NOT_FOUND') {
      throw directErr;
    }
  }

  const reqFromHere = createRequire(import.meta.url);
  const cliPkgPath = reqFromHere.resolve('@memberjunction/cli/package.json');
  const reqFromCli = createRequire(cliPkgPath);
  const testingCliPkgPath = reqFromCli.resolve('@memberjunction/testing-cli/package.json');
  const reqFromTestingCli = createRequire(testingCliPkgPath);
  const registryPath = reqFromTestingCli.resolve('@memberjunction/testing-integration/registry');
  const mod = await import(pathToFileURL(registryPath).href);
  if (!mod?.IntegrationCheckRegistry?.Instance) {
    throw new Error(
      `Resolved ${registryPath} but it did not export IntegrationCheckRegistry.Instance.`,
    );
  }
  return mod.IntegrationCheckRegistry.Instance;
}

/**
 * Registers checks (and optional lifecycle) on the given or active `IntegrationCheckRegistry`.
 */
export async function RegisterBundle(bundleName, checks, lifecycle, providedRegistry) {
  const registry = providedRegistry ?? (await ResolveIntegrationCheckRegistry());
  for (const check of checks) {
    assert.ok(
      typeof check.Id === 'string' && check.Id.startsWith(`${bundleName}.`),
      `Check Id "${String(check.Id)}" must be prefixed with "${bundleName}."`,
    );
    registry.Register(check);
  }
  if (lifecycle && typeof registry.RegisterLifecycle === 'function') {
    registry.RegisterLifecycle(bundleName, lifecycle);
  }
  return registry;
}

/**
 * Validates and deduplicates RFC-4122 UUIDs, returning uppercase normalized values.
 */
export function NormalizeAndValidateUuids(ids, label) {
  const seen = new Set();
  const normalized = [];
  for (const raw of ids) {
    assert.equal(typeof raw, 'string', `Expected UUID string for ${label}, received ${typeof raw}`);
    const trimmed = raw.trim();
    assert.match(trimmed, RFC4122_UUID_RE, `Invalid RFC-4122 UUID for ${label}: "${trimmed}"`);
    const upper = trimmed.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      normalized.push(upper);
    }
  }
  return normalized;
}

/**
 * Splits an array into bounded chunks so `ID IN (...)` clauses remain small and portable
 * across both SQL Server and PostgreSQL.
 */
export function ChunkItems(items, chunkSize = DEFAULT_ID_CHUNK_SIZE) {
  const safeSize = Number.isInteger(chunkSize) && chunkSize > 0 ? chunkSize : DEFAULT_ID_CHUNK_SIZE;
  const chunks = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Builds a validated `column IN ('UUID', ...)` filter string.
 */
export function BuildUuidInFilter(columnName, uuids, label) {
  const validated = NormalizeAndValidateUuids(uuids, label);
  assert.ok(validated.length > 0, `Cannot build empty IN filter for ${label}`);
  return `${columnName} IN (${validated.map((id) => `'${id}'`).join(',')})`;
}

/**
 * Creates a `RunView` bound to `ctx.Provider`. Fails loudly if no live provider is present
 * rather than degrading to an in-memory fallback.
 */
export function CreateProviderRunView(ctx) {
  assert.ok(ctx && ctx.Provider, 'IntegrationCheckContext.Provider is required for database-backed checks.');
  return RunView.FromMetadataProvider(ctx.Provider);
}

/**
 * Runs a batch of `RunView` params in a single `RunViews([...])` call with strict failure reporting.
 */
export async function ExecuteRunViewsBatch(rv, paramsList, contextUser, label) {
  assert.ok(Array.isArray(paramsList) && paramsList.length > 0, `RunViews batch for ${label} must be non-empty.`);
  const results = await rv.RunViews(paramsList, contextUser);
  assert.equal(
    Array.isArray(results) && results.length === paramsList.length,
    true,
    `RunViews batch for ${label} returned ${Array.isArray(results) ? results.length : 'non-array'} results for ${paramsList.length} queries.`,
  );
  for (let i = 0; i < paramsList.length; i += 1) {
    const res = results[i];
    assert.equal(
      res?.Success,
      true,
      `Query ${i} (${paramsList[i].EntityName}) failed in ${label}: ${res?.ErrorMessage ?? 'unknown error'}`,
    );
  }
  return results;
}
