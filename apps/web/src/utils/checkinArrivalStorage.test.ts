import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  installLocalStorage,
  memoryStorage,
  throwingStorage
} from '../test/localStorage.ts';
import {
  forgetArrival,
  keepArrival,
  loadArrivals
} from './checkinArrivalStorage.ts';

const arrival = {
  requestKey: 'key-1',
  arrivedAt: '2026-05-01T09:00:00.000Z'
};

describe('checkinArrivalStorage', () => {
  let storage: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    storage = memoryStorage();
    installLocalStorage(storage);
  });

  it('keeps the arrival at each pin per user and journey', () => {
    const later = { ...arrival, requestKey: 'key-2' };

    keepArrival('user-1', 1, 3, arrival);
    keepArrival('user-1', 1, 4, later);

    assert.deepEqual(
      [...loadArrivals('user-1', 1)],
      [
        [3, arrival],
        [4, later]
      ]
    );
    assert.equal(loadArrivals('user-1', 2).size, 0);
    assert.equal(loadArrivals('user-2', 1).size, 0);
  });

  it('forgets only the arrival that was answered', () => {
    keepArrival('user-1', 1, 3, arrival);
    keepArrival('user-1', 1, 4, arrival);
    forgetArrival('user-1', 1, 3, arrival);

    assert.deepEqual([...loadArrivals('user-1', 1).keys()], [4]);
  });

  it('keeps a newer arrival when an older one is answered', () => {
    const newer = { ...arrival, requestKey: 'key-2' };

    keepArrival('user-1', 1, 3, newer);
    forgetArrival('user-1', 1, 3, arrival);

    assert.deepEqual([...loadArrivals('user-1', 1)], [[3, newer]]);
  });

  it('leaves nothing behind once every arrival is answered', () => {
    keepArrival('user-1', 1, 3, arrival);
    forgetArrival('user-1', 1, 3, arrival);

    assert.equal(storage.store.size, 0);
  });

  it('degrades silently when storage access is denied', () => {
    installLocalStorage(throwingStorage());

    assert.doesNotThrow(() => keepArrival('user-1', 1, 3, arrival));
    assert.doesNotThrow(() => forgetArrival('user-1', 1, 3, arrival));
    assert.equal(loadArrivals('user-1', 1).size, 0);
  });
});
