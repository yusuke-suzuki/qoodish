import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseObjection, seenObjection } from './objections.ts';

describe('parseObjection', () => {
  it('accepts a decision number as the mail gives it, with the objection', () => {
    assert.deepEqual(parseObjection(' #31 ', '  My own photo.  '), {
      decision_id: 31,
      details: 'My own photo.'
    });
    assert.deepEqual(parseObjection('31', 'x'), {
      decision_id: 31,
      details: 'x'
    });
    assert.deepEqual(parseObjection('＃３１', 'x'), {
      decision_id: 31,
      details: 'x'
    });
  });

  it('refuses a number that cannot name a decision', () => {
    assert.equal(parseObjection('', 'x'), null);
    assert.equal(parseObjection('0', 'x'), null);
    assert.equal(parseObjection('3.5', 'x'), null);
    assert.equal(parseObjection('abc', 'x'), null);
    assert.equal(parseObjection('1e2', 'x'), null);
    assert.equal(parseObjection('0x1F', 'x'), null);
    assert.equal(parseObjection('31.0', 'x'), null);
    assert.equal(parseObjection(undefined, 'x'), null);
  });

  it('refuses a blank objection', () => {
    assert.equal(parseObjection('31', '   '), null);
    assert.equal(parseObjection('31', undefined), null);
  });
});

describe('seenObjection', () => {
  it('reads the objection the page showed, or none', () => {
    assert.equal(seenObjection('7'), 7);
    assert.equal(seenObjection(''), null);
    assert.equal(seenObjection(undefined), null);
  });
});
