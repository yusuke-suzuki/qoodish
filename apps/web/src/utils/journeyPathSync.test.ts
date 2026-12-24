import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PATH_SYNC_INTERVAL_MS, shouldSyncPath } from './journeyPathSync.ts';

const NOW = 1_000_000;

describe('shouldSyncPath', () => {
  const state = { unsynced: true, sending: false, lastSyncedAt: NOW };

  it('waits for the interval while the page is in front', () => {
    assert.equal(
      shouldSyncPath(state, NOW + PATH_SYNC_INTERVAL_MS - 1, {
        immediate: false
      }),
      false
    );
    assert.equal(
      shouldSyncPath(state, NOW + PATH_SYNC_INTERVAL_MS, { immediate: false }),
      true
    );
  });

  it('sends at once when the page is put away', () => {
    assert.equal(shouldSyncPath(state, NOW, { immediate: true }), true);
  });

  it('sends nothing new, and never two at a time', () => {
    const later = NOW + PATH_SYNC_INTERVAL_MS;

    assert.equal(
      shouldSyncPath({ ...state, unsynced: false }, later, { immediate: true }),
      false
    );
    assert.equal(
      shouldSyncPath({ ...state, sending: true }, later, { immediate: true }),
      false
    );
  });
});
