#!/usr/bin/env node
/**
 * Release Fortress Certification Seed & WorldManifest Wrapper for `mj-bizapps-community`.
 *
 * Contract invoked by `mj test estate-certify` via `mj-app.json` (`certification.worldSeedScript`):
 *   1. Selects the database dialect strictly from `DB_PLATFORM` (`sqlserver` or `postgres`).
 *      Never falls back to SQLite or in-memory providers.
 *   2. Builds the connection config from `ARCH_WORLD_MSSQL_URL` / `ARCH_WORLD_PG_URL` /
 *      `DATABASE_URL` or `DB_*` / `PG_*` environment variables and exits non-zero if missing.
 *   3. Executes the 27-table FK-safe `ARCH-WORLD` SQL seed against that database.
 *   4. Grants the real MJ `'Space Participant'` role in `__mj.UserRole` to all canonical
 *      ARCH-WORLD identities, and grants `'UI'` to the two REG Hub-load identities
 *      (`samuel-okafor` and `rachel-goldstein`) required for read access to
 *      `MJ_BizApps_Community: Forum Topic Tags` (keeping the remaining 5 personas strictly
 *      scoped to `'Space Participant'` for RLS verification).
 *   5. Emits and validates `world-manifest.community.json` at `<repoRoot>/world-manifest.community.json`
 *      (or `MJ_WORLD_MANIFEST_PATH` / `WORLD_MANIFEST_OUTPUT` when set).
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CANONICAL_IDENTITY_EMAIL_SLUGS,
  DEFAULT_WORLD_MANIFEST_FILENAME,
  buildCommunityWorldManifest,
  exportWorldManifest,
  validateWorldManifest,
} from '../../packages/IntegrationTests/world/export-world-manifest.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const req = createRequire(import.meta.url);

const SQL_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RFC4122_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * REG-COMMUNITY-0001 (`samuel-okafor`) and REG-COMMUNITY-0002 (`rachel-goldstein`)
 * load the Community Hub, which queries `MJ_BizApps_Community: Forum Topic Tags`.
 * Only these two personas receive `'UI'` alongside `'Space Participant'`; the other
 * canonical identities stay strictly on `'Space Participant'` so RLS denials remain intact.
 */
export const CERTIFY_REG_UI_IDENTITY_SLUGS = Object.freeze([
  'samuel-okafor',
  'rachel-goldstein',
]);

function readEnvTrimmed(env, ...names) {
  for (const name of names) {
    const raw = env[name];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return undefined;
}

function parsePort(raw, defaultPort, label) {
  const value = raw === undefined ? defaultPort : Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`Invalid ${label} port "${String(raw)}": expected an integer in 1..65535.`);
  }
  return value;
}

function assertSqlIdentifier(name, label) {
  if (typeof name !== 'string' || !SQL_IDENTIFIER_RE.test(name)) {
    throw new Error(`Invalid ${label} "${String(name)}": expected a plain SQL identifier.`);
  }
  return name;
}

function assertUuid(id, label) {
  if (typeof id !== 'string' || !RFC4122_UUID_RE.test(id)) {
    throw new Error(`Invalid UUID for ${label}: "${String(id)}".`);
  }
  return id.toUpperCase();
}

function escapeSqlLiteral(value) {
  return String(value).replace(/'/g, "''");
}

/**
 * Returns a deterministic RFC-4122 v5-shaped UUID for idempotent `__mj.UserRole` inserts.
 */
export function deterministicRoleGrantId(userId, roleName) {
  const hex = createHash('sha256')
    .update(`mj-bizapps-community:user-role:${userId.toUpperCase()}:${roleName}`)
    .digest('hex');
  const timeHi = `5${hex.slice(13, 16)}`;
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const clockSeq = `${variantNibble}${hex.slice(17, 20)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${timeHi}-${clockSeq}-${hex.slice(20, 32)}`.toUpperCase();
}

/**
 * Selects the target database dialect strictly from `DB_PLATFORM`.
 * Explicitly rejects SQLite, in-memory, missing, or unknown values.
 */
export function resolveCertifyDialect(env = process.env) {
  const raw = readEnvTrimmed(env, 'DB_PLATFORM');
  if (!raw) {
    throw new Error(
      'DB_PLATFORM must be set to "sqlserver" or "postgres" for certification seeding. ' +
      'SQLite and in-memory fallbacks are disabled.',
    );
  }
  const normalized = raw.toLowerCase();
  if (normalized === 'sqlserver' || normalized === 'mssql' || normalized === 'tsql') {
    return 'sqlserver';
  }
  if (normalized === 'postgres' || normalized === 'postgresql' || normalized === 'pg') {
    return 'postgres';
  }
  throw new Error(
    `Unsupported DB_PLATFORM "${raw}" for certification seeding. ` +
    'Expected "sqlserver" or "postgres" (SQLite and in-memory fallbacks are disabled).',
  );
}

/**
 * Builds the database connection configuration from `DB_*` / `PG_*` / URL environment variables.
 * Throws explicitly when required connection details are absent.
 */
export function buildDbConnectionConfig(dialect, env = process.env) {
  if (dialect === 'postgres') {
    const url = readEnvTrimmed(env, 'ARCH_WORLD_PG_URL', 'DATABASE_URL');
    if (url) {
      return { dialect: 'postgres', kind: 'url', connectionString: url };
    }
    const host = readEnvTrimmed(env, 'PG_HOST', 'PGHOST', 'DB_HOST') ?? 'localhost';
    const port = parsePort(readEnvTrimmed(env, 'PG_PORT', 'PGPORT', 'DB_PORT'), 5432, 'PostgreSQL');
    const database = readEnvTrimmed(env, 'PG_DATABASE', 'PGDATABASE', 'DB_DATABASE');
    const user = readEnvTrimmed(env, 'PG_USER', 'PGUSER', 'DB_USERNAME', 'DB_USER');
    const password = readEnvTrimmed(env, 'PG_PASSWORD', 'PGPASSWORD', 'DB_PASSWORD');
    const missing = [];
    if (!database) missing.push('PG_DATABASE / DB_DATABASE');
    if (!user) missing.push('PG_USER / DB_USERNAME');
    if (!password) missing.push('PG_PASSWORD / DB_PASSWORD');
    if (missing.length > 0) {
      throw new Error(
        `Missing PostgreSQL connection setting(s) for certification seeding: ${missing.join(', ')}. ` +
        'Set ARCH_WORLD_PG_URL / DATABASE_URL or the PG_* / DB_* environment variables.',
      );
    }
    const useSsl =
      readEnvTrimmed(env, 'DB_SSL')?.toLowerCase() === 'true' ||
      readEnvTrimmed(env, 'PGSSLMODE')?.toLowerCase() === 'require';
    return {
      dialect: 'postgres',
      kind: 'params',
      config: {
        host,
        port,
        database,
        user,
        password,
        ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      },
    };
  }

  if (dialect === 'sqlserver') {
    const url = readEnvTrimmed(env, 'ARCH_WORLD_MSSQL_URL');
    if (url) {
      return { dialect: 'sqlserver', kind: 'url', connectionString: url };
    }
    const server = readEnvTrimmed(env, 'DB_HOST') ?? 'localhost';
    const port = parsePort(readEnvTrimmed(env, 'DB_PORT'), 1433, 'SQL Server');
    const database = readEnvTrimmed(env, 'DB_DATABASE');
    const user = readEnvTrimmed(env, 'DB_USERNAME', 'DB_USER');
    const password = readEnvTrimmed(env, 'DB_PASSWORD');
    const missing = [];
    if (!database) missing.push('DB_DATABASE');
    if (!user) missing.push('DB_USERNAME');
    if (!password) missing.push('DB_PASSWORD');
    if (missing.length > 0) {
      throw new Error(
        `Missing SQL Server connection setting(s) for certification seeding: ${missing.join(', ')}. ` +
        'Set ARCH_WORLD_MSSQL_URL or the DB_* environment variables.',
      );
    }
    return {
      dialect: 'sqlserver',
      kind: 'params',
      config: {
        server,
        port,
        database,
        user,
        password,
        options: {
          encrypt: readEnvTrimmed(env, 'DB_ENCRYPT')?.toLowerCase() === 'true',
          trustServerCertificate: readEnvTrimmed(env, 'DB_TRUST_SERVER_CERTIFICATE')?.toLowerCase() !== 'false',
        },
      },
    };
  }

  throw new Error(`Unsupported dialect "${String(dialect)}" for buildDbConnectionConfig.`);
}

/**
 * Resolves the target WorldManifest output path for certification runs.
 * Precedence: explicit option > `MJ_WORLD_MANIFEST_PATH` > `WORLD_MANIFEST_OUTPUT` > `<repoRoot>/world-manifest.community.json`.
 */
export function resolveCertifyManifestOutputPath(options = {}, env = process.env) {
  return (
    options.outputPath ??
    readEnvTrimmed(env, 'MJ_WORLD_MANIFEST_PATH', 'WORLD_MANIFEST_OUTPUT') ??
    join(REPO_ROOT, DEFAULT_WORLD_MANIFEST_FILENAME)
  );
}

/**
 * Selects strictly the 7 canonical community identities (`CANONICAL_IDENTITY_EMAIL_SLUGS`)
 * from a possibly-merged `manifest.Identities` map so upstream app users are never granted
 * `'Space Participant'` or `'UI'` in a shared `noTeardown` database.
 *
 * Intentionally does NOT filter by `AppSlug`: manifest merges may retain a shared canonical
 * identity under an upstream `AppSlug`. Throws if any canonical slug is missing.
 */
export function selectCanonicalCommunityIdentities(identities) {
  if (typeof identities !== 'object' || identities === null || Array.isArray(identities)) {
    throw new Error('Cannot select canonical community identities: identities map must be an object.');
  }
  const selected = {};
  for (const slug of CANONICAL_IDENTITY_EMAIL_SLUGS) {
    const entry = Object.hasOwn(identities, slug) ? identities[slug] : undefined;
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Missing canonical community identity "${slug}" in manifest.Identities.`);
    }
    selected[slug] = entry;
  }
  return selected;
}

/**
 * Generates idempotent SQL granting:
 *  - `'Space Participant'` to every canonical identity in `identities`
 *  - `'UI'` to the REG Hub-load identities (`CERTIFY_REG_UI_IDENTITY_SLUGS`) for
 *    `MJ_BizApps_Community: Forum Topic Tags` read access
 * Fails loudly in SQL if either role row is absent from `<mjSchema>.Role`.
 */
export function buildCanonicalUserRoleGrantSql(dialect, identities, options = {}) {
  const mjSchema = assertSqlIdentifier(options.mjSchema ?? '__mj', 'mjSchema');
  const regUiSlugs = new Set(options.regUiIdentitySlugs ?? CERTIFY_REG_UI_IDENTITY_SLUGS);

  const entries = Object.entries(identities).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    throw new Error('Cannot build UserRole grant SQL: identities map is empty.');
  }

  const normalized = entries.map(([slug, identity]) => ({
    slug,
    userId: assertUuid(identity?.UserId, `Identities.${slug}.UserId`),
    grantUi: regUiSlugs.has(slug),
  }));

  if (dialect === 'sqlserver') {
    const spLiteral = escapeSqlLiteral('Space Participant');
    const uiLiteral = escapeSqlLiteral('UI');
    const lines = [
      `DECLARE @spRoleId UNIQUEIDENTIFIER = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Role] WHERE [Name] = N'${spLiteral}');`,
      `IF @spRoleId IS NULL`,
      `    THROW 50001, N'Required MJ role "Space Participant" was not found in [${mjSchema}].[Role].', 1;`,
    ];
    if (normalized.some((e) => e.grantUi)) {
      lines.push(
        `DECLARE @uiRoleId UNIQUEIDENTIFIER = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Role] WHERE [Name] = N'${uiLiteral}');`,
        `IF @uiRoleId IS NULL`,
        `    THROW 50002, N'Required MJ role "UI" was not found in [${mjSchema}].[Role].', 1;`,
      );
    }
    for (const entry of normalized) {
      const spGrantId = deterministicRoleGrantId(entry.userId, 'Space Participant');
      lines.push(
        `IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[UserRole] WHERE [UserID] = '${entry.userId}' AND [RoleID] = @spRoleId)`,
        `    INSERT INTO [${mjSchema}].[UserRole] ([ID], [UserID], [RoleID]) VALUES ('${spGrantId}', '${entry.userId}', @spRoleId);`,
      );
      if (entry.grantUi) {
        const uiGrantId = deterministicRoleGrantId(entry.userId, 'UI');
        lines.push(
          `IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[UserRole] WHERE [UserID] = '${entry.userId}' AND [RoleID] = @uiRoleId)`,
          `    INSERT INTO [${mjSchema}].[UserRole] ([ID], [UserID], [RoleID]) VALUES ('${uiGrantId}', '${entry.userId}', @uiRoleId);`,
        );
      }
    }
    return `${lines.join('\n')}\n`;
  }

  if (dialect === 'postgres') {
    const needsUi = normalized.some((e) => e.grantUi);
    const lines = [
      'DO $$',
      'DECLARE',
      '    v_sp_role_id UUID;',
      ...(needsUi ? ['    v_ui_role_id UUID;'] : []),
      'BEGIN',
      `    SELECT "ID" INTO v_sp_role_id FROM ${mjSchema}."Role" WHERE "Name" = 'Space Participant' LIMIT 1;`,
      '    IF v_sp_role_id IS NULL THEN',
      `        RAISE EXCEPTION 'Required MJ role "Space Participant" was not found in ${mjSchema}."Role".';`,
      '    END IF;',
    ];
    if (needsUi) {
      lines.push(
        `    SELECT "ID" INTO v_ui_role_id FROM ${mjSchema}."Role" WHERE "Name" = 'UI' LIMIT 1;`,
        '    IF v_ui_role_id IS NULL THEN',
        `        RAISE EXCEPTION 'Required MJ role "UI" was not found in ${mjSchema}."Role".';`,
        '    END IF;',
      );
    }
    for (const entry of normalized) {
      const spGrantId = deterministicRoleGrantId(entry.userId, 'Space Participant');
      lines.push(
        `    INSERT INTO ${mjSchema}."UserRole" ("ID", "UserID", "RoleID")`,
        `    SELECT '${spGrantId}'::UUID, '${entry.userId}'::UUID, v_sp_role_id`,
        `    WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."UserRole" WHERE "UserID" = '${entry.userId}'::UUID AND "RoleID" = v_sp_role_id);`,
      );
      if (entry.grantUi) {
        const uiGrantId = deterministicRoleGrantId(entry.userId, 'UI');
        lines.push(
          `    INSERT INTO ${mjSchema}."UserRole" ("ID", "UserID", "RoleID")`,
          `    SELECT '${uiGrantId}'::UUID, '${entry.userId}'::UUID, v_ui_role_id`,
          `    WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."UserRole" WHERE "UserID" = '${entry.userId}'::UUID AND "RoleID" = v_ui_role_id);`,
        );
      }
    }
    lines.push('END $$;');
    return `${lines.join('\n')}\n`;
  }

  throw new Error(`Unsupported dialect "${String(dialect)}" for buildCanonicalUserRoleGrantSql.`);
}

const DRIVER_DATA_PROVIDERS = Object.freeze({
  pg: '@memberjunction/postgresql-dataprovider',
  mssql: '@memberjunction/sqlserver-dataprovider',
});

function buildWorkspaceSearchPaths(env = process.env) {
  const candidates = [
    REPO_ROOT,
    resolve(REPO_ROOT, '..'),
    resolve(REPO_ROOT, '..', '..'),
    resolve(REPO_ROOT, '..', '..', '..'),
  ];
  const mjRoot = readEnvTrimmed(env, 'MJ_ROOT');
  if (mjRoot) {
    candidates.unshift(mjRoot, join(mjRoot, 'packages', 'MJAPI'));
  }
  const searchPaths = [];
  for (const base of candidates) {
    searchPaths.push(base, join(base, 'MJ'), join(base, 'MJ', 'packages', 'MJAPI'));
  }
  return searchPaths;
}

function tryResolvePackageFrom(resolver, id, options) {
  try {
    return options ? resolver.resolve(id, options) : resolver.resolve(id);
  } catch {
    return null;
  }
}

function resolveWorkspacePackagePath(name, env = process.env) {
  const searchPaths = buildWorkspaceSearchPaths(env);

  const direct = tryResolvePackageFrom(req, name, { paths: searchPaths });
  if (direct) {
    return direct;
  }

  const providerPkg = DRIVER_DATA_PROVIDERS[name];
  if (providerPkg) {
    let providerPkgJson = tryResolvePackageFrom(req, `${providerPkg}/package.json`, {
      paths: searchPaths,
    });
    if (!providerPkgJson) {
      const cliPkgJson = tryResolvePackageFrom(req, '@memberjunction/cli/package.json', {
        paths: searchPaths,
      });
      if (cliPkgJson) {
        const cliReq = createRequire(cliPkgJson);
        providerPkgJson = tryResolvePackageFrom(cliReq, `${providerPkg}/package.json`);
        if (!providerPkgJson) {
          const fromCli = tryResolvePackageFrom(cliReq, name);
          if (fromCli) {
            return fromCli;
          }
        }
      }
    }
    if (providerPkgJson) {
      const fromProvider = tryResolvePackageFrom(createRequire(providerPkgJson), name);
      if (fromProvider) {
        return fromProvider;
      }
    }
  }

  return null;
}

/**
 * Imports a database driver or workspace package, honoring `MJ_ROOT` first and
 * falling back to MJ's corresponding `*-dataprovider` package when drivers are
 * not hoisted (for example under strict pnpm isolation).
 */
export async function importWorkspacePackage(name, env = process.env) {
  const resolved = resolveWorkspacePackagePath(name, env);
  if (resolved) {
    return import(pathToFileURL(resolved).href);
  }
  try {
    return await import(name);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const mjRoot = readEnvTrimmed(env, 'MJ_ROOT');
    const providerHint = DRIVER_DATA_PROVIDERS[name]
      ? ` or ${DRIVER_DATA_PROVIDERS[name]}`
      : '';
    const rootHint = mjRoot
      ? `MJ_ROOT="${mjRoot}" did not resolve "${name}"${providerHint}.`
      : `When "${name}" is not hoisted, set MJ_ROOT to the MemberJunction workspace root containing "${name}"${providerHint}.`;
    throw new Error(`Failed to resolve database driver "${name}" (${detail}). ${rootHint}`);
  }
}

/**
 * Loads and unwraps the CommonJS/ESM database driver for `dialect`.
 */
export async function loadDbDriver(dialect, env = process.env) {
  if (dialect === 'postgres') {
    const pgModule = await importWorkspacePackage('pg', env);
    const { Client } = pgModule.default ?? pgModule;
    if (typeof Client !== 'function') {
      throw new Error('Resolved "pg" module does not export a Client constructor.');
    }
    return { Client };
  }
  if (dialect === 'sqlserver') {
    const mssqlModule = await importWorkspacePackage('mssql', env);
    const sqlClient = mssqlModule.default ?? mssqlModule;
    if (typeof sqlClient?.connect !== 'function') {
      throw new Error('Resolved "mssql" module does not export a connect() function.');
    }
    return { sqlClient };
  }
  throw new Error(`Unsupported dialect "${String(dialect)}" for loadDbDriver.`);
}

async function loadExecuteArchWorldSql() {
  try {
    const loader = await import('./arch-world-loader.mjs');
    return loader.ExecuteArchitectAssociationWorldSql;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to load scripts/world/arch-world-loader.mjs (${detail}). ` +
      'Build @mj-biz-apps/community-entities and @mj-biz-apps/community-core-entities-server first.',
    );
  }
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
    } else if (
      (arg === '--core-manifest' ||
        arg === '--common-manifest' ||
        arg === '--tasks-manifest' ||
        arg === '--collaboration-manifest' ||
        arg === '--forms-manifest' ||
        arg === '--upstream') &&
      next
    ) {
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

/**
 * Executes the full certification seed contract:
 *  1. Resolve dialect from `DB_PLATFORM` (reject sqlite/memory/missing).
 *  2. Build DB connection config from `DB_*` / `PG_*` / URL env vars.
 *  3. Build & validate canonical WorldManifest (fail fast before DB writes).
 *  4. Execute ARCH-WORLD SQL seed against SQL Server or PostgreSQL.
 *  5. Grant `'Space Participant'` to all canonical identities and `'UI'` to REG Hub identities.
 *  6. Write and validate `world-manifest.community.json` (or `MJ_WORLD_MANIFEST_PATH`).
 */
export async function runCertifySeed(options = {}) {
  const env = options.env ?? process.env;
  const dialect = resolveCertifyDialect(env);
  const connection = buildDbConnectionConfig(dialect, env);
  const outputPath = resolveCertifyManifestOutputPath(options, env);
  const mjSchema = readEnvTrimmed(env, 'MJ_CORE_SCHEMA') ?? '__mj';

  const manifest = buildCommunityWorldManifest({
    gitSha: options.gitSha,
    generatedAt: options.generatedAt,
    upstreamManifestPaths: options.upstreamManifestPaths,
    requireUpstreamManifests: options.requireUpstreamManifests,
  });
  const preCheck = validateWorldManifest(manifest);
  if (!preCheck.valid) {
    throw new Error(`Invalid WorldManifest before seeding:\n${preCheck.errors.map((e) => `  - ${e}`).join('\n')}`);
  }

  const canonicalIdentities = selectCanonicalCommunityIdentities(manifest.Identities);
  const roleGrantSql = buildCanonicalUserRoleGrantSql(dialect, canonicalIdentities, { mjSchema });

  const hasSeedStub = typeof options.executeSeed === 'function';
  const hasGrantStub = typeof options.executeRoleGrants === 'function';
  if (hasSeedStub || hasGrantStub) {
    if (!hasSeedStub || !hasGrantStub) {
      throw new Error('runCertifySeed requires both executeSeed and executeRoleGrants when stubbing DB execution.');
    }
    await options.executeSeed({ dialect, connection });
    await options.executeRoleGrants({ dialect, connection, sql: roleGrantSql });
  } else if (dialect === 'postgres') {
    const executeArchWorldSql = await loadExecuteArchWorldSql();
    const { Client } = await loadDbDriver('postgres', env);
    const client = new Client(
      connection.kind === 'url' ? { connectionString: connection.connectionString } : connection.config,
    );
    await client.connect();
    try {
      await executeArchWorldSql({ dialect: 'postgres', pgPool: client });
      await client.query(roleGrantSql);
    } finally {
      await client.end();
    }
  } else {
    const executeArchWorldSql = await loadExecuteArchWorldSql();
    const { sqlClient } = await loadDbDriver('sqlserver', env);
    const pool = await sqlClient.connect(
      connection.kind === 'url' ? connection.connectionString : connection.config,
    );
    try {
      await executeArchWorldSql({ dialect: 'sqlserver', sqlPool: pool });
      await pool.request().batch(roleGrantSql);
    } finally {
      await pool.close();
    }
  }

  const { manifest: exportedManifest, outputPath: writtenPath } = exportWorldManifest({
    outputPath,
    gitSha: options.gitSha ?? manifest.Layer.GitSha,
    generatedAt: options.generatedAt ?? manifest.GeneratedAt,
    upstreamManifestPaths: options.upstreamManifestPaths,
    requireUpstreamManifests: options.requireUpstreamManifests,
  });
  const postCheck = validateWorldManifest(exportedManifest);
  if (!postCheck.valid) {
    throw new Error(`Invalid emitted WorldManifest:\n${postCheck.errors.map((e) => `  - ${e}`).join('\n')}`);
  }

  return {
    dialect,
    manifest: exportedManifest,
    outputPath: writtenPath,
    identityCount: Object.keys(exportedManifest.Identities).length,
    recordCount: Object.keys(exportedManifest.Records).length,
    layerCount: exportedManifest.Layers.length,
    regUiIdentitySlugs: [...CERTIFY_REG_UI_IDENTITY_SLUGS],
  };
}

const isMain = process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const result = await runCertifySeed(opts);
    console.log(
      `[certify-seed-world] Seeded ARCH-WORLD (${result.dialect}), granted Space Participant ` +
      `(+ UI for ${result.regUiIdentitySlugs.join(', ')}), and emitted WorldManifest ` +
      `(${result.identityCount} identities, ${result.recordCount} records, ${result.layerCount} layer(s)) -> ${result.outputPath}`,
    );
  } catch (err) {
    console.error(`[certify-seed-world] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
