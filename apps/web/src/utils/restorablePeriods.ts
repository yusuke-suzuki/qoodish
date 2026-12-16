const DAY_MS = 24 * 60 * 60 * 1000;

export const MAP_RESTORABLE_FOR_MS = 30 * DAY_MS;
export const PIN_RESTORABLE_FOR_MS = 30 * DAY_MS;
export const NOTE_RESTORABLE_FOR_MS = 30 * DAY_MS;
export const CHAPTER_RESTORABLE_FOR_MS = 30 * DAY_MS;
export const JOURNEY_RESTORABLE_FOR_MS = 30 * DAY_MS;
export const MILESTONE_RESTORABLE_FOR_MS = DAY_MS;
export const CHECKIN_RESTORABLE_FOR_MS = DAY_MS;
export const COMMENT_RESTORABLE_FOR_MS = DAY_MS;
export const TAG_RESTORABLE_FOR_MS = DAY_MS;

export function restorableUntil(restorableForMs: number): number {
  return Date.now() + restorableForMs;
}
