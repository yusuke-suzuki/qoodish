import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  apiFetch,
  apiRequests,
  failWith,
  resetServerActionMocks
} from '../test/serverActionMocks.ts';

const actions = () => import('./pushRegistrations.ts');

const FID = 'cAbc-DEF_1234567890123';

beforeEach(resetServerActionMocks);

describe('registerPushRegistration', () => {
  it('registers the FID with PUT', async () => {
    const { registerPushRegistration } = await actions();

    const result = await registerPushRegistration(FID);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: `/me/push-registrations/${FID}`, method: 'PUT', body: undefined }
    ]);
  });

  it('refuses a value that is not an FID', async () => {
    const { registerPushRegistration } = await actions();

    const result = await registerPushRegistration('..');

    assert.equal(result.success, false);
    assert.equal(apiFetch.mock.callCount(), 0);
  });

  it('reports the API error', async () => {
    const { registerPushRegistration } = await actions();
    failWith('Unauthorized', 401);

    assert.deepEqual(await registerPushRegistration(FID), {
      success: false,
      error: 'Unauthorized'
    });
  });
});

describe('unregisterPushRegistration', () => {
  it('unregisters the FID with DELETE', async () => {
    const { unregisterPushRegistration } = await actions();

    const result = await unregisterPushRegistration(FID);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      {
        path: `/me/push-registrations/${FID}`,
        method: 'DELETE',
        body: undefined
      }
    ]);
  });
});
