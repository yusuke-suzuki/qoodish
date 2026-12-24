import type { JourneyPathPoint } from './journeyTracking.ts';
import { decodePath, encodePath } from './polyline.ts';

const KEY_PREFIX = 'qoodish.journeyTrail.v1';
const SAVED_AT_KEY_PREFIX = 'qoodish.journeyTrailSavedAt.v1';
const KEPT_OPEN_AT_KEY_PREFIX = 'qoodish.journeyKeptOpenAt.v1';

function storageKey(uid: string, journeyId: number): string {
  return `${KEY_PREFIX}:${uid}:${journeyId}`;
}

function savedAtKey(uid: string, journeyId: number): string {
  return `${SAVED_AT_KEY_PREFIX}:${uid}:${journeyId}`;
}

function keptOpenAtKey(uid: string, journeyId: number): string {
  return `${KEPT_OPEN_AT_KEY_PREFIX}:${uid}:${journeyId}`;
}

export function loadTrail(uid: string, journeyId: number): JourneyPathPoint[] {
  try {
    const raw = window.localStorage.getItem(storageKey(uid, journeyId));

    return raw ? (JSON.parse(raw) as JourneyPathPoint[]) : [];
  } catch (_error) {
    return [];
  }
}

export function saveTrail(
  uid: string,
  journeyId: number,
  points: JourneyPathPoint[],
  savedAt: string
): void {
  try {
    window.localStorage.setItem(
      storageKey(uid, journeyId),
      JSON.stringify(points)
    );
    window.localStorage.setItem(savedAtKey(uid, journeyId), savedAt);
  } catch (_error) {}
}

export function loadTrailSavedAt(
  uid: string,
  journeyId: number
): string | null {
  try {
    return window.localStorage.getItem(savedAtKey(uid, journeyId));
  } catch (_error) {
    return null;
  }
}

export function undatedTrail(uid: string, journeyId: number): boolean {
  return (
    loadTrailSavedAt(uid, journeyId) === null &&
    loadTrail(uid, journeyId).length > 0
  );
}

export function saveKeptOpenAt(uid: string, journeyId: number): void {
  try {
    window.localStorage.setItem(
      keptOpenAtKey(uid, journeyId),
      new Date().toISOString()
    );
  } catch (_error) {}
}

export function loadKeptOpenAt(uid: string, journeyId: number): string | null {
  try {
    return window.localStorage.getItem(keptOpenAtKey(uid, journeyId));
  } catch (_error) {
    return null;
  }
}

export function forgetKeptOpenExcept(uid: string, journeyIds: number[]): void {
  try {
    const prefix = `${KEPT_OPEN_AT_KEY_PREFIX}:${uid}:`;
    const kept = new Set(journeyIds.map((id) => `${prefix}${id}`));

    const { localStorage } = window;
    const keys = Array.from({ length: localStorage.length }, (_, index) =>
      localStorage.key(index)
    );

    for (const key of keys) {
      if (key?.startsWith(prefix) && !kept.has(key)) {
        localStorage.removeItem(key);
      }
    }
  } catch (_error) {}
}

export function deleteTrail(uid: string, journeyId: number): void {
  try {
    window.localStorage.removeItem(storageKey(uid, journeyId));
    window.localStorage.removeItem(savedAtKey(uid, journeyId));
    window.localStorage.removeItem(keptOpenAtKey(uid, journeyId));
  } catch (_error) {}
}

export function aheadOfSaved(
  points: JourneyPathPoint[],
  savedPath: string | null
): boolean {
  const saved = savedPath ?? '';
  const encoded = encodePath(points);

  return encoded.length > saved.length && encoded.startsWith(saved);
}

export function restoreTrail(
  uid: string,
  journeyId: number,
  savedPath: string | null
): JourneyPathPoint[] {
  const stored = loadTrail(uid, journeyId);

  return stored.length > 0 && !(savedPath ?? '').startsWith(encodePath(stored))
    ? stored
    : decodePath(savedPath);
}
