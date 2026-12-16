// Every stored procedure the SQL Server migrations create must exist as a function on PostgreSQL.
// The PG baseline's conversion skipped all 75 CodeGen procedures, so on PostgreSQL no Community
// entity could be created, updated or deleted, and the Metadata_Sync failed with 42883
// (function spCreateForumType does not exist). V202612151530 bakes them. This test keeps a new
// procedure from reaching only one platform.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (dir, suffix) =>
  readdirSync(join(ROOT, dir))
    .filter((n) => n.endsWith(suffix))
    .map((n) => readFileSync(join(ROOT, dir, n), 'utf8'))
    .join('\n');

const tsqlProcedures = new Set(
  [...read('migrations', '.sql').matchAll(/^\s*CREATE\s+(?:OR\s+ALTER\s+)?PROC(?:EDURE)?\s+\[[^\]]+\]\.\[(\w+)\]/gim)].map((m) => m[1]),
);
const pgFunctions = new Set(
  [...read('migrations-pg', '.pg.sql').matchAll(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:"?\w+"?\.)?"?(\w+)"?\s*\(/gim)].map((m) => m[1]),
);

test('the SQL Server migrations create procedures (the scan works)', () => {
  assert.ok(tsqlProcedures.has('spCreateForumType'), `found ${tsqlProcedures.size}`);
});

test('every SQL Server procedure has a PostgreSQL function of the same name', () => {
  const missing = [...tsqlProcedures].filter((name) => !pgFunctions.has(name)).sort();
  assert.deepEqual(missing, [], `${missing.length} of ${tsqlProcedures.size} procedures have no PG function`);
});
