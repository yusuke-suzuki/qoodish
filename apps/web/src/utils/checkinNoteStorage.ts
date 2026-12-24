const KEY_PREFIX = 'qoodish.checkinNote.v1';

export type UnsavedNote = {
  note: string;
  knownNotes: string[];
};

function storageKey(uid: string, checkinId: number): string {
  return `${KEY_PREFIX}:${uid}:${checkinId}`;
}

export function keepUnsavedNote(
  uid: string,
  checkinId: number,
  note: string,
  savedNotes: string[]
): void {
  const previous = loadUnsavedNote(uid, checkinId);
  const sentNotes = previous ? [...previous.knownNotes, previous.note] : [];
  const unsaved: UnsavedNote = {
    note,
    knownNotes: [...new Set([...sentNotes, ...savedNotes])]
  };

  try {
    window.localStorage.setItem(
      storageKey(uid, checkinId),
      JSON.stringify(unsaved)
    );
  } catch (_error) {
    forgetUnsavedNote(uid, checkinId, previous?.note ?? '');
  }
}

export function loadUnsavedNote(
  uid: string,
  checkinId: number
): UnsavedNote | null {
  try {
    const raw = window.localStorage.getItem(storageKey(uid, checkinId));

    return raw ? (JSON.parse(raw) as UnsavedNote) : null;
  } catch (_error) {
    return null;
  }
}

export function forgetUnsavedNote(
  uid: string,
  checkinId: number,
  note: string
): void {
  if (loadUnsavedNote(uid, checkinId)?.note !== note) {
    return;
  }

  try {
    window.localStorage.removeItem(storageKey(uid, checkinId));
  } catch (_error) {}
}
