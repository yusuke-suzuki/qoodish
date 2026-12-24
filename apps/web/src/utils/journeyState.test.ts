import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  Image,
  JourneyCheckin,
  Milestone,
  Pin
} from '@qoodish/api-contract';
import { buildCheckin, buildJourney } from '../test/journeys.ts';
import {
  INACTIVITY_PAUSE_MS,
  idleSince,
  imageIdsWith,
  imageIdsWithout,
  isEmptyPlan,
  isInactive,
  isRecording,
  lastRecordedAt,
  remainingSpots,
  staleSince,
  withCheckin,
  withDepartures,
  withMilestoneAt,
  withoutCheckin,
  withoutDeparture,
  withReplacedCheckin
} from './journeyState.ts';

function buildPin(id: number): Pin {
  return { id } as Pin;
}

function buildImage(id: number): Image {
  return { id } as Image;
}

const plannedJourney = {
  ...buildJourney([]),
  started_at: null,
  milestones: [{ id: 1, pin_id: 100 } as Milestone]
};

describe('remainingSpots', () => {
  const noDepartures: ReadonlySet<number> = new Set();

  it('holds back pins already checked in until the traveller departs', () => {
    const pins = [buildPin(100), buildPin(200), buildPin(300)];
    const checkins = [buildCheckin(2, '2026-08-01T01:00:00Z')];

    const result = remainingSpots(null, pins, checkins, noDepartures);

    assert.deepEqual(
      result.spots.map((pin) => pin.id),
      [100, 300]
    );
    assert.deepEqual(
      result.lingering.map((pin) => pin.id),
      [200]
    );
  });

  it('offers a checked-in pin again once the traveller has departed from it', () => {
    const pins = [buildPin(100), buildPin(200)];
    const checkins = [buildCheckin(2, '2026-08-01T01:00:00Z')];

    const result = remainingSpots(null, pins, checkins, new Set([200]));

    assert.deepEqual(
      result.spots.map((pin) => pin.id),
      [100, 200]
    );
    assert.deepEqual(result.lingering, []);
  });

  it('reuses the previous result while its inputs are unchanged', () => {
    const pins = [buildPin(100)];
    const checkins = [buildCheckin(1, '2026-08-01T01:00:00Z')];
    const previous = remainingSpots(null, pins, checkins, noDepartures);

    assert.equal(
      remainingSpots(previous, pins, checkins, noDepartures),
      previous
    );
  });

  it('keeps a pin whose check-in was removed until the traveller leaves', () => {
    const pins = [buildPin(100), buildPin(200)];

    const result = remainingSpots(null, pins, [], new Set(), new Set([200]));

    assert.deepEqual(
      result.spots.map((pin) => pin.id),
      [100]
    );
    assert.deepEqual(
      result.lingering.map((pin) => pin.id),
      [200]
    );
    assert.deepEqual(
      remainingSpots(
        result,
        pins,
        [],
        new Set([200]),
        new Set([200])
      ).spots.map((pin) => pin.id),
      [100, 200]
    );
  });

  it('recomputes once a new check-in list arrives', () => {
    const pins = [buildPin(100), buildPin(200)];
    const previous = remainingSpots(null, pins, [], noDepartures);

    const result = remainingSpots(
      previous,
      pins,
      [buildCheckin(1, '2026-08-01T01:00:00Z')],
      noDepartures
    );

    assert.notEqual(result, previous);
    assert.deepEqual(
      result.spots.map((pin) => pin.id),
      [200]
    );
  });

  it('recomputes once a new pin list arrives', () => {
    const checkins: JourneyCheckin[] = [];
    const previous = remainingSpots(
      null,
      [buildPin(100)],
      checkins,
      noDepartures
    );

    const result = remainingSpots(
      previous,
      [buildPin(100), buildPin(200)],
      checkins,
      noDepartures
    );

    assert.deepEqual(
      result.spots.map((pin) => pin.id),
      [100, 200]
    );
  });

  it('recomputes once a new departure set arrives', () => {
    const pins = [buildPin(100)];
    const checkins = [buildCheckin(1, '2026-08-01T01:00:00Z')];
    const previous = remainingSpots(null, pins, checkins, noDepartures);

    const result = remainingSpots(previous, pins, checkins, new Set([100]));

    assert.deepEqual(
      result.spots.map((pin) => pin.id),
      [100]
    );
  });
});

describe('departures', () => {
  it('adds departed pins and keeps the set when none departed', () => {
    const departures: ReadonlySet<number> = new Set([100]);

    assert.deepEqual(
      [...withDepartures(departures, [buildPin(200)])],
      [100, 200]
    );
    assert.equal(withDepartures(departures, []), departures);
  });

  it('drops a pin and keeps the set when the pin is absent', () => {
    const departures: ReadonlySet<number> = new Set([100, 200]);

    assert.deepEqual([...withoutDeparture(departures, 100)], [200]);
    assert.equal(withoutDeparture(departures, 300), departures);
  });
});

describe('isRecording', () => {
  const started = buildJourney([]);

  it('records a started, unfinished, unpaused journey', () => {
    assert.equal(isRecording(true, started, false), true);
  });

  it('does not record without permission to record', () => {
    assert.equal(isRecording(false, started, false), false);
  });

  it('does not record without a journey', () => {
    assert.equal(isRecording(true, null, false), false);
  });

  it('does not record a journey that has not started', () => {
    assert.equal(isRecording(true, plannedJourney, false), false);
  });

  it('does not record a finished journey', () => {
    const finished = { ...started, finished_at: '2026-08-01T05:00:00Z' };

    assert.equal(isRecording(true, finished, false), false);
  });

  it('does not record while paused', () => {
    assert.equal(isRecording(true, started, true), false);
  });
});

describe('isInactive', () => {
  const lastPositionAt = 1_000_000;

  it('stays active until the pause threshold is reached', () => {
    assert.equal(
      isInactive(lastPositionAt, lastPositionAt + INACTIVITY_PAUSE_MS - 1),
      false
    );
  });

  it('turns inactive exactly at the pause threshold', () => {
    assert.equal(
      isInactive(lastPositionAt, lastPositionAt + INACTIVITY_PAUSE_MS),
      true
    );
  });

  it('never pauses a journey that has not received a fix yet', () => {
    assert.equal(isInactive(null, Number.MAX_SAFE_INTEGER), false);
  });
});

describe('isEmptyPlan', () => {
  it('treats an unstarted journey without milestones or checkins as empty', () => {
    assert.equal(isEmptyPlan({ ...plannedJourney, milestones: [] }), true);
  });

  it('keeps an unstarted journey that still has a milestone', () => {
    assert.equal(isEmptyPlan(plannedJourney), false);
  });

  it('keeps an unstarted journey that has a check-in', () => {
    assert.equal(
      isEmptyPlan({
        ...plannedJourney,
        milestones: [],
        checkins: [buildCheckin(1, '2026-08-01T01:00:00Z')]
      }),
      false
    );
  });

  it('keeps a started journey even with nothing in it', () => {
    assert.equal(isEmptyPlan(buildJourney([])), false);
  });
});

describe('withReplacedCheckin', () => {
  it('swaps in the updated check-in and keeps the others in order', () => {
    const first = buildCheckin(1, '2026-08-01T01:00:00Z');
    const second = buildCheckin(2, '2026-08-01T02:00:00Z');
    const journey = buildJourney([first, second]);
    const updated = { ...first, note: 'Sunny' };

    const result = withReplacedCheckin(journey, updated);

    assert.deepEqual(result.checkins, [updated, second]);
    assert.equal(journey.checkins[0], first);
  });

  it('leaves the check-ins untouched when the id is unknown', () => {
    const first = buildCheckin(1, '2026-08-01T01:00:00Z');
    const journey = buildJourney([first]);

    const result = withReplacedCheckin(
      journey,
      buildCheckin(9, '2026-08-01T03:00:00Z')
    );

    assert.deepEqual(result.checkins, [first]);
  });
});

describe('withoutCheckin', () => {
  it('drops only the given check-in', () => {
    const first = buildCheckin(1, '2026-08-01T01:00:00Z');
    const second = buildCheckin(2, '2026-08-01T02:00:00Z');

    const result = withoutCheckin(buildJourney([first, second]), 1);

    assert.deepEqual(result.checkins, [second]);
  });
});

describe('withCheckin', () => {
  it('adds the check-in once, even when it is already there', () => {
    const first = buildCheckin(1, '2026-08-01T01:00:00Z');
    const second = buildCheckin(2, '2026-08-01T02:00:00Z');

    assert.deepEqual(withCheckin(buildJourney([first]), second).checkins, [
      first,
      second
    ]);
    assert.deepEqual(
      withCheckin(buildJourney([first, second]), first).checkins,
      [second, first]
    );
  });
});

describe('withMilestoneAt', () => {
  const milestone = (id: number) => ({ id, pin_id: id * 100 }) as Milestone;

  it('puts the milestone back where it was', () => {
    const journey = {
      ...plannedJourney,
      milestones: [milestone(1), milestone(3)]
    };

    assert.deepEqual(withMilestoneAt(journey, milestone(2), 1).milestones, [
      milestone(1),
      milestone(2),
      milestone(3)
    ]);
  });

  it('appends it when the list has since grown shorter', () => {
    const journey = { ...plannedJourney, milestones: [milestone(1)] };

    assert.deepEqual(withMilestoneAt(journey, milestone(2), 4).milestones, [
      milestone(1),
      milestone(2)
    ]);
  });

  it('does not list a milestone twice', () => {
    const journey = { ...plannedJourney, milestones: [milestone(1)] };

    assert.deepEqual(withMilestoneAt(journey, milestone(1), 0).milestones, [
      milestone(1)
    ]);
  });
});

describe('checkin image ids', () => {
  const images = [buildImage(5), buildImage(6), buildImage(7)];

  it('appends a new image after the existing ones', () => {
    assert.deepEqual(imageIdsWith(images, 8), [5, 6, 7, 8]);
  });

  it('removes one image and keeps the rest in order', () => {
    assert.deepEqual(imageIdsWithout(images, 6), [5, 7]);
  });

  it('keeps every image when the removed id is absent', () => {
    assert.deepEqual(imageIdsWithout(images, 9), [5, 6, 7]);
  });
});

describe('lastRecordedAt', () => {
  it('takes the latest of the start, the trail and the check-ins', () => {
    const journey = {
      ...buildJourney([buildCheckin(1, '2026-08-01T03:00:00Z')]),
      updated_at: '2026-08-01T02:00:00Z'
    };

    assert.equal(lastRecordedAt(journey), '2026-08-01T03:00:00Z');
    assert.equal(
      lastRecordedAt({ ...journey, updated_at: '2026-08-01T04:00:00Z' }),
      '2026-08-01T04:00:00Z'
    );
  });

  it('has nothing for a journey that is not under way', () => {
    const journey = buildJourney([]);

    assert.equal(lastRecordedAt({ ...journey, started_at: null }), null);
    assert.equal(
      lastRecordedAt({ ...journey, finished_at: '2026-08-02T00:00:00Z' }),
      null
    );
  });
});

describe('staleSince', () => {
  const journey = buildJourney([]);
  const startedAt = Date.parse('2026-08-01T00:00:00Z');

  it('turns stale once nothing was recorded for the pause threshold', () => {
    assert.equal(
      staleSince(journey, startedAt + INACTIVITY_PAUSE_MS - 1),
      null
    );
    assert.equal(
      staleSince(journey, startedAt + INACTIVITY_PAUSE_MS),
      '2026-08-01T00:00:00Z'
    );
  });
});

describe('idleSince', () => {
  const storedAt = '2026-08-01T05:00:00Z';

  it('turns idle once the pause threshold has passed since the time', () => {
    const later = Date.parse(storedAt) + INACTIVITY_PAUSE_MS;

    assert.equal(idleSince(storedAt, later - 1), false);
    assert.equal(idleSince(storedAt, later), true);
  });

  it('holds nothing against a time that is missing or not a date', () => {
    assert.equal(idleSince(null, 0), true);
    assert.equal(idleSince('not a date', 0), true);
  });
});
