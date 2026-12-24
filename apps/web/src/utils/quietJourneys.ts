import type { Journey } from '@qoodish/api-contract';
import { idleSince } from './journeyState.ts';
import {
  loadKeptOpenAt,
  loadTrailSavedAt,
  undatedTrail
} from './journeyTrailStorage.ts';
import { splitLocalePath } from './locales.ts';

export type StoredJourneyTimes = {
  trailSavedAt: string | null;
  keptOpenAt: string | null;
  undated: boolean;
};

export type QuietJourney = {
  journey: Journey;
  since: string | null;
};

export type OpenJourney = {
  journey: Journey;
  quietSince: string | null;
};

export function quietJourney(
  journey: Journey,
  quietSince: string | null,
  now: number,
  { trailSavedAt, keptOpenAt, undated }: StoredJourneyTimes
): QuietJourney | null {
  if (
    quietSince === null ||
    !idleSince(trailSavedAt, now) ||
    !idleSince(keptOpenAt, now)
  ) {
    return null;
  }

  return { journey, since: undated ? null : quietSince };
}

export function quietJourneys(
  open: OpenJourney[],
  now: number,
  stored: (journeyId: number) => StoredJourneyTimes
): QuietJourney[] {
  return open
    .flatMap(({ journey, quietSince }) => {
      const asked = quietJourney(journey, quietSince, now, stored(journey.id));

      return asked && quietSince
        ? [{ asked, quietAt: Date.parse(quietSince) }]
        : [];
    })
    .toSorted((a, b) => a.quietAt - b.quietAt)
    .map(({ asked }) => asked);
}

export function storedJourneyTimes(
  uid: string,
  journeyId: number
): StoredJourneyTimes {
  return {
    trailSavedAt: loadTrailSavedAt(uid, journeyId),
    keptOpenAt: loadKeptOpenAt(uid, journeyId),
    undated: undatedTrail(uid, journeyId)
  };
}

const QUIET_SCREENS = ['/login', '/terms', '/privacy'];

function within(pathname: string, prefix: string): boolean {
  const { path } = splitLocalePath(pathname);

  return path === prefix || path.startsWith(`${prefix}/`);
}

export function onJourneyScreen(pathname: string, journey: Journey): boolean {
  return (
    within(pathname, `/journeys/${journey.id}`) ||
    (journey.map_id !== null && within(pathname, `/maps/${journey.map_id}`))
  );
}

export function askableOn(pathname: string, journey: Journey): boolean {
  return !(
    QUIET_SCREENS.some((screen) => within(pathname, screen)) ||
    onJourneyScreen(pathname, journey)
  );
}
