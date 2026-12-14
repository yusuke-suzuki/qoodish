'use client';

import { Button } from '@mui/material';
import { useRouter } from 'next/navigation';
import { closeSnackbar, enqueueSnackbar, type SnackbarKey } from 'notistack';
import useDictionary from './useDictionary.ts';

export type Restore<T> = () => Promise<{
  success: boolean;
  error?: string;
  data?: T | null;
}>;

export function useUndo() {
  const dictionary = useDictionary();
  const router = useRouter();

  return async <T,>(
    restore: Restore<T>,
    onRestored: (restored?: T | null) => void = () => router.refresh()
  ) => {
    const result = await restore().catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['restore failed'], {
        variant: 'error'
      });
      return;
    }

    enqueueSnackbar(dictionary['restore success'], { variant: 'success' });
    onRestored(result.data);
  };
}

let shownUndo: SnackbarKey | undefined;

export default function useUndoSnackbar() {
  const dictionary = useDictionary();
  const router = useRouter();
  const undo = useUndo();

  return <T,>(
    message: string,
    restore: Restore<T>,
    onRestored: (restored?: T | null) => void = () => router.refresh()
  ) => {
    let undone = false;

    if (shownUndo !== undefined) {
      closeSnackbar(shownUndo);
    }

    shownUndo = enqueueSnackbar(message, {
      variant: 'success',
      preventDuplicate: false,
      persist: true,
      action: (snackbarId) => (
        <>
          <Button
            color="inherit"
            onClick={() => {
              closeSnackbar(snackbarId);

              if (undone) {
                return;
              }

              undone = true;
              undo(restore, onRestored);
            }}
          >
            {dictionary.undo}
          </Button>
          <Button color="inherit" onClick={() => closeSnackbar(snackbarId)}>
            {dictionary.close}
          </Button>
        </>
      )
    });
  };
}
