import type { Arrival } from './automaticCheckins.ts';

const KEY_PREFIX = 'qoodish.checkinArrivals.v1';

function storageKey(uid: string, journeyId: number): string {
  return `${KEY_PREFIX}:${uid}:${journeyId}`;
}

function saveArrivals(
  uid: string,
  journeyId: number,
  arrivals: Map<number, Arrival>
): void {
  try {
    const key = storageKey(uid, journeyId);

    if (arrivals.size > 0) {
      window.localStorage.setItem(key, JSON.stringify([...arrivals]));
    } else {
      window.localStorage.removeItem(key);
    }
  } catch (_error) {}
}

export function loadArrivals(
  uid: string,
  journeyId: number
): Map<number, Arrival> {
  try {
    const raw = window.localStorage.getItem(storageKey(uid, journeyId));

    return new Map(raw ? (JSON.parse(raw) as [number, Arrival][]) : []);
  } catch (_error) {
    return new Map();
  }
}

export function keepArrival(
  uid: string,
  journeyId: number,
  pinId: number,
  arrival: Arrival
): void {
  saveArrivals(
    uid,
    journeyId,
    loadArrivals(uid, journeyId).set(pinId, arrival)
  );
}

export function forgetArrival(
  uid: string,
  journeyId: number,
  pinId: number,
  { requestKey }: Arrival
): void {
  const arrivals = loadArrivals(uid, journeyId);

  if (arrivals.get(pinId)?.requestKey !== requestKey) {
    return;
  }

  arrivals.delete(pinId);
  saveArrivals(uid, journeyId, arrivals);
}
