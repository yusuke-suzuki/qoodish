import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import pushRegistrationPath from './pushRegistrationPath.ts';

describe('pushRegistrationPath', () => {
  it('puts an FID in the path as it is', () => {
    assert.equal(
      pushRegistrationPath('cAbc-DEF_1234567890123'),
      '/me/push-registrations/cAbc-DEF_1234567890123'
    );
  });

  it('refuses anything but 22 base64url characters', () => {
    assert.equal(pushRegistrationPath(''), null);
    assert.equal(pushRegistrationPath('c'.repeat(21)), null);
    assert.equal(pushRegistrationPath('c'.repeat(23)), null);
    assert.equal(pushRegistrationPath(`${'c'.repeat(20)}/.`), null);
  });
});
