// The Metadata_Sync migration resolves every `@lookup` with `(SELECT [ID] ... WHERE LOWER([Name]) = ...)`.
// On a column MJ does not keep unique, a host with a second row of that name makes the subquery return
// two rows and the migration fails (MJ 6.3.0-edge.4 ships two AI Models named 'GPT 5.4-mini'), or a
// host row with the same name is silently used instead of the intended one. So lookups may only target
// columns with a unique index in MJ; anything else is pinned by the ID MJ seeds (or this app creates).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Unique in MJ (SQL Server unique indexes, checked on MJ 6.3.0-edge.4+): Entity.Name, Role.Name,
// Application.Name, AIVendor.Name, SchemaInfo.SchemaName, ResourceType.Name (UQ_ResourceType_Name),
// ViewType.Name (UQ_ViewType_Name), User.Email (UQ_User_Email); EntityField and EntityPermission are
// looked up by their natural key pairs.
const UNIQUE_LOOKUPS = new Set([
  'MJ: Entities.Name',
  'MJ: Roles.Name',
  'MJ: Applications.Name',
  'MJ: AI Vendors.Name',
  'MJ: Schema Info.SchemaName',
  'MJ: Resource Types.Name',
  'MJ: View Types.Name',
  'MJ: Users.Email',
  'MJ: Entity Fields.EntityID',
  'MJ: Entity Permissions.EntityID',
]);
const UNIQUE_TABLES = new Set([
  'Entity', 'Role', 'Application', 'AIVendor', 'SchemaInfo',
  'ResourceType', 'ViewType', 'User', 'EntityField', 'EntityPermission',
]);

function files(dir, keep) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'sql_logging' ? [] : files(p, keep);
    return keep(e.name) ? [p] : [];
  });
}

test('every @lookup in metadata/ targets a column MJ keeps unique', () => {
  const bad = [];
  for (const f of files(join(ROOT, 'metadata'), (n) => n.endsWith('.json'))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/"@lookup:([^".=]+)\.(\w+)=/g)) {
      const key = `${m[1]}.${m[2]}`;
      if (!UNIQUE_LOOKUPS.has(key)) bad.push(`${relative(ROOT, f)}: ${key}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the Metadata_Sync migration looks rows up only in tables with a unique lookup column', () => {
  const sync = readdirSync(join(ROOT, 'migrations')).filter((n) => /__Metadata_Sync\.sql$/.test(n)).sort().at(-1);
  assert.ok(sync, 'no Metadata_Sync migration');
  const sql = readFileSync(join(ROOT, 'migrations', sync), 'utf8');
  const tables = [...sql.matchAll(/=\s*\(\s*SELECT\s+\[ID\]\s+FROM\s+\[[^\]]+\]\.\[(\w+)\]\s+WHERE\s+LOWER/g)].map((m) => m[1]);
  assert.ok(tables.length > 0, 'the scan found no lookups at all');
  assert.deepEqual([...new Set(tables.filter((t) => !UNIQUE_TABLES.has(t)))].sort(), []);
});
