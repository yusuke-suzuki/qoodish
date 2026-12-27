import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { installLocalStorage, memoryStorage } from '../test/localStorage.ts';
import {
  apiRequests,
  failWith,
  resetServerActionMocks,
  respondWith
} from '../test/serverActionMocks.ts';
import { keepArrival, loadArrivals } from './checkinArrivalStorage.ts';

const send = async () => (await import('./sendArrivals.ts')).default;

const arrival = {
  requestKey: 'key-1',
  arrivedAt: '2026-05-01T09:00:00.000Z'
};

describe('sendArrivals', () => {
  beforeEach(() => {
    resetServerActionMocks();
    installLocalStorage(memoryStorage());
    keepArrival('user-1', 11, 3, arrival);
  });

  it('records a kept arrival with its own key and time', async () => {
    const sendArrivals = await send();
    const recorded: number[] = [];
    respondWith({ id: 40, pin_id: 3 }, 201);

    await sendArrivals('user-1', 11, ({ id }) => recorded.push(id));

    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/checkins',
        method: 'POST',
        body: {
          pin_id: 3,
          arrived_at: '2026-05-01T09:00:00.000Z',
          request_key: 'key-1'
        }
      }
    ]);
    assert.deepEqual(recorded, [40]);
    assert.equal(loadArrivals('user-1', 11).size, 0);
  });

  it('keeps an arrival that got no answer', async () => {
    const sendArrivals = await send();
    failWith('Network error', 0);

    await sendArrivals('user-1', 11);

    assert.deepEqual([...loadArrivals('user-1', 11)], [[3, arrival]]);
  });

  it('forgets an arrival that was refused', async () => {
    const sendArrivals = await send();
    failWith('Not found', 404);

    await sendArrivals('user-1', 11);

    assert.equal(loadArrivals('user-1', 11).size, 0);
  });
});
