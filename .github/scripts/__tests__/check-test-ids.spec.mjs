import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  checkAgainstBase,
  extractTestId,
  runCheck,
  validateTestMetadata,
} from '../check-test-ids.mjs';

function makeTestJson({
  id = '11111111-1111-4111-8111-111111111111',
  name = 'IT-COMMUNITY-0001 - Sample Test',
  status = 'Active',
  configuration = undefined,
  extraRoot = {},
} = {}) {
  const fields = {
    TypeID: '@lookup:MJ: Test Types.Name=Integration Test',
    Name: name,
    Status: status,
  };
  if (configuration !== undefined) {
    fields.Configuration = configuration;
  }
  return JSON.stringify(
    {
      ...extraRoot,
      fields,
      primaryKey: { ID: id },
    },
    null,
    2,
  );
}

function initTempRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'rf-community-check-test-ids-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

describe('check-test-ids guard', () => {
  it('extracts valid test IDs from filenames and display names', () => {
    assert.equal(extractTestId('IT-COMMUNITY-0001.json'), 'IT-COMMUNITY-0001');
    assert.equal(extractTestId('REG-COMMUNITY-0042 - Smoke'), 'REG-COMMUNITY-0042');
    assert.equal(extractTestId('EVAL-COMMUNITY-1000'), 'EVAL-COMMUNITY-1000');
    assert.equal(extractTestId('invalid-name.json'), null);
  });

  it('passes valid active and properly disabled tests', () => {
    const result = validateTestMetadata([
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0001.json',
        content: makeTestJson({
          id: '11111111-1111-4111-8111-111111111111',
          name: 'IT-COMMUNITY-0001 - Active Test',
          status: 'Active',
        }),
      },
      {
        relPath: 'metadata-optional/regression-test/tests/REG-COMMUNITY-0001.json',
        content: makeTestJson({
          id: '22222222-2222-4222-8222-222222222222',
          name: 'REG-COMMUNITY-0001 - Retired Test',
          status: 'Disabled',
          configuration: {
            deprecatedReason: 'Replaced by a newer smoke flow.',
            supersededBy: 'REG-COMMUNITY-0002',
          },
        }),
      },
    ]);
    assert.equal(result.errors.length, 0);
    assert.equal(result.records.length, 2);
  });

  it('rejects DUPLICATE_PRIMARY_KEY and DUPLICATE_TEST_ID', () => {
    const result = validateTestMetadata([
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0001.json',
        content: makeTestJson({
          id: '11111111-1111-4111-8111-111111111111',
          name: 'IT-COMMUNITY-0001 - First',
        }),
      },
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0002.json',
        content: makeTestJson({
          id: '11111111-1111-4111-8111-111111111111',
          name: 'IT-COMMUNITY-0001 - Duplicate ID and PK',
        }),
      },
    ]);
    const codes = new Set(result.errors.map((e) => e.code));
    assert.ok(codes.has('DUPLICATE_PRIMARY_KEY'));
    assert.ok(codes.has('DUPLICATE_TEST_ID'));
    assert.ok(codes.has('TEST_ID_MISMATCH'));
  });

  it('rejects mj-sync deleteRecord in test records and .mj-sync.json configs', () => {
    const result = validateTestMetadata(
      [
        {
          relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0001.json',
          content: makeTestJson({
            extraRoot: { deleteRecord: { delete: true } },
          }),
        },
      ],
      [
        {
          relPath: 'metadata-optional/integration-test/tests/.mj-sync.json',
          content: JSON.stringify({ entity: 'MJ: Tests', deleteRecord: true }),
        },
      ],
    );
    const deleteErrors = result.errors.filter((e) => e.code === 'DELETE_RECORD_FORBIDDEN');
    assert.equal(deleteErrors.length, 2);
  });

  it('scans test-suites/ sync configs and suite JSON files for deleteRecord bans', () => {
    const dir = initTempRepo();
    try {
      const suiteDir = join(dir, 'metadata-optional', 'integration-test', 'test-suites');
      mkdirSync(suiteDir, { recursive: true });
      writeFileSync(
        join(suiteDir, '.mj-sync.json'),
        JSON.stringify({ entity: 'MJ: Test Suites', filePattern: '*.json' }),
      );
      writeFileSync(
        join(suiteDir, 'sample-suite.json'),
        JSON.stringify({
          fields: { Name: 'Sample Suite', Status: 'Active' },
          primaryKey: { ID: '11111111-1111-4111-8111-111111111111' },
        }),
      );
      const cleanResult = runCheck({ repoRoot: dir });
      assert.equal(cleanResult.ok, true);
      assert.equal(cleanResult.checkedCount, 0);

      writeFileSync(
        join(suiteDir, '.mj-sync.json'),
        JSON.stringify({ entity: 'MJ: Test Suites', deleteRecord: true }),
      );
      writeFileSync(
        join(suiteDir, 'sample-suite.json'),
        JSON.stringify({
          fields: { Name: 'Sample Suite', Status: 'Active' },
          relatedEntities: {
            'MJ: Test Suite Tests': [
              {
                deleteRecord: { delete: true },
                primaryKey: { ID: '22222222-2222-4222-8222-222222222222' },
              },
            ],
          },
          primaryKey: { ID: '11111111-1111-4111-8111-111111111111' },
        }),
      );
      const dirtyResult = runCheck({ repoRoot: dir });
      assert.equal(dirtyResult.ok, false);
      const deleteErrors = dirtyResult.errors.filter((e) => e.code === 'DELETE_RECORD_FORBIDDEN');
      assert.equal(deleteErrors.length, 2);
      const flaggedFiles = new Set(deleteErrors.map((e) => e.file));
      assert.ok(flaggedFiles.has('metadata-optional/integration-test/test-suites/.mj-sync.json'));
      assert.ok(flaggedFiles.has('metadata-optional/integration-test/test-suites/sample-suite.json'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces CK_Test_Status and requires deprecatedReason when Disabled', () => {
    const result = validateTestMetadata([
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0001.json',
        content: makeTestJson({
          id: '11111111-1111-4111-8111-111111111111',
          name: 'IT-COMMUNITY-0001 - Bad Status',
          status: 'Archived',
        }),
      },
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0002.json',
        content: makeTestJson({
          id: '22222222-2222-4222-8222-222222222222',
          name: 'IT-COMMUNITY-0002 - Missing Reason',
          status: 'Disabled',
          configuration: {},
        }),
      },
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0003.json',
        content: makeTestJson({
          id: '33333333-3333-4333-8333-333333333333',
          name: 'IT-COMMUNITY-0003 - Bad SupersededBy',
          status: 'Disabled',
          configuration: { deprecatedReason: 'Old', supersededBy: 'BAD' },
        }),
      },
    ]);
    const codes = new Set(result.errors.map((e) => e.code));
    assert.ok(codes.has('INVALID_STATUS'));
    assert.ok(codes.has('MISSING_DEPRECATED_REASON'));
    assert.ok(codes.has('INVALID_SUPERSEDED_BY'));
  });

  it('enforces TEST_ID_DELETED and TEST_ID_REUSED against a base snapshot', () => {
    const base = [
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0001.json',
        testId: 'IT-COMMUNITY-0001',
        pk: '11111111-1111-4111-8111-111111111111',
        status: 'Active',
      },
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0002.json',
        testId: 'IT-COMMUNITY-0002',
        pk: '22222222-2222-4222-8222-222222222222',
        status: 'Active',
      },
    ];
    const head = [
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0001.json',
        testId: 'IT-COMMUNITY-0001',
        pk: '99999999-9999-4999-8999-999999999999',
        status: 'Active',
      },
      {
        relPath: 'metadata-optional/integration-test/tests/IT-COMMUNITY-0003.json',
        testId: 'IT-COMMUNITY-0003',
        pk: '22222222-2222-4222-8222-222222222222',
        status: 'Active',
      },
    ];
    const errors = checkAgainstBase(base, head);
    const codes = errors.map((e) => e.code);
    assert.ok(codes.includes('TEST_ID_REUSED'));
    assert.ok(codes.includes('TEST_ID_DELETED'));
  });

  it('handles non-ASCII filenames safely via git ls-tree -z', () => {
    const dir = initTempRepo();
    try {
      const testDir = join(dir, 'metadata-optional', 'integration-test', 'tests');
      mkdirSync(testDir, { recursive: true });
      const nonAsciiName = 'IT-COMMUNITY-0001 - Café Smoke.json';
      writeFileSync(
        join(testDir, nonAsciiName),
        makeTestJson({
          id: '11111111-1111-4111-8111-111111111111',
          name: 'IT-COMMUNITY-0001 - Café Smoke',
        }),
      );
      execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'base'], { cwd: dir, stdio: 'ignore' });

      const cleanResult = runCheck({ repoRoot: dir, baseRef: 'HEAD', explicitBase: true });
      assert.equal(cleanResult.ok, true);
      assert.equal(cleanResult.checkedCount, 1);

      rmSync(join(testDir, nonAsciiName));
      const deletedResult = runCheck({ repoRoot: dir, baseRef: 'HEAD', explicitBase: true });
      assert.equal(deletedResult.ok, false);
      assert.ok(deletedResult.errors.some((e) => e.code === 'TEST_ID_DELETED'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails loudly when a non-empty BASE_REF or --base ref cannot be resolved', () => {
    const dir = initTempRepo();
    try {
      const testDir = join(dir, 'metadata-optional', 'integration-test', 'tests');
      mkdirSync(testDir, { recursive: true });
      writeFileSync(
        join(testDir, 'IT-COMMUNITY-0001.json'),
        makeTestJson({
          id: '11111111-1111-4111-8111-111111111111',
          name: 'IT-COMMUNITY-0001 - Sample',
        }),
      );
      execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'base'], { cwd: dir, stdio: 'ignore' });

      assert.throws(
        () => runCheck({ repoRoot: dir, baseRef: 'nonexistent-branch', explicitBase: false }),
        /Could not resolve BASE_REF "nonexistent-branch"/,
      );
      assert.throws(
        () => runCheck({ repoRoot: dir, baseRef: 'nonexistent-ref', explicitBase: true }),
        /Could not resolve --base git ref "nonexistent-ref"/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
