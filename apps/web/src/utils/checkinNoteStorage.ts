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
    knownNotes: [...new Set([...savedNotes, ...sentNotes])]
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

function holdsNote(savedNote: string, note: string): boolean {
  return savedNote.startsWith(note) || savedNote.endsWith(`\n${note}`);
}

export function mergeNotes(
  savedNote: string,
  { note, knownNotes }: UnsavedNote
): string {
  const [readNote, ...earlierNotes] = knownNotes;

  if (savedNote === note || knownNotes.includes(savedNote)) {
    return note;
  }

  if (note === readNote) {
    return savedNote;
  }

  if (!savedNote) {
    return note;
  }

  if (earlierNotes.includes(note) && holdsNote(savedNote, note)) {
    return savedNote;
  }

  const written =
    readNote && note.startsWith(`${readNote}\n`)
      ? note.slice(readNote.length + 1)
      : note;

  return written.trim() ? `${savedNote}\n${written}` : savedNote;
}
