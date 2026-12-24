import type {
  Image,
  Journey,
  JourneyCheckin,
  Milestone,
  Pin
} from '@qoodish/api-contract';

const NONE_DISMISSED: ReadonlySet<number> = new Set();

export const INACTIVITY_PAUSE_MS = 8 * 60 * 60 * 1000;

export type RemainingSpots = {
  pins: Pin[];
  checkins: JourneyCheckin[];
  departures: ReadonlySet<number>;
  dismissed: ReadonlySet<number>;
  spots: Pin[];
  lingering: Pin[];
};

export function remainingSpots(
  previous: RemainingSpots | null,
  pins: Pin[],
  checkins: JourneyCheckin[],
  departures: ReadonlySet<number>,
  dismissed: ReadonlySet<number> = NONE_DISMISSED
): RemainingSpots {
  if (
    previous &&
    previous.pins === pins &&
    previous.checkins === checkins &&
    previous.departures === departures &&
    previous.dismissed === dismissed
  ) {
    return previous;
  }

  const visitedIds = new Set<number | null>([
    ...checkins.map((checkin) => checkin.pin_id),
    ...dismissed
  ]);
  const spots: Pin[] = [];
  const lingering: Pin[] = [];

  for (const pin of pins) {
    if (!visitedIds.has(pin.id) || departures.has(pin.id)) {
      spots.push(pin);
    } else {
      lingering.push(pin);
    }
  }

  return { pins, checkins, departures, dismissed, spots, lingering };
}

export function withDepartures(
  departures: ReadonlySet<number>,
  pins: Pin[]
): ReadonlySet<number> {
  return pins.length > 0
    ? new Set([...departures, ...pins.map((pin) => pin.id)])
    : departures;
}

export function withoutDeparture(
  departures: ReadonlySet<number>,
  pinId: number
): ReadonlySet<number> {
  if (!departures.has(pinId)) {
    return departures;
  }

  const next = new Set(departures);
  next.delete(pinId);

  return next;
}

export function isRecording(
  canRecord: boolean,
  journey: Journey | null,
  paused: boolean
): boolean {
  return Boolean(
    canRecord && journey?.started_at && !journey.finished_at && !paused
  );
}

export function isInactive(
  lastPositionAt: number | null,
  now: number
): boolean {
  if (!lastPositionAt) return false;

  return now - lastPositionAt >= INACTIVITY_PAUSE_MS;
}

export function lastRecordedAt(journey: Journey): string | null {
  if (!journey.started_at || journey.finished_at) {
    return null;
  }

  return [
    journey.started_at,
    journey.updated_at,
    ...journey.checkins.map((checkin) => checkin.checked_in_at)
  ].reduce((latest, time) =>
    Date.parse(time) > Date.parse(latest) ? time : latest
  );
}

export function staleSince(journey: Journey, now: number): string | null {
  const last = lastRecordedAt(journey);

  return last && idleSince(last, now) ? last : null;
}

export function idleSince(time: string | null, now: number): boolean {
  const at = time ? Date.parse(time) : Number.NaN;

  return !Number.isFinite(at) || now - at >= INACTIVITY_PAUSE_MS;
}

export function isEmptyPlan(journey: Journey): boolean {
  return (
    !journey.started_at &&
    journey.milestones.length < 1 &&
    journey.checkins.length < 1
  );
}

export function withReplacedCheckin(
  journey: Journey,
  next: JourneyCheckin
): Journey {
  return {
    ...journey,
    checkins: journey.checkins.map((checkin) =>
      checkin.id === next.id ? next : checkin
    )
  };
}

export function withCheckin(
  journey: Journey,
  checkin: JourneyCheckin
): Journey {
  const rest = withoutCheckin(journey, checkin.id);

  return { ...rest, checkins: [...rest.checkins, checkin] };
}

export function withMilestoneAt(
  journey: Journey,
  milestone: Milestone,
  index: number
): Journey {
  const milestones = journey.milestones.filter(
    (existing) => existing.id !== milestone.id
  );

  return {
    ...journey,
    milestones: milestones.toSpliced(index, 0, milestone)
  };
}

export function withoutCheckin(journey: Journey, checkinId: number): Journey {
  return {
    ...journey,
    checkins: journey.checkins.filter((checkin) => checkin.id !== checkinId)
  };
}

export function imageIdsWith(images: Image[], imageId: number): number[] {
  return [...images.map((image) => image.id), imageId];
}

export function imageIdsWithout(images: Image[], imageId: number): number[] {
  return images
    .filter((image) => image.id !== imageId)
    .map((image) => image.id);
}
