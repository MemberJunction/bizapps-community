#!/usr/bin/env node
/**
 * Canonical PascalCase `WorldManifest` emitter, validator, and 4-way upstream DAG
 * merger for `bizapps-community` (Release Fortress Stage B Level 4).
 *
 * Strictly conforms to MemberJunction's locked PascalCase `WorldManifest` contract
 * (`RF-MJ-1b`, `RF-COMMON-1`, `RF-TASKS-1`, `RF-COLLAB-1`, `RF-FORMS-1`):
 *   - `SchemaVersion: 1`
 *   - `GeneratedAt`
 *   - `Layer: { AppSlug, Version, GitSha, HasNewCommitsSincePriorEdge, DependsOn }`
 *   - `Layers: WorldManifestLayer[]`
 *   - `Identities: Record<string, WorldManifestIdentity>` (real `MJ: Users` UUIDs)
 *   - `Records: Record<string, WorldManifestRecord>` (flat dotted map; People kept in Records)
 *   - `SecurityExpectations: WorldManifestSecurityExpectation[]`
 *   - `UiCoverageMap: WorldManifestUiCoverageEntry[]`
 *
 * Usage:
 *   node packages/IntegrationTests/world/export-world-manifest.mjs [options]
 *     --out <path>
 *     --git-sha <sha>
 *     --generated-at <iso>
 *     --core-manifest <path>
 *     --common-manifest <path>
 *     --tasks-manifest <path>
 *     --collaboration-manifest <path>
 *     --forms-manifest <path>
 *     --upstream <path>
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WORLD_ARTIFACT_VERSIONS,
  WORLD_ARTIFACTS,
  WORLD_FORUM_ARTIFACT_POSTS,
  WORLD_FORUM_INTERACTIVE_POSTS,
  WORLD_FORUM_POST_REPLIES,
  WORLD_FORUMS,
  WORLD_ORGANIZATIONS,
  WORLD_PEOPLE,
  WORLD_PERMISSIONS,
  WORLD_ROLES,
  WORLD_SPACES,
} from './community-artifact-world.mjs';

export const COMMUNITY_APP_SLUG = 'bizapps-community';
export const COMMUNITY_DEPENDS_ON = Object.freeze([
  'core-mj',
  'bizapps-common',
  'bizapps-tasks',
  'bizapps-collaboration',
  'bizapps-forms',
]);
export const DEFAULT_WORLD_MANIFEST_FILENAME = 'world-manifest.community.json';

const ORGANIZATIONS_ENTITY = 'MJ_BizApps_Common: Organizations';
const SPACES_ENTITY = 'MJ_BizApps_Community: Community Spaces';
const PEOPLE_ENTITY = 'MJ_BizApps_Common: People';
const ROLES_ENTITY = 'MJ_BizApps_Community: Forum Role Types';
const PERMISSIONS_ENTITY = 'MJ_BizApps_Community: Forum Members';
const FORUMS_ENTITY = 'MJ_BizApps_Community: Forums';
const ARTIFACTS_ENTITY = 'MJ: Artifacts';
const ARTIFACT_VERSIONS_ENTITY = 'MJ: Artifact Versions';
const FORUM_ARTIFACT_POSTS_ENTITY = 'MJ_BizApps_Community: Forum Artifact Posts';
const FORUM_INTERACTIVE_POSTS_ENTITY = 'MJ_BizApps_Community: Forum Interactive Posts';
const FORUM_POSTS_ENTITY = 'MJ_BizApps_Community: Forum Posts';

const RFC4122_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const GENERAL_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const RECORD_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const VALID_OPERATIONS = new Set(['read', 'create', 'update', 'delete', 'execute']);

const UPSTREAM_ENV_SPECS = Object.freeze([
  { key: 'coreMjManifestPath', envVar: 'CORE_MJ_WORLD_MANIFEST_PATH', label: 'core-mj' },
  { key: 'commonManifestPath', envVar: 'COMMON_WORLD_MANIFEST_PATH', label: 'bizapps-common' },
  { key: 'tasksManifestPath', envVar: 'TASKS_WORLD_MANIFEST_PATH', label: 'bizapps-tasks' },
  { key: 'collaborationManifestPath', envVar: 'COLLABORATION_WORLD_MANIFEST_PATH', label: 'bizapps-collaboration' },
  { key: 'formsManifestPath', envVar: 'FORMS_WORLD_MANIFEST_PATH', label: 'bizapps-forms' },
]);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKeyFieldValue(value) {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function normalizeUuid(value) {
  return value.trim().toUpperCase();
}

/** Validates a non-nil 8-4-4-4-12 hex UUID (matches `@memberjunction/global` `IsValidUUID` semantics). */
export function isValidUuid(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === NIL_UUID) return false;
  return GENERAL_UUID_RE.test(trimmed);
}

/** Validates a non-nil RFC-4122 UUID (version 1-5, variant 8/9/a/b). */
export function isValidRfc4122Uuid(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === NIL_UUID) return false;
  return RFC4122_UUID_RE.test(trimmed);
}

export function assertValidRfc4122Uuid(value, label) {
  if (!isValidRfc4122Uuid(value)) {
    throw new Error(`Invalid RFC-4122 UUID for ${label}: "${String(value)}"`);
  }
  return normalizeUuid(value);
}

function normalizeRecordId(value) {
  const trimmed = value.trim();
  return isValidUuid(trimmed) ? trimmed.toUpperCase() : trimmed;
}

function recordIdsEqual(a, b) {
  if (isValidUuid(a) && isValidUuid(b)) {
    return normalizeUuid(a) === normalizeUuid(b);
  }
  return a.trim() === b.trim();
}

function sortObjectKeys(record) {
  const sorted = {};
  for (const key of Object.keys(record).sort((a, b) => a.localeCompare(b))) {
    sorted[key] = record[key];
  }
  return sorted;
}

function slugify(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function getCaseInsensitiveProp(obj, key) {
  if (Object.prototype.hasOwnProperty.call(obj, key)) {
    return obj[key];
  }
  const lower = key.toLowerCase();
  const matched = Object.keys(obj).find((k) => k.toLowerCase() === lower);
  return matched !== undefined ? obj[matched] : undefined;
}

export function resolveRepoRoot() {
  let current = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(join(current, 'mj-app.json'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error('Could not locate repo root containing mj-app.json.');
}

export function readAppVersion(repoRoot) {
  const root = repoRoot ?? resolveRepoRoot();
  const mjAppPath = join(root, 'mj-app.json');
  const parsed = JSON.parse(readFileSync(mjAppPath, 'utf8'));
  const version = typeof parsed?.version === 'string' ? parsed.version.trim() : '';
  if (!version) {
    throw new Error(`Missing "version" field in ${mjAppPath}`);
  }
  return version;
}

function resolveGitSha(explicitGitSha) {
  const candidate =
    (typeof explicitGitSha === 'string' ? explicitGitSha.trim() : '') ||
    (process.env.GIT_SHA?.trim() ?? '');
  if (!candidate) {
    console.warn('[export-world-manifest] GIT_SHA is not set; using "unknown" for Layer.GitSha.');
    return 'unknown';
  }
  return candidate;
}

function parseLayer(raw, label, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${label} must be an object.`);
    return null;
  }
  const { AppSlug, Version, GitSha, HasNewCommitsSincePriorEdge, DependsOn } = raw;
  if (typeof AppSlug !== 'string' || !AppSlug.trim()) {
    errors.push(`${label}.AppSlug must be a non-empty string.`);
  }
  if (typeof Version !== 'string' || !Version.trim()) {
    errors.push(`${label}.Version must be a non-empty string.`);
  }
  if (typeof GitSha !== 'string' || !GitSha.trim()) {
    errors.push(`${label}.GitSha must be a non-empty string.`);
  }
  if (typeof HasNewCommitsSincePriorEdge !== 'boolean') {
    errors.push(`${label}.HasNewCommitsSincePriorEdge must be a boolean.`);
  }
  if (!Array.isArray(DependsOn) || !DependsOn.every((d) => typeof d === 'string')) {
    errors.push(`${label}.DependsOn must be a string array.`);
  }
  if (
    typeof AppSlug !== 'string' || !AppSlug.trim() ||
    typeof Version !== 'string' || !Version.trim() ||
    typeof GitSha !== 'string' || !GitSha.trim() ||
    typeof HasNewCommitsSincePriorEdge !== 'boolean' ||
    !Array.isArray(DependsOn) || !DependsOn.every((d) => typeof d === 'string')
  ) {
    return null;
  }
  return {
    AppSlug: AppSlug.trim(),
    Version: Version.trim(),
    GitSha: GitSha.trim(),
    HasNewCommitsSincePriorEdge,
    DependsOn: DependsOn.map((d) => d.trim()),
  };
}

function parseSecurityExpectation(raw, label, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${label} must be an object.`);
    return null;
  }
  const { Identity, Entity, Field, Operation, Expect } = raw;
  if (typeof Identity !== 'string' || !Identity.trim()) {
    errors.push(`${label}.Identity must be a non-empty string.`);
    return null;
  }
  if (typeof Entity !== 'string' || !Entity.trim()) {
    errors.push(`${label}.Entity must be a non-empty string.`);
    return null;
  }
  if (Field !== undefined && typeof Field !== 'string') {
    errors.push(`${label}.Field must be a string when provided.`);
    return null;
  }
  if (!VALID_OPERATIONS.has(Operation)) {
    errors.push(`${label}.Operation must be one of read | create | update | delete | execute.`);
    return null;
  }
  if (Expect !== 'allow' && Expect !== 'deny') {
    errors.push(`${label}.Expect must be allow or deny.`);
    return null;
  }
  const entry = {
    Identity: Identity.trim(),
    Entity: Entity.trim(),
    Operation,
    Expect,
  };
  if (typeof Field === 'string' && Field.trim()) {
    entry.Field = Field.trim();
  }
  return entry;
}

function parseUiCoverageEntry(raw, label, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${label} must be an object.`);
    return null;
  }
  const { AppName, DashboardOrResource, RequiredTestIds } = raw;
  if (typeof AppName !== 'string' || !AppName.trim()) {
    errors.push(`${label}.AppName must be a non-empty string.`);
    return null;
  }
  if (DashboardOrResource !== undefined && typeof DashboardOrResource !== 'string') {
    errors.push(`${label}.DashboardOrResource must be a string when provided.`);
    return null;
  }
  if (
    !Array.isArray(RequiredTestIds) ||
    !RequiredTestIds.every((id) => typeof id === 'string' && id.trim().length > 0)
  ) {
    errors.push(`${label}.RequiredTestIds must be an array of non-empty strings.`);
    return null;
  }
  const entry = {
    AppName: AppName.trim(),
    RequiredTestIds: RequiredTestIds.map((id) => id.trim()),
  };
  if (typeof DashboardOrResource === 'string' && DashboardOrResource.trim()) {
    entry.DashboardOrResource = DashboardOrResource.trim();
  }
  return entry;
}

export function validateWorldManifest(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return { valid: false, errors: ['Manifest must be a JSON object.'] };
  }
  if (input.SchemaVersion !== 1) {
    errors.push(`SchemaVersion must be 1, received ${String(input.SchemaVersion)}.`);
  }
  if (typeof input.GeneratedAt !== 'string' || Number.isNaN(Date.parse(input.GeneratedAt))) {
    errors.push('GeneratedAt must be a valid ISO-8601 timestamp string.');
  }

  const layer = parseLayer(input.Layer, 'Layer', errors);
  const layers = [];
  if (Array.isArray(input.Layers)) {
    input.Layers.forEach((rawLayer, index) => {
      const parsed = parseLayer(rawLayer, `Layers[${index}]`, errors);
      if (parsed) layers.push(parsed);
    });
  } else if (input.Layers !== undefined) {
    errors.push('Layers must be an array when provided.');
  }

  const identities = {};
  const seenCommunityIdentityIds = new Map();
  if (!isPlainObject(input.Identities)) {
    errors.push('Identities must be an object.');
  } else {
    for (const [key, rawIdentity] of Object.entries(input.Identities)) {
      const prefix = `Identities.${key}`;
      if (!isPlainObject(rawIdentity)) {
        errors.push(`${prefix} must be an object.`);
        continue;
      }
      const { UserId, Email, AppSlug, RoleNames, TenantKey, Description } = rawIdentity;
      if (typeof AppSlug !== 'string' || !AppSlug.trim()) {
        errors.push(`${prefix}.AppSlug must be a non-empty string.`);
        continue;
      }
      const trimmedAppSlug = AppSlug.trim();
      const isCommunityOwned = trimmedAppSlug === COMMUNITY_APP_SLUG;
      if (typeof UserId !== 'string' || !UserId.trim()) {
        errors.push(`${prefix}.UserId must be a non-empty string.`);
        continue;
      }
      if (isCommunityOwned ? !isValidRfc4122Uuid(UserId) : !isValidUuid(UserId)) {
        errors.push(
          isCommunityOwned
            ? `${prefix}.UserId must be a valid non-nil RFC-4122 UUID, received "${UserId}".`
            : `${prefix}.UserId must be a valid non-nil 8-4-4-4-12 hex UUID, received "${UserId}".`,
        );
        continue;
      }
      if (typeof Email !== 'string' || !Email.trim()) {
        errors.push(`${prefix}.Email must be a non-empty string.`);
        continue;
      }
      if (
        RoleNames !== undefined &&
        (!Array.isArray(RoleNames) || !RoleNames.every((r) => typeof r === 'string' && r.trim().length > 0))
      ) {
        errors.push(`${prefix}.RoleNames must be an array of non-empty strings.`);
        continue;
      }
      if (TenantKey !== undefined && typeof TenantKey !== 'string') {
        errors.push(`${prefix}.TenantKey must be a string.`);
        continue;
      }
      if (Description !== undefined && typeof Description !== 'string') {
        errors.push(`${prefix}.Description must be a string.`);
        continue;
      }

      const normalizedUserId = normalizeUuid(UserId);
      if (isCommunityOwned) {
        const prevKey = seenCommunityIdentityIds.get(normalizedUserId);
        if (prevKey) {
          errors.push(`Duplicate identity UUID ${normalizedUserId} used by both "${prevKey}" and "${key}".`);
          continue;
        }
        seenCommunityIdentityIds.set(normalizedUserId, key);
      }

      const parsedIdentity = {
        UserId: normalizedUserId,
        Email: Email.trim(),
        AppSlug: trimmedAppSlug,
      };
      if (typeof Description === 'string' && Description.trim()) {
        parsedIdentity.Description = Description.trim();
      }
      if (Array.isArray(RoleNames)) {
        parsedIdentity.RoleNames = RoleNames.map((r) => r.trim());
      }
      if (typeof TenantKey === 'string') {
        parsedIdentity.TenantKey = TenantKey;
      }
      identities[key] = parsedIdentity;
    }
  }

  const records = {};
  const seenIdsByEntity = new Map();
  if (!isPlainObject(input.Records)) {
    errors.push('Records must be an object.');
  } else {
    for (const [key, rawRecord] of Object.entries(input.Records)) {
      if (!RECORD_KEY_RE.test(key)) {
        errors.push(`Records key "${key}" must be a non-empty dotted identifier.`);
      }
      if (!isPlainObject(rawRecord)) {
        errors.push(`Records["${key}"] must be an object.`);
        continue;
      }
      const { Entity, Id, AppSlug, KeyFields, CreatedByTestId, Scratch } = rawRecord;
      if (typeof Entity !== 'string' || !Entity.trim()) {
        errors.push(`Records["${key}"].Entity must be a non-empty string.`);
        continue;
      }
      if (typeof AppSlug !== 'string' || !AppSlug.trim()) {
        errors.push(`Records["${key}"].AppSlug must be a non-empty string.`);
        continue;
      }
      const trimmedAppSlug = AppSlug.trim();
      const isCommunityOwned = trimmedAppSlug === COMMUNITY_APP_SLUG;
      if (typeof Id !== 'string' || !Id.trim()) {
        errors.push(`Records["${key}"].Id must be a non-empty string.`);
        continue;
      }
      if (isCommunityOwned && !isValidRfc4122Uuid(Id)) {
        errors.push(`Records["${key}"].Id must be a valid non-nil RFC-4122 UUID, received "${Id}".`);
        continue;
      }

      const keyFields = {};
      if (KeyFields !== undefined) {
        if (!isPlainObject(KeyFields)) {
          errors.push(`Records["${key}"].KeyFields must be an object.`);
          continue;
        }
        for (const [kfKey, kfValue] of Object.entries(KeyFields)) {
          if (!isKeyFieldValue(kfValue)) {
            errors.push(`Records["${key}"].KeyFields.${kfKey} must be a string, number, boolean, or null.`);
            continue;
          }
          keyFields[kfKey] = kfValue;
        }
      }

      const normalizedId = normalizeRecordId(Id);
      if (isCommunityOwned) {
        const entityKey = Entity.trim().toLowerCase();
        let entityMap = seenIdsByEntity.get(entityKey);
        if (!entityMap) {
          entityMap = new Map();
          seenIdsByEntity.set(entityKey, entityMap);
        }
        const prevRecordKey = entityMap.get(normalizedId);
        if (prevRecordKey) {
          errors.push(
            `Duplicate record UUID ${normalizedId} for entity "${Entity.trim()}" on both "${prevRecordKey}" and "${key}".`,
          );
          continue;
        }
        entityMap.set(normalizedId, key);
      }

      const parsedRecord = {
        Entity: Entity.trim(),
        Id: normalizedId,
        AppSlug: trimmedAppSlug,
        KeyFields: sortObjectKeys(keyFields),
      };
      if (typeof CreatedByTestId === 'string' && CreatedByTestId.trim()) {
        parsedRecord.CreatedByTestId = CreatedByTestId.trim();
      }
      if (typeof Scratch === 'boolean') {
        parsedRecord.Scratch = Scratch;
      }
      records[key] = parsedRecord;
    }
  }

  const securityExpectations = [];
  if (!Array.isArray(input.SecurityExpectations)) {
    errors.push('SecurityExpectations must be an array.');
  } else {
    input.SecurityExpectations.forEach((rawExp, index) => {
      const parsed = parseSecurityExpectation(rawExp, `SecurityExpectations[${index}]`, errors);
      if (parsed) securityExpectations.push(parsed);
    });
  }

  const uiCoverageMap = [];
  if (!Array.isArray(input.UiCoverageMap)) {
    errors.push('UiCoverageMap must be an array.');
  } else {
    input.UiCoverageMap.forEach((rawUi, index) => {
      const parsed = parseUiCoverageEntry(rawUi, `UiCoverageMap[${index}]`, errors);
      if (parsed) uiCoverageMap.push(parsed);
    });
  }

  if (errors.length > 0 || !layer) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    manifest: {
      SchemaVersion: 1,
      GeneratedAt: input.GeneratedAt,
      Layer: layer,
      Layers: layers.length > 0 ? layers : [layer],
      Identities: sortObjectKeys(identities),
      Records: sortObjectKeys(records),
      SecurityExpectations: securityExpectations,
      UiCoverageMap: uiCoverageMap,
    },
  };
}

export function loadWorldManifestFile(filePath) {
  const resolved = resolve(filePath);
  const raw = JSON.parse(readFileSync(resolved, 'utf8'));
  const validation = validateWorldManifest(raw);
  if (!validation.valid || !validation.manifest) {
    throw new Error(`Invalid WorldManifest at ${resolved}:\n  - ${validation.errors.join('\n  - ')}`);
  }
  return validation.manifest;
}

/**
 * Resolves upstream manifest paths with explicit fail vs. warn semantics:
 *   - Explicit env var (`*_WORLD_MANIFEST_PATH`) or CLI/direct `upstreamManifestPaths` entry
 *     MUST exist (throws if missing).
 *   - Optional configured path (`config.<key>`) logs a warning and skips when missing unless
 *     `requireUpstreamManifests` is true.
 */
export function resolveUpstreamManifestPaths(options = {}) {
  const resolvedPaths = [];
  const seen = new Set();
  const requireUpstreams = options.requireUpstreamManifests === true;

  const pushPath = (rawPath, { required, label }) => {
    const trimmed = typeof rawPath === 'string' ? rawPath.trim() : '';
    if (!trimmed) return;
    const resolved = resolve(trimmed);
    if (!existsSync(resolved)) {
      if (required) {
        throw new Error(`Required upstream WorldManifest (${label}) not found at ${resolved}`);
      }
      console.warn(
        `[export-world-manifest] Configured upstream manifest (${label}) not found; skipping: ${resolved}`,
      );
      return;
    }
    if (!seen.has(resolved)) {
      seen.add(resolved);
      resolvedPaths.push(resolved);
    }
  };

  for (const path of options.upstreamManifestPaths ?? []) {
    pushPath(path, { required: true, label: 'explicit-upstream' });
  }
  for (const path of options.config?.upstreamManifestPaths ?? []) {
    pushPath(path, { required: requireUpstreams, label: 'config.upstreamManifestPaths' });
  }
  for (const spec of UPSTREAM_ENV_SPECS) {
    const envPath = process.env[spec.envVar]?.trim();
    if (envPath) {
      pushPath(envPath, { required: true, label: spec.envVar });
      continue;
    }
    const configPath = options.config?.[spec.key];
    if (configPath) {
      pushPath(configPath, { required: requireUpstreams, label: spec.label });
    }
  }

  return resolvedPaths;
}

function buildCanonicalCommunityIdentities() {
  const orgById = new Map(WORLD_ORGANIZATIONS.map((o) => [o.ID, o]));
  const identities = {};
  for (const person of WORLD_PEOPLE) {
    const slug = slugify(person.Name);
    const userId = assertValidRfc4122Uuid(person.ID, `Identities.${slug}`);
    const org = orgById.get(person.OrganizationID);
    const roleEntry = WORLD_PERMISSIONS.find((p) => p.UserID === person.ID);
    const role = roleEntry ? WORLD_ROLES.find((r) => r.ID === roleEntry.RoleID) : null;

    const identity = {
      UserId: userId,
      Email: person.Email.trim(),
      AppSlug: COMMUNITY_APP_SLUG,
      Description: `${person.Name} (${person.Title}; ${person.Status})`,
    };
    if (role) {
      identity.RoleNames = [role.Name];
    }
    if (org) {
      identity.TenantKey = org.Slug;
    }
    identities[slug] = identity;
  }
  return sortObjectKeys(identities);
}

function buildCanonicalCommunityRecords() {
  const records = {};
  const orgSlugById = new Map(WORLD_ORGANIZATIONS.map((o) => [o.ID, o.Slug]));
  const spaceSlugById = new Map(WORLD_SPACES.map((s) => [s.ID, s.Slug]));
  const forumSlugById = new Map(WORLD_FORUMS.map((f) => [f.ID, f.Slug]));
  const roleCodeById = new Map(WORLD_ROLES.map((r) => [r.ID, r.Code]));
  const personNameById = new Map(WORLD_PEOPLE.map((p) => [p.ID, p.Name]));
  const artifactById = new Map(WORLD_ARTIFACTS.map((a) => [a.ID, a]));

  const addRecord = (bucket, slug, entity, id, keyFields) => {
    const key = `${COMMUNITY_APP_SLUG}.${bucket}.${slug}`;
    const normalizedId = assertValidRfc4122Uuid(id, key);
    if (records[key]) {
      throw new Error(`Duplicate canonical record key: ${key}`);
    }
    records[key] = {
      Entity: entity,
      Id: normalizedId,
      AppSlug: COMMUNITY_APP_SLUG,
      KeyFields: sortObjectKeys(keyFields),
    };
  };

  for (const org of WORLD_ORGANIZATIONS) {
    addRecord('organizations', org.Slug, ORGANIZATIONS_ENTITY, org.ID, {
      Name: org.Name,
      Slug: org.Slug,
      Tier: org.Tier,
      IsolationMode: org.IsolationMode,
    });
  }

  for (const space of WORLD_SPACES) {
    addRecord('spaces', space.Slug, SPACES_ENTITY, space.ID, {
      Name: space.Name,
      Slug: space.Slug,
      CommunityKind: space.CommunityKind,
      AnonymousReadMode: space.AnonymousReadMode,
      Organization: orgSlugById.get(space.OrganizationID) ?? null,
    });
  }

  for (const person of WORLD_PEOPLE) {
    addRecord('people', slugify(person.Name), PEOPLE_ENTITY, person.ID, {
      Name: person.Name,
      Email: person.Email,
      Title: person.Title,
      Status: person.Status,
      Organization: orgSlugById.get(person.OrganizationID) ?? null,
    });
  }

  for (const role of WORLD_ROLES) {
    addRecord('roles', role.Code, ROLES_ENTITY, role.ID, {
      Name: role.Name,
      Code: role.Code,
      Level: role.Level,
      CanModerateQueue: role.CanModerateQueue,
      CanCreateRootPost: role.CanCreateRootPost,
    });
  }

  for (const perm of WORLD_PERMISSIONS) {
    const personSlug = slugify(personNameById.get(perm.UserID) ?? perm.UserID);
    const forumSlug = forumSlugById.get(perm.ForumID) ?? perm.ForumID;
    const roleCode = roleCodeById.get(perm.RoleID) ?? perm.RoleID;
    addRecord('permissions', `${personSlug}--${forumSlug}`, PERMISSIONS_ENTITY, perm.ID, {
      Name: `${personNameById.get(perm.UserID) ?? personSlug} @ ${forumSlug}`,
      RoleCode: roleCode,
      Band: perm.Band,
      Status: perm.Status,
      CanRead: perm.CanRead,
      CanWrite: perm.CanWrite,
    });
  }

  for (const forum of WORLD_FORUMS) {
    addRecord('forums', forum.Slug, FORUMS_ENTITY, forum.ID, {
      Name: forum.Name,
      Slug: forum.Slug,
      Space: spaceSlugById.get(forum.SpaceID) ?? null,
      VisibilityBand: forum.VisibilityBand,
      PostingPolicy: forum.PostingPolicy,
      Status: forum.Status,
    });
  }

  for (const artifact of WORLD_ARTIFACTS) {
    addRecord('artifacts', slugify(artifact.Name), ARTIFACTS_ENTITY, artifact.ID, {
      Name: artifact.Name,
      Type: artifact.Type,
      Visibility: artifact.Visibility,
      Space: spaceSlugById.get(artifact.SpaceID) ?? null,
    });
  }

  for (const version of WORLD_ARTIFACT_VERSIONS) {
    const artifact = artifactById.get(version.ArtifactID);
    const artifactSlug = slugify(artifact?.Name ?? version.ArtifactID);
    addRecord(
      'artifact-versions',
      `${artifactSlug}-v${version.VersionNumber}`,
      ARTIFACT_VERSIONS_ENTITY,
      version.ID,
      {
        Name: version.Name,
        Artifact: artifact?.Name ?? null,
        VersionNumber: version.VersionNumber,
        MimeType: version.MimeType,
      },
    );
  }

  for (const post of WORLD_FORUM_ARTIFACT_POSTS) {
    addRecord('artifact-posts', post.ScenarioTag, FORUM_ARTIFACT_POSTS_ENTITY, post.ID, {
      Name: post.Title,
      ScenarioTag: post.ScenarioTag,
      ArtifactModality: post.ArtifactModality,
      CollaborationMode: post.CollaborationMode,
      Status: post.Status,
      Period: post.Period,
    });
  }

  for (const post of WORLD_FORUM_INTERACTIVE_POSTS) {
    addRecord('interactive-posts', post.ScenarioTag, FORUM_INTERACTIVE_POSTS_ENTITY, post.ID, {
      Name: post.Title,
      ScenarioTag: post.ScenarioTag,
      ExperienceKind: post.ExperienceKind,
      Status: post.Status,
      Period: post.Period,
    });
  }

  for (let i = 0; i < WORLD_FORUM_POST_REPLIES.length; i += 1) {
    const reply = WORLD_FORUM_POST_REPLIES[i];
    const seq = String(i + 1).padStart(2, '0');
    addRecord('replies', `reply-${seq}`, FORUM_POSTS_ENTITY, reply.ID, {
      Name: `Reply ${seq} (${reply.Period})`,
      ReplyDepth: reply.ReplyDepth,
      Status: reply.Status,
      Period: reply.Period,
    });
  }

  return sortObjectKeys(records);
}

const COMMUNITY_SECURITY_EXPECTATIONS = Object.freeze([
  { Identity: 'elena-rostova', Entity: FORUMS_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'elena-rostova', Entity: FORUM_ARTIFACT_POSTS_ENTITY, Operation: 'create', Expect: 'allow' },
  { Identity: 'elena-rostova', Entity: ARTIFACTS_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'marcus-chen', Entity: FORUM_POSTS_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'marcus-chen', Entity: FORUM_POSTS_ENTITY, Operation: 'create', Expect: 'allow' },
  { Identity: 'marcus-chen', Entity: FORUMS_ENTITY, Operation: 'update', Expect: 'deny' },
  { Identity: 'priya-nair', Entity: SPACES_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'priya-nair', Entity: FORUM_ARTIFACT_POSTS_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'david-okafor', Entity: FORUMS_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'david-okafor', Entity: ARTIFACTS_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'sofia-lindholm', Entity: FORUM_POSTS_ENTITY, Operation: 'read', Expect: 'allow' },
  { Identity: 'sofia-lindholm', Entity: FORUM_POSTS_ENTITY, Operation: 'create', Expect: 'deny' },
  { Identity: 'sofia-lindholm', Entity: FORUM_ARTIFACT_POSTS_ENTITY, Operation: 'update', Expect: 'deny' },
  { Identity: 'tomasz-kowalski', Entity: FORUMS_ENTITY, Operation: 'read', Expect: 'deny' },
  { Identity: 'tomasz-kowalski', Entity: FORUM_POSTS_ENTITY, Operation: 'read', Expect: 'deny' },
  { Identity: 'tomasz-kowalski', Entity: ARTIFACTS_ENTITY, Operation: 'read', Expect: 'deny' },
]);

const COMMUNITY_UI_COVERAGE_MAP = Object.freeze([
  {
    AppName: 'Community',
    DashboardOrResource: 'Community Hub',
    RequiredTestIds: ['REG-COMMUNITY-0001', 'REG-COMMUNITY-0002'],
  },
]);

export function mergeManifests(upstreams, self) {
  const mergedLayers = [];
  const seenLayers = new Map();
  const mergedIdentities = {};
  const mergedRecords = {};
  const mergedSecurity = [];
  const seenSecurityKeys = new Set();
  const mergedUi = [];
  const seenUiKeys = new Set();

  const pushLayer = (layer) => {
    const existing = seenLayers.get(layer.AppSlug);
    if (existing) {
      if (existing.Version !== layer.Version || existing.GitSha !== layer.GitSha) {
        throw new Error(
          `Conflicting layer metadata for "${layer.AppSlug}": ` +
          `${existing.Version}@${existing.GitSha} vs ${layer.Version}@${layer.GitSha}`,
        );
      }
      return;
    }
    seenLayers.set(layer.AppSlug, layer);
    mergedLayers.push(layer);
  };

  for (const source of [...upstreams, self]) {
    const validated = validateWorldManifest(source);
    if (!validated.valid || !validated.manifest) {
      throw new Error(`Cannot merge invalid WorldManifest: ${validated.errors.join('; ')}`);
    }
    const manifest = validated.manifest;
    for (const layer of manifest.Layers) {
      pushLayer(layer);
    }
    pushLayer(manifest.Layer);

    for (const [identityKey, identity] of Object.entries(manifest.Identities)) {
      const existing = mergedIdentities[identityKey];
      if (existing && normalizeUuid(existing.UserId) !== normalizeUuid(identity.UserId)) {
        throw new Error(
          `Conflicting identity UUID for "${identityKey}": upstream ${existing.UserId} vs ${manifest.Layer.AppSlug} ${identity.UserId}`,
        );
      }
      if (!existing) {
        mergedIdentities[identityKey] = {
          ...identity,
          ...(identity.RoleNames ? { RoleNames: [...identity.RoleNames] } : {}),
        };
      }
    }

    for (const [recordKey, record] of Object.entries(manifest.Records)) {
      const existing = mergedRecords[recordKey];
      if (existing && (existing.Entity !== record.Entity || !recordIdsEqual(existing.Id, record.Id))) {
        throw new Error(
          `Conflicting record "${recordKey}": (${existing.Entity}, ${existing.Id}) vs (${record.Entity}, ${record.Id})`,
        );
      }
      if (!existing) {
        mergedRecords[recordKey] = {
          ...record,
          KeyFields: { ...record.KeyFields },
        };
      }
    }

    for (const expectation of manifest.SecurityExpectations) {
      const key = `${expectation.Identity}|${expectation.Entity}|${expectation.Field ?? ''}|${expectation.Operation}|${expectation.Expect}`;
      if (!seenSecurityKeys.has(key)) {
        seenSecurityKeys.add(key);
        mergedSecurity.push({ ...expectation });
      }
    }

    for (const uiEntry of manifest.UiCoverageMap) {
      const key = `${uiEntry.AppName}|${uiEntry.DashboardOrResource ?? ''}|${uiEntry.RequiredTestIds.join(',')}`;
      if (!seenUiKeys.has(key)) {
        seenUiKeys.add(key);
        mergedUi.push({
          ...uiEntry,
          RequiredTestIds: [...uiEntry.RequiredTestIds],
        });
      }
    }
  }

  const composed = {
    SchemaVersion: 1,
    GeneratedAt: self.GeneratedAt,
    Layer: self.Layer,
    Layers: mergedLayers,
    Identities: sortObjectKeys(mergedIdentities),
    Records: sortObjectKeys(mergedRecords),
    SecurityExpectations: mergedSecurity,
    UiCoverageMap: mergedUi,
  };

  const finalCheck = validateWorldManifest(composed);
  if (!finalCheck.valid || !finalCheck.manifest) {
    throw new Error(`Composed WorldManifest failed validation:\n  - ${finalCheck.errors.join('\n  - ')}`);
  }
  return finalCheck.manifest;
}

export function buildCommunityWorldManifest(options = {}) {
  const version = options.version ?? readAppVersion();
  const gitSha = resolveGitSha(options.gitSha);
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const hasNewCommitsSincePriorEdge = options.hasNewCommitsSincePriorEdge ?? true;

  const upstreams = [...(options.upstreamManifests ?? [])];
  for (const path of resolveUpstreamManifestPaths(options)) {
    upstreams.push(loadWorldManifestFile(path));
  }

  const layer = {
    AppSlug: COMMUNITY_APP_SLUG,
    Version: version,
    GitSha: gitSha,
    HasNewCommitsSincePriorEdge: hasNewCommitsSincePriorEdge,
    DependsOn: [...COMMUNITY_DEPENDS_ON],
  };

  const selfManifest = {
    SchemaVersion: 1,
    GeneratedAt: generatedAt,
    Layer: layer,
    Layers: [layer],
    Identities: buildCanonicalCommunityIdentities(),
    Records: buildCanonicalCommunityRecords(),
    SecurityExpectations: COMMUNITY_SECURITY_EXPECTATIONS.map((e) => ({ ...e })),
    UiCoverageMap: COMMUNITY_UI_COVERAGE_MAP.map((u) => ({
      ...u,
      RequiredTestIds: [...u.RequiredTestIds],
    })),
  };

  return mergeManifests(upstreams, selfManifest);
}

export function resolveWorldVariables(template, manifest) {
  return template.replace(/\{\{(world\.[A-Za-z0-9_.-]+)\}\}/g, (_match, rawPath) => {
    if (rawPath === 'world.schemaVersion') return String(manifest.SchemaVersion);
    if (rawPath === 'world.generatedAt') return manifest.GeneratedAt;
    if (rawPath.startsWith('world.layer.')) {
      const prop = rawPath.slice('world.layer.'.length);
      if (prop === 'AppSlug') return manifest.Layer.AppSlug;
      if (prop === 'Version') return manifest.Layer.Version;
      if (prop === 'GitSha') return manifest.Layer.GitSha;
      if (prop === 'HasNewCommitsSincePriorEdge') return String(manifest.Layer.HasNewCommitsSincePriorEdge);
      throw new Error(`Unknown WorldManifest placeholder: {{${rawPath}}}`);
    }
    if (rawPath.startsWith('world.identities.')) {
      const remainder = rawPath.slice('world.identities.'.length);
      const exact = manifest.Identities[remainder];
      if (exact) return exact.UserId;
      const lastDot = remainder.lastIndexOf('.');
      if (lastDot !== -1) {
        const identityKey = remainder.slice(0, lastDot);
        const fieldName = remainder.slice(lastDot + 1);
        const identity = manifest.Identities[identityKey];
        if (identity) {
          const value = getCaseInsensitiveProp(identity, fieldName);
          if (value !== undefined && value !== null) {
            return Array.isArray(value) ? JSON.stringify(value) : String(value);
          }
        }
      }
      throw new Error(`Unknown WorldManifest identity placeholder: {{${rawPath}}}`);
    }
    if (rawPath.startsWith('world.records.')) {
      const remainder = rawPath.slice('world.records.'.length);
      const exact = manifest.Records[remainder];
      if (exact) return exact.Id;
      const keyFieldsMarker = '.KeyFields.';
      const markerIndex = remainder.indexOf(keyFieldsMarker);
      if (markerIndex !== -1) {
        const recordKey = remainder.slice(0, markerIndex);
        const fieldName = remainder.slice(markerIndex + keyFieldsMarker.length);
        const record = manifest.Records[recordKey];
        if (!record || !(fieldName in record.KeyFields)) {
          throw new Error(`Unknown WorldManifest record KeyField placeholder: {{${rawPath}}}`);
        }
        const fieldValue = record.KeyFields[fieldName];
        if (fieldValue === null) {
          throw new Error(`WorldManifest record KeyField is null for placeholder: {{${rawPath}}}`);
        }
        return String(fieldValue);
      }
      const lastDot = remainder.lastIndexOf('.');
      if (lastDot !== -1) {
        const recordKey = remainder.slice(0, lastDot);
        const prop = remainder.slice(lastDot + 1);
        const record = manifest.Records[recordKey];
        if (record) {
          if (prop === 'Id') return record.Id;
          if (prop === 'Entity') return record.Entity;
          if (prop === 'AppSlug') return record.AppSlug;
        }
      }
      throw new Error(`Unknown WorldManifest record placeholder: {{${rawPath}}}`);
    }
    throw new Error(`Unknown WorldManifest placeholder: {{${rawPath}}}`);
  });
}

export function serializeWorldManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function writeWorldManifestFile(outputPath, manifest) {
  const resolved = resolve(outputPath);
  mkdirSync(dirname(resolved), { recursive: true });
  writeFileSync(resolved, serializeWorldManifest(manifest), 'utf8');
  return resolved;
}

export function exportWorldManifest(options = {}) {
  const manifest = buildCommunityWorldManifest(options);
  const outputPath =
    options.outputPath ??
    options.config?.worldManifestPath ??
    process.env.WORLD_MANIFEST_OUTPUT?.trim() ??
    join(resolveRepoRoot(), DEFAULT_WORLD_MANIFEST_FILENAME);
  const writtenPath = writeWorldManifestFile(outputPath, manifest);
  return { manifest, outputPath: writtenPath };
}

function parseCliArgs(argv) {
  const opts = {};
  const upstreamPaths = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--out' && next) {
      opts.outputPath = next;
      i += 1;
    } else if (arg === '--git-sha' && next) {
      opts.gitSha = next;
      i += 1;
    } else if (arg === '--generated-at' && next) {
      opts.generatedAt = next;
      i += 1;
    } else if (arg === '--core-manifest' && next) {
      upstreamPaths.push(next);
      i += 1;
    } else if (arg === '--common-manifest' && next) {
      upstreamPaths.push(next);
      i += 1;
    } else if (arg === '--tasks-manifest' && next) {
      upstreamPaths.push(next);
      i += 1;
    } else if (arg === '--collaboration-manifest' && next) {
      upstreamPaths.push(next);
      i += 1;
    } else if (arg === '--forms-manifest' && next) {
      upstreamPaths.push(next);
      i += 1;
    } else if (arg === '--upstream' && next) {
      upstreamPaths.push(next);
      i += 1;
    } else if (arg === '--require-upstreams') {
      opts.requireUpstreamManifests = true;
    }
  }
  if (upstreamPaths.length > 0) {
    opts.upstreamManifestPaths = upstreamPaths;
  }
  return opts;
}

const isMain = process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  const { manifest, outputPath } = exportWorldManifest(opts);
  console.log(
    `Exported ${COMMUNITY_APP_SLUG} WorldManifest (${Object.keys(manifest.Identities).length} identities, ` +
    `${Object.keys(manifest.Records).length} records, ${manifest.Layers.length} layer(s)) -> ${outputPath}`,
  );
}
