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

    assert.deepEqual(beginCheckin(state, 3, arrive()), {
      requestKey: 'key-1',
      arrivedAt: '2026-05-01T09:00:00.000Z'
    });
  });

  it('does not start a second check-in for a pin still waiting on one', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive());

    assert.equal(beginCheckin(state, 3, arrive('key-2')), null);
  });

  it('sends an unanswered arrival again with its own key and time', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive('key-1'));
    settleCheckin(state, 3, 'unconfirmed');

    assert.equal(beginCheckin(state, 3, arrive('key-2'))?.requestKey, 'key-1');
  });

  it('takes a new arrival once the previous one was answered', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive('key-1'));
    settleCheckin(state, 3, 'refused');

    assert.equal(beginCheckin(state, 3, arrive('key-2'))?.requestKey, 'key-2');
  });

  it('leaves a gone pin alone until the pins are fetched again', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive());
    settleCheckin(state, 3, 'gone');

    assert.equal(beginCheckin(state, 3, arrive()), null);

    releaseGoneCheckins(state);

    assert.notEqual(beginCheckin(state, 3, arrive()), null);
  });

  it('starts afresh once the journey is forgotten', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive('key-1'));
    forgetCheckins(state);

    assert.equal(beginCheckin(state, 3, arrive('key-2'))?.requestKey, 'key-2');
  });
});

describe('settleCheckin', () => {
  it('reports a failure once per pin until it is recorded', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive());
    assert.deepEqual(settleCheckin(state, 3, 'unconfirmed'), {
      reportFailure: true
    });

    beginCheckin(state, 3, arrive());
    assert.deepEqual(settleCheckin(state, 3, 'refused'), {
      reportFailure: false
    });

    beginCheckin(state, 3, arrive());
    assert.deepEqual(settleCheckin(state, 3, 'recorded'), {
      reportFailure: false
    });

    beginCheckin(state, 3, arrive());
    assert.deepEqual(settleCheckin(state, 3, 'refused'), {
      reportFailure: true
    });
  });
});

describe('unansweredArrivals', () => {
  it('lists the pins whose arrival got no answer', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive());
    settleCheckin(state, 3, 'unconfirmed');
    beginCheckin(state, 4, arrive());
    settleCheckin(state, 4, 'recorded');

    assert.deepEqual(
      unansweredArrivals(state, () => true),
      [3]
    );
  });

  it('drops the arrival of a pin no longer on the map', () => {
    const state = automaticCheckins();

    beginCheckin(state, 3, arrive());
    settleCheckin(state, 3, 'unconfirmed');

    assert.deepEqual(
      unansweredArrivals(state, () => false),
      []
    );
    assert.equal(state.arrivals.size, 0);
  });
});
