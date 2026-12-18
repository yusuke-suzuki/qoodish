import { describe, expect, it } from 'vitest';
import {
  heldSince,
  heldUntil,
  lastObjectableDay,
  objectableUntil
} from './moderation-objections.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('lastObjectableDay', () => {
  it('is the same day six months on, counted in Japan', () => {
    expect(lastObjectableDay(Date.parse('2027-01-10T01:00:00Z'))).toBe(
      '2027-07-10'
    );
    expect(lastObjectableDay(Date.parse('2027-01-09T15:00:00Z'))).toBe(
      '2027-07-10'
    );
    expect(lastObjectableDay(Date.parse('2027-01-09T14:59:59Z'))).toBe(
      '2027-07-09'
    );
  });

  it('stops at the end of a shorter month', () => {
    expect(lastObjectableDay(Date.parse('2027-08-31T03:00:00Z'))).toBe(
      '2028-02-29'
    );
    expect(lastObjectableDay(Date.parse('2028-08-31T03:00:00Z'))).toBe(
      '2029-02-28'
    );
  });

  it('counts from the day the period was introduced for a decision made before it', () => {
    expect(lastObjectableDay(Date.parse('2026-10-20T03:00:00Z'))).toBe(
      '2027-07-08'
    );
  });
});

describe('heldSince', () => {
  it('holds a decision through the last day it can be objected to and the time to record an objection', () => {
    for (const decidedAt of [
      '2027-01-10T01:00:00Z',
      '2027-01-09T15:00:00Z',
      '2027-01-10T14:59:59.999Z',
      '2027-08-31T03:00:00Z',
      '2028-03-31T09:30:00Z'
    ]) {
      const decided = Date.parse(decidedAt);
      const until = objectableUntil(decided);

      expect(until).toBe(
        Date.parse(`${lastObjectableDay(decided)}T00:00:00+09:00`) + DAY_MS
      );
      expect(heldUntil(decided)).toBe(until + 14 * DAY_MS);
      expect(heldSince(heldUntil(decided) - 1)).toBeLessThanOrEqual(decided);
    }

    const decided = Date.parse('2027-01-10T01:00:00Z');

    expect(heldSince(heldUntil(decided))).toBeGreaterThan(decided);
  });

  it('holds every decision made before the period was introduced until its time has passed', () => {
    const before = Date.parse('2026-05-01T00:00:00Z');
    const introduced = Date.parse('2027-01-08T00:00:00+09:00');

    expect(heldSince(heldUntil(introduced) - 1)).toBe(0);
    expect(heldSince(heldUntil(introduced))).toBeGreaterThan(before);
  });
});
