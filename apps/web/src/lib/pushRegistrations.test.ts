import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { requestPushRegistration } from './pushRegistrations.ts';

const FID = 'cAbc-DEF_1234567890123';

function apiStub(error: string | null = null) {
  return mock.fn(async () => ({
    data: null,
    error,
    status: error ? 500 : 204
  }));
}

describe('requestPushRegistration', () => {
  it('sends the FID with the method it is given', async () => {
    const api = apiStub();

    const result = await requestPushRegistration(FID, 'DELETE', api);

    assert.deepEqual(api.mock.calls[0].arguments, [
      `/me/push-registrations/${FID}`,
      { method: 'DELETE' }
    ]);
    assert.deepEqual(result, { success: true });
  });

  it('refuses a value that is not an FID without sending a request', async () => {
    const api = apiStub();

    const result = await requestPushRegistration('../me', 'PUT', api);

    assert.equal(api.mock.callCount(), 0);
    assert.equal(result.success, false);
  });

  it('reports the API error', async () => {
    const result = await requestPushRegistration(
      FID,
      'PUT',
      apiStub('Forbidden')
    );

    assert.deepEqual(result, { success: false, error: 'Forbidden' });
  });
});
