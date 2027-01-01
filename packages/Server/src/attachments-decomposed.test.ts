import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSqlInUuidList,
  extractRecordUuid,
  requireValidContextUser,
  resolveArtifactTypeIdForKind,
} from './attachments-types.ts';
import type { UserInfo } from '@memberjunction/core';
import type { RunView, RunViewParams, RunViewResult } from '@memberjunction/core';

const VALID_UUID_A = '11111111-1111-4111-8111-111111111111';
const VALID_UUID_B = '22222222-2222-4222-8222-222222222222';
const TYPE_IMG_ID = '33333333-3333-4333-8333-333333333333';
const TYPE_BIN_ID = '44444444-4444-4444-8444-444444444444';

describe('C4 — Server attachments-types decomposed helpers', () => {
  it('requireValidContextUser returns normalized UUID and rejects missing or invalid callers', () => {
    const user = { ID: VALID_UUID_A } as UserInfo;
    assert.equal(requireValidContextUser(user, 'Test action'), VALID_UUID_A);
    assert.throws(() => requireValidContextUser(null, 'Test action'), /requires an authenticated contextUser/);
    assert.throws(() => requireValidContextUser({ ID: 'not-a-uuid' } as UserInfo, 'Test action'));
  });

  it('buildSqlInUuidList formats validated UUIDs and rejects SQL injection payloads', () => {
    assert.equal(
      buildSqlInUuidList([VALID_UUID_A, VALID_UUID_B], 'ids'),
      `'${VALID_UUID_A}', '${VALID_UUID_B}'`,
    );
    assert.throws(() => buildSqlInUuidList([`${VALID_UUID_A}' OR 1=1--`], 'ids'));
  });

  it('extractRecordUuid strips optional ID| prefix and returns null for malformed identifiers', () => {
    assert.equal(extractRecordUuid(`ID|${VALID_UUID_A}`), VALID_UUID_A);
    assert.equal(extractRecordUuid(`id| ${VALID_UUID_B} `), VALID_UUID_B);
    assert.equal(extractRecordUuid(VALID_UUID_A), VALID_UUID_A);
    assert.equal(extractRecordUuid('not-a-valid-uuid'), null);
  });

  it('resolveArtifactTypeIdForKind matches exact MIME, preferred name, or wildcard and fails closed when none enabled', async () => {
    const mockRv: Pick<RunView, 'RunView'> = {
      async RunView<T>(_params: RunViewParams, _user?: UserInfo): Promise<RunViewResult<T>> {
        return {
          Success: true,
          Results: [
            { ID: TYPE_IMG_ID, Name: 'Image', ContentType: 'image/png', IsEnabled: true },
            { ID: TYPE_BIN_ID, Name: 'Generic Binary', ContentType: 'application/octet-stream', IsEnabled: true },
          ] as T[],
          RowCount: 2,
          TotalRowCount: 2,
          ExecutionTime: 1,
          ErrorMessage: '',
          UserViewID: '',
        };
      },
    };
    const user = { ID: VALID_UUID_A } as UserInfo;
    assert.equal(await resolveArtifactTypeIdForKind(mockRv, 'image', 'image/png', user), TYPE_IMG_ID);
    assert.equal(await resolveArtifactTypeIdForKind(mockRv, 'image', 'image/webp', user), TYPE_IMG_ID);
    assert.equal(await resolveArtifactTypeIdForKind(mockRv, 'file', 'application/pdf', user), TYPE_BIN_ID);

    const emptyRv: Pick<RunView, 'RunView'> = {
      async RunView<T>(_params: RunViewParams, _user?: UserInfo): Promise<RunViewResult<T>> {
        return {
          Success: true,
          Results: [] as T[],
          RowCount: 0,
          TotalRowCount: 0,
          ExecutionTime: 1,
          ErrorMessage: '',
          UserViewID: '',
        };
      },
    };
    await assert.rejects(
      () => resolveArtifactTypeIdForKind(emptyRv, 'image', 'image/png', user),
      /No enabled MJ: Artifact Types record/,
    );
  });
});
