'use client';

import type { Pin } from '@qoodish/api-contract';
import { enqueueSnackbar } from 'notistack';
import { deleteNote, restoreNote } from '../actions/notes.ts';
import type { NoteItem } from '../lib/notes.ts';
import { NOTE_RESTORABLE_FOR_MS } from '../utils/restorablePeriods.ts';
import useDictionary from './useDictionary.ts';
import useUndoSnackbar from './useUndoSnackbar.tsx';

export default function useDeleteNote() {
  const dictionary = useDictionary();
  const showUndo = useUndoSnackbar();

  return async (
    note: NoteItem,
    onDeleted: () => void,
    onRestored?: (pin?: Pin | null) => void
  ) => {
    const target = [
      note.pin.id,
      note.id,
      note.pin.map.id,
      note.author.id
    ] as const;
    const result = await deleteNote(...target).catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete note failed'], {
        variant: 'error'
      });
      return;
    }

    onDeleted();
    showUndo(
      dictionary['delete note success'],
      () => restoreNote(...target),
      onRestored,
      { restorableForMs: NOTE_RESTORABLE_FOR_MS }
    );
  };
}
