'use client';

import { enqueueSnackbar } from 'notistack';
import type { Pin } from '../../types/index.ts';
import { deletePin, restorePin } from '../actions/pins.ts';
import { PIN_RESTORABLE_FOR_MS } from '../utils/restorablePeriods.ts';
import useDictionary from './useDictionary.ts';
import useUndoSnackbar from './useUndoSnackbar.tsx';

export default function useDeletePin() {
  const dictionary = useDictionary();
  const showUndo = useUndoSnackbar();

  return async (pin: Pin, onDeleted: (pin: Pin) => void) => {
    const authorIds = [
      pin.author.id,
      ...pin.notes.map((note) => note.author.id)
    ];
    const target = [pin.id, pin.map.id, authorIds] as const;
    const result = await deletePin(...target).catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete pin failed'], {
        variant: 'error'
      });
      return false;
    }

    onDeleted(pin);
    showUndo(
      dictionary['delete pin success'],
      () => restorePin(...target),
      undefined,
      { restorableForMs: PIN_RESTORABLE_FOR_MS }
    );
    return true;
  };
}
