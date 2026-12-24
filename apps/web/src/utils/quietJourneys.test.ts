import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildJourney } from '../test/journeys.ts';
import { INACTIVITY_PAUSE_MS } from './journeyState.ts';
import { askableOn, quietJourney, quietJourneys } from './quietJourneys.ts';

const journey = buildJourney([]);
const since = '2026-08-01T00:00:00Z';
const now = Date.parse('2026-08-01T12:00:00Z');
const nothingStored = () => ({
  trailSavedAt: null,
  keptOpenAt: null,
  undated: false
});

describe('quietJourneys', () => {
  it('asks about the journeys the server found quiet', () => {
    const other = { ...journey, id: 2, map_id: 20 };

    assert.deepEqual(
      quietJourneys(
        [
          { journey, quietSince: since },
          { journey: other, quietSince: null }
        ],
        now,
        nothingStored
      ),
      [{ journey, since }]
    );
  });

  it('counts what this browser stored and when it was kept going', () => {
    const recently = new Date(now - INACTIVITY_PAUSE_MS + 1).toISOString();

    assert.deepEqual(
      quietJourneys([{ journey, quietSince: since }], now, () => ({
        ...nothingStored(),
        trailSavedAt: recently
      })),
      []
    );
    assert.deepEqual(
      quietJourneys([{ journey, quietSince: since }], now, () => ({
        ...nothingStored(),
        keptOpenAt: recently
      })),
      []
    );
  });

  it('gives no time for a trail stored without one', () => {
    assert.deepEqual(
      quietJourneys([{ journey, quietSince: since }], now, () => ({
        ...nothingStored(),
        undated: true
      })),
      [{ journey, since: null }]
    );
  });

  it('puts the journey quiet longest first', () => {
    const later = { ...journey, id: 2, map_id: 20 };

    assert.deepEqual(
      quietJourneys(
        [
          { journey: later, quietSince: '2026-08-01T02:00:00Z' },
          { journey, quietSince: since }
        ],
        now,
        nothingStored
      ).map(({ journey: { id } }) => id),
      [1, 2]
    );
  });
});

describe('quietJourney', () => {
  it('asks only when the server found the journey quiet', () => {
    assert.equal(quietJourney(journey, null, now, nothingStored()), null);
    assert.deepEqual(quietJourney(journey, since, now, nothingStored()), {
      journey,
      since
    });
  });

  it('does not ask again soon after the traveller kept it going', () => {
    const keptOpenAt = new Date(now).toISOString();
    const stored = { ...nothingStored(), keptOpenAt };

    assert.equal(
      quietJourney(journey, since, now + INACTIVITY_PAUSE_MS - 1, stored),
      null
    );
    assert.deepEqual(
      quietJourney(journey, since, now + INACTIVITY_PAUSE_MS, stored),
      { journey, since }
    );
  });
});

describe('askableOn', () => {
  it("leaves the journey's own map and page to ask about it", () => {
    assert.equal(askableOn('/ja', journey), true);
    assert.equal(askableOn('/ja/discover', journey), true);
    assert.equal(askableOn('/ja/maps/100', journey), true);
    assert.equal(askableOn('/ja/journeys', journey), true);
    assert.equal(askableOn('/ja/maps/10', journey), false);
    assert.equal(askableOn('/en/maps/10/pins/3', journey), false);
    assert.equal(askableOn('/ja/journeys/1', journey), false);
  });

  it('does not ask while signing in or reading the legal documents', () => {
    assert.equal(askableOn('/ja/login', journey), false);
    assert.equal(askableOn('/en/terms', journey), false);
    assert.equal(askableOn('/en/privacy', journey), false);
  });
});
