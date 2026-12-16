// pg-finalize.mjs patches converter output. A natively baked file (`mj migrate convert --split
// --bake-codegen` / `mj migrate rebake`) is already valid PostgreSQL, and patch 1 (FK-join alias
// quoting) breaks it: the baked view defines its join alias unquoted, so quoting only the references
// makes PostgreSQL fail with 42P01 "missing FROM-clause entry" (seen on V202612151530).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BAKED_MARKER = 'INLINE NATIVE CodeGen baking';

test('pg-finalize leaves natively baked .pg.sql files byte for byte, and the committed set is already finalized', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pg-finalize-'));
  try {
    cpSync(join(ROOT, 'migrations-pg'), dir, { recursive: true });
    const baked = readdirSync(dir).filter((f) => f.endsWith('.pg.sql') && readFileSync(join(dir, f), 'utf8').includes(BAKED_MARKER));
    assert.ok(baked.length > 0, 'expected at least one natively baked .pg.sql');
    const out = execFileSync(process.execPath, [join(ROOT, 'scripts', 'pg-finalize.mjs')], {
      env: { ...process.env, PG_FINALIZE_DIR: dir },
      encoding: 'utf8',
    });
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.pg.sql'))) {
      assert.equal(readFileSync(join(dir, f), 'utf8'), readFileSync(join(ROOT, 'migrations-pg', f), 'utf8'), `${f} changed:\n${out}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
