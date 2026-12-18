import { describe, expect, it } from 'vitest';
import { objectableSince } from './moderation-objections.ts';

describe('objectableSince', () => {
  it('goes back six calendar months', () => {
    expect(
      new Date(objectableSince(Date.parse('2027-01-01T12:00:00Z')))
    ).toEqual(new Date('2026-07-01T12:00:00Z'));
  });

  it('stops at the end of a shorter month', () => {
    expect(
      new Date(objectableSince(Date.parse('2026-08-31T00:00:00Z')))
    ).toEqual(new Date('2026-02-28T00:00:00Z'));
    expect(
      new Date(objectableSince(Date.parse('2028-08-31T00:00:00Z')))
    ).toEqual(new Date('2028-02-29T00:00:00Z'));
  });
});
