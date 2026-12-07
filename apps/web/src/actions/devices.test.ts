import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  apiRequests,
  failWith,
  resetServerActionMocks
} from '../test/serverActionMocks.ts';

const actions = () => import('./devices.ts');

beforeEach(resetServerActionMocks);

describe('unregisterDevice', () => {
  it('unregisters the token with DELETE', async () => {
    const { unregisterDevice } = await actions();

    const result = await unregisterDevice('token-1');

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/me/devices/token-1', method: 'DELETE', body: undefined }
    ]);
  });

  it('reports the API error', async () => {
    const { unregisterDevice } = await actions();
    failWith('Not found', 404);

    assert.deepEqual(await unregisterDevice('token-1'), {
      success: false,
      error: 'Not found'
    });
  });
});
