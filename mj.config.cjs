const path = require('node:path');

/**
 * Resolves `dbPlatform` strictly from `DB_PLATFORM` when set.
 * Leaves `undefined` when unset so MemberJunction's config loader defaults to SQL Server
 * or respects host-level platform selection.
 */
function resolveDbPlatform(raw) {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }
  if (normalized === 'postgres' || normalized === 'postgresql' || normalized === 'pg') {
    return 'postgresql';
  }
  if (normalized === 'sqlserver' || normalized === 'mssql' || normalized === 'tsql') {
    return 'sqlserver';
  }
  return undefined;
}

const dbPlatform = resolveDbPlatform(process.env.DB_PLATFORM);
const defaultPort = dbPlatform === 'postgresql' ? 5432 : 1433;
const rawPort = process.env.DB_PORT || (dbPlatform === 'postgresql' ? process.env.PG_PORT : undefined);
const parsedPort = rawPort ? parseInt(rawPort, 10) : defaultPort;

/** @type {import('@memberjunction/config').MJConfig} */
module.exports = {
  ...(dbPlatform ? { dbPlatform } : {}),
  dbHost: process.env.DB_HOST || (dbPlatform === 'postgresql' ? process.env.PG_HOST : undefined) || 'localhost',
  dbPort: Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : defaultPort,
  dbDatabase: process.env.DB_DATABASE || (dbPlatform === 'postgresql' ? process.env.PG_DATABASE : undefined) || '',
  dbUsername: process.env.DB_USERNAME || (dbPlatform === 'postgresql' ? process.env.PG_USER : undefined) || '',
  dbPassword: process.env.DB_PASSWORD || (dbPlatform === 'postgresql' ? process.env.PG_PASSWORD : undefined) || '',
  dbTrustServerCertificate:
    process.env.DB_TRUST_SERVER_CERTIFICATE === '1' ||
    process.env.DB_TRUST_SERVER_CERTIFICATE === 'true',
  coreSchema: process.env.MJ_CORE_SCHEMA || '__mj',

  entityPackageName: '@mj-biz-apps/community-entities',

  /**
   * Integration check bundle preloader for `mj test run` / `mj test suite`.
   * Absolute path matches MemberJunction's own repo convention so private check
   * bundles load cleanly even when `@mj-biz-apps/community-integration-tests` is
   * not symlinked into the repo-root `node_modules`.
   */
  testing: {
    checkModules: [path.join(__dirname, 'packages', 'IntegrationTests', 'index.mjs')],
  },

  output: [
    { type: 'SQL', directory: './SQL Scripts/generated', appendOutputCode: true },
    {
      type: 'Angular',
      directory: './packages/Angular/src/lib/generated',
      options: [{ name: 'maxComponentsPerModule', value: 20 }],
    },
    { type: 'GraphQLServer', directory: './packages/Server/src/generated' },
    { type: 'ActionSubclasses', directory: './packages/Actions/src/generated' },
    { type: 'EntitySubclasses', directory: './packages/Entities/src/generated' },
    { type: 'DBSchemaJSON', directory: './Schema Files' },
  ],

  newEntityDefaults: {
    NameRulesBySchema: [
      { SchemaName: '${mj_core_schema}', EntityNamePrefix: 'MJ: ' },
      {
        SchemaName: '__mj_BizAppsCommunity',
        EntityNamePrefix: 'MJ_BizApps_Community: ',
        EntityNameSuffix: '',
      },
    ],
  },

  includeSchemas: ['__mj_BizAppsCommunity'],
  excludeSchemas: [],

  entityImportPackages: {
    __mj_BizAppsCommon: '@mj-biz-apps/common-entities',
    __mj_BizAppsCollaboration: '@mj-biz-apps/collaboration-entities',
  },

  migrationsLocation: 'filesystem:./migrations',

  SQLOutput: {
    enabled: true,
    folderPath: './migrations/codegen/',
    appendToFile: false,
    convertCoreSchemaToFlywayMigrationFile: true,
    omitRecurringScriptsFromLog: true,
    schemaPlaceholders: [
      { schema: '__mj_BizAppsCommunity', placeholder: '${flyway:defaultSchema}' },
      { schema: '__mj', placeholder: '${mjSchema}' },
    ],
  },
};
