import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { retryUnconfirmed } from './unconfirmedRetry.ts';

function attempts(...results: { unconfirmed?: boolean; id?: number }[]) {
  const calls: number[] = [];
  const attempt = async () => {
    calls.push(calls.length);
    return results[Math.min(calls.length - 1, results.length - 1)] ?? {};
  };

  return { attempt, calls };
}

describe('retryUnconfirmed', () => {
  it('answers the first result that is confirmed', async () => {
    const { attempt, calls } = attempts(
      { unconfirmed: true },
      { unconfirmed: true },
      { id: 1 }
    );
    const waits: number[] = [];

    const result = await retryUnconfirmed(attempt, {
      delays: [2, 5, 15],
      stopped: () => false,
      wait: async (ms) => {
        waits.push(ms);
      }
    });

    assert.deepEqual(result, { id: 1 });
    assert.equal(calls.length, 3);
    assert.deepEqual(waits, [2, 5]);
  });

  it('gives up unconfirmed once every delay has passed', async () => {
    const { attempt, calls } = attempts({ unconfirmed: true });

    const result = await retryUnconfirmed(attempt, {
      delays: [2, 5],
      stopped: () => false,
      wait: async () => {}
    });

    assert.deepEqual(result, { unconfirmed: true });
    assert.equal(calls.length, 3);
  });

  it('does not retry a refused result', async () => {
    const { attempt, calls } = attempts({});

    await retryUnconfirmed(attempt, {
      delays: [2, 5],
      stopped: () => false,
      wait: async () => {}
    });

    assert.equal(calls.length, 1);
  });

  it('stops retrying once stopped', async () => {
    const { attempt, calls } = attempts({ unconfirmed: true });
    let stopped = false;

    const result = await retryUnconfirmed(attempt, {
      delays: [2, 5, 15],
      stopped: () => stopped,
      wait: async () => {
        stopped = true;
      }
    });

    assert.deepEqual(result, { unconfirmed: true });
    assert.equal(calls.length, 1);
  });
});
