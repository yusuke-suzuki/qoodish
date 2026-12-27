import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  automaticCheckins,
  beginCheckin,
  forgetCheckins,
  releaseGoneCheckins,
  settleCheckin,
  unansweredArrivals
} from './automaticCheckins.ts';

function arrive(requestKey = 'key-1') {
  return () => ({ requestKey, arrivedAt: '2026-05-01T09:00:00.000Z' });
}

describe('beginCheckin', () => {
  it('starts a check-in with a fresh arrival', () => {
    const state = automaticCheckins();

    assert.deepEqual(beginCheckin(state, 3, arrive(), { now: 0 }), {
      requestKey: 'key-1',
      arrivedAt: '2026-05-01T09:00:00.000Z'
    });
  });

  it('does not start a second check-in for a pin still waiting on one', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });

    assert.equal(beginCheckin(state, 3, arrive('key-2'), { now: 0 }), null);
  });

  it('sends an unanswered arrival again with its own key and time', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive('key-1'), { now: 0 });
    settleCheckin(state, 3, 'unconfirmed', 0);

    assert.equal(
      beginCheckin(state, 3, arrive('key-2'), { now: 60_000 })?.requestKey,
      'key-1'
    );
  });

  it('waits longer after each round that got no answer', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    settleCheckin(state, 3, 'unconfirmed', 0);

    assert.equal(beginCheckin(state, 3, arrive(), { now: 59_999 }), null);
    assert.notEqual(beginCheckin(state, 3, arrive(), { now: 60_000 }), null);

    settleCheckin(state, 3, 'unconfirmed', 60_000);

    assert.equal(beginCheckin(state, 3, arrive(), { now: 179_999 }), null);
    assert.notEqual(beginCheckin(state, 3, arrive(), { now: 180_000 }), null);
  });

  it('resends an unanswered arrival without waiting out its backoff', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    settleCheckin(state, 3, 'unconfirmed', 0);

    assert.notEqual(
      beginCheckin(state, 3, arrive(), { now: 1, resend: true }),
      null
    );
  });

  it('drops the backoff once the arrival is answered', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    settleCheckin(state, 3, 'unconfirmed', 0);
    beginCheckin(state, 3, arrive(), { now: 0, resend: true });
    settleCheckin(state, 3, 'refused', 0);

    assert.notEqual(beginCheckin(state, 3, arrive(), { now: 1 }), null);
  });

  it('takes a new arrival once the previous one was answered', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive('key-1'), { now: 0 });
    settleCheckin(state, 3, 'refused', 0);

    assert.equal(
      beginCheckin(state, 3, arrive('key-2'), { now: 0 })?.requestKey,
      'key-2'
    );
  });

  it('leaves a gone pin alone until the pins are fetched again', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    settleCheckin(state, 3, 'gone', 0);

    assert.equal(beginCheckin(state, 3, arrive(), { now: 0 }), null);

    releaseGoneCheckins(state);

    assert.notEqual(beginCheckin(state, 3, arrive(), { now: 0 }), null);
  });

  it('starts afresh once the journey is forgotten', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive('key-1'), { now: 0 });
    forgetCheckins(state);

    assert.equal(
      beginCheckin(state, 3, arrive('key-2'), { now: 0 })?.requestKey,
      'key-2'
    );
  });
});

describe('settleCheckin', () => {
  it('reports no failure while the arrival is still to be sent', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    assert.deepEqual(settleCheckin(state, 3, 'unconfirmed', 0), {
      reportFailure: false
    });
  });

  it('reports a failure once per pin until it is recorded', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    assert.deepEqual(settleCheckin(state, 3, 'refused', 0), {
      reportFailure: true
    });

    beginCheckin(state, 3, arrive(), { now: 0 });
    assert.deepEqual(settleCheckin(state, 3, 'refused', 0), {
      reportFailure: false
    });

    beginCheckin(state, 3, arrive(), { now: 0 });
    assert.deepEqual(settleCheckin(state, 3, 'recorded', 0), {
      reportFailure: false
    });

    beginCheckin(state, 3, arrive(), { now: 0 });
    assert.deepEqual(settleCheckin(state, 3, 'refused', 0), {
      reportFailure: true
    });
  });
});

describe('unansweredArrivals', () => {
  it('lists the pins whose arrival got no answer', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    settleCheckin(state, 3, 'unconfirmed', 0);
    beginCheckin(state, 4, arrive(), { now: 0 });
    settleCheckin(state, 4, 'recorded', 0);

    assert.deepEqual(
      unansweredArrivals(state, () => true),
      [3]
    );
  });

  it('drops the arrival of a pin no longer on the map', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive(), { now: 0 });
    settleCheckin(state, 3, 'unconfirmed', 0);

    assert.deepEqual(
      unansweredArrivals(state, () => false),
      []
    );
    assert.equal(state.arrivals.size, 0);
  });
});
