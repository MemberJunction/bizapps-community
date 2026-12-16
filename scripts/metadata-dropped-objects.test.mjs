// Skill and prompt templates under metadata/ are read by agents as instructions. If one names a
// function, view or procedure that a migration has dropped, the agent is told about an object that
// does not exist (V202612081000 dropped fnCommunityForumAccess while the Chief of Staff skill still
// cited it). JSON metadata may mention a dropped object in a description ("retires …"); only the
// markdown templates are checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function filesUnder(dir, keep) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'sql_logging' ? [] : filesUnder(p, keep);
    return keep(e.name) ? [p] : [];
  });
}

const dropped = new Set(
  filesUnder(join(ROOT, 'migrations'), (n) => n.endsWith('.sql')).flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/^\s*DROP\s+(?:FUNCTION|VIEW|PROCEDURE|PROC)\s+(?:IF\s+EXISTS\s+)?(?:\[[^\]]+\]\.)?\[?(\w+)\]?/gim)].map((m) => m[1]),
  ),
);

test('migrations drop at least the retired fnCommunityForumAccess (the scan works)', () => {
  assert.ok(dropped.has('fnCommunityForumAccess'), [...dropped].join(', '));
});

test('no metadata/ markdown template names a dropped database object', () => {
  const hits = [];
  for (const f of filesUnder(join(ROOT, 'metadata'), (n) => n.endsWith('.md'))) {
    const text = readFileSync(f, 'utf8');
    for (const name of dropped) if (new RegExp(`\\b${name}\\b`).test(text)) hits.push(`${relative(ROOT, f)}: ${name}`);
  }
  assert.deepEqual(hits, []);
});
