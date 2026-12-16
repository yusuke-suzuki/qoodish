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

let shownUndo: { id: SnackbarKey; scope?: string } | undefined;
const endedScopes = new Set<string>();

const LONGEST_TIMEOUT_MS = 2 ** 31 - 1;

export function endUndoScope(scope: string) {
  endedScopes.add(scope);

  if (shownUndo?.scope === scope) {
    closeSnackbar(shownUndo.id);
  }
}

export default function useUndoSnackbar() {
  const dictionary = useDictionary();
  const router = useRouter();
  const undo = useUndo();

  return <T,>(
    message: string,
    restore: Restore<T>,
    onRestored: (restored?: T | null) => void = () => router.refresh(),
    {
      restorableForMs = Number.POSITIVE_INFINITY,
      scope
    }: { restorableForMs?: number; scope?: string } = {}
  ) => {
    let undone = false;
    const restorableUntil = Date.now() + restorableForMs;

    if (shownUndo !== undefined) {
      closeSnackbar(shownUndo.id);
    }

    if (scope !== undefined && endedScopes.has(scope)) {
      shownUndo = undefined;
      enqueueSnackbar(message, { variant: 'success' });
      return;
    }

    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const closeWhenRestorePeriodEnds = (snackbarId: SnackbarKey) => {
      const remaining = restorableUntil - Date.now();

      if (remaining <= 0) {
        closeSnackbar(snackbarId);
        return;
      }

      if (remaining === Number.POSITIVE_INFINITY) {
        return;
      }

      closeTimer = setTimeout(
        () => closeWhenRestorePeriodEnds(snackbarId),
        Math.min(remaining, LONGEST_TIMEOUT_MS)
      );
    };

    const snackbarId = enqueueSnackbar(message, {
      variant: 'success',
      preventDuplicate: false,
      persist: true,
      onClose: () => clearTimeout(closeTimer),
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

              if (Date.now() > restorableUntil) {
                return;
              }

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

    shownUndo = { id: snackbarId, scope };
    closeWhenRestorePeriodEnds(snackbarId);
  };
}
