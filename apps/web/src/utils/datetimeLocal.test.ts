import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fromDatetimeLocal,
  isWithinRange,
  toDatetimeLocal
} from './datetimeLocal.ts';

describe('toDatetimeLocal', () => {
  it('formats the local date and time to the minute', () => {
    const local = new Date(2026, 4, 1, 9, 5, 42);

    assert.equal(toDatetimeLocal(local.toISOString()), '2026-05-01T09:05');
  });

  it('pads a year below 1000 to four digits', () => {
    const local = new Date(2026, 4, 1, 9, 5);

    local.setFullYear(26);

    assert.equal(toDatetimeLocal(local), '0026-05-01T09:05');
  });
});

describe('fromDatetimeLocal', () => {
  it('reads the field as local time', () => {
    const local = new Date(2026, 4, 1, 9, 5);

    assert.equal(fromDatetimeLocal('2026-05-01T09:05'), local.toISOString());
  });

  it('takes the minute the period starts in as its start', () => {
    const start = new Date(2026, 4, 1, 9, 5, 42).toISOString();

    assert.equal(fromDatetimeLocal('2026-05-01T09:05', start), start);
  });

  it('takes the starting minute with seconds given as its start', () => {
    const start = new Date(2026, 4, 1, 9, 5, 42).toISOString();

    assert.equal(fromDatetimeLocal('2026-05-01T09:05:00', start), start);
  });

  it('sends the start as given, finer than a millisecond too', () => {
    const start = new Date(2026, 4, 1, 9, 5, 42)
      .toISOString()
      .replace('.000Z', '.000123Z');

    assert.equal(fromDatetimeLocal('2026-05-01T09:05', start), start);
  });

  it('keeps a time before the starting minute as it is', () => {
    const start = new Date(2026, 4, 1, 9, 5, 42).toISOString();
    const earlier = new Date(2026, 4, 1, 9, 4).toISOString();

    assert.equal(fromDatetimeLocal('2026-05-01T09:04', start), earlier);
  });

  it('keeps a later time as it is', () => {
    const start = new Date(2026, 4, 1, 9, 5, 42).toISOString();
    const later = new Date(2026, 4, 1, 9, 6).toISOString();

    assert.equal(fromDatetimeLocal('2026-05-01T09:06', start), later);
  });

  it('takes the first of the exact times in that minute', () => {
    const start = new Date(2026, 4, 1, 9, 5, 42).toISOString();
    const last = new Date(2026, 4, 1, 12, 34, 50).toISOString();
    const finish = new Date(2026, 4, 1, 12, 34, 56).toISOString();

    assert.equal(
      fromDatetimeLocal('2026-05-01T12:34', undefined, start, last, finish),
      last
    );
  });
});

describe('isWithinRange', () => {
  const range = { min: '2026-05-01T09:05', max: '2026-05-01T12:34' };

  it('takes both ends', () => {
    assert.equal(isWithinRange(range.min, range), true);
    assert.equal(isWithinRange(range.max, range), true);
  });

  it('refuses a time outside and an empty field', () => {
    assert.equal(isWithinRange('2026-05-01T09:04', range), false);
    assert.equal(isWithinRange('2026-05-01T12:35', range), false);
    assert.equal(isWithinRange('', range), false);
  });
});
