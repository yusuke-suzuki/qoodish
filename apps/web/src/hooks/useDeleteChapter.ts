'use client';

import { enqueueSnackbar } from 'notistack';
import { deleteChapter, restoreChapter } from '../actions/chapters.ts';
import type { Chapter } from '../lib/chapters.ts';
import { CHAPTER_RESTORABLE_FOR_MS } from '../utils/restorablePeriods.ts';
import { forgetVisitedPage } from '../utils/visitedPages.ts';
import useDictionary from './useDictionary.ts';
import useUndoSnackbar from './useUndoSnackbar.tsx';

export default function useDeleteChapter() {
  const dictionary = useDictionary();
  const showUndo = useUndoSnackbar();

  return async (
    chapter: Chapter,
    onDeleted: () => void,
    onRestored?: () => void
  ) => {
    const target = [chapter.id, chapter.map_id, chapter.author.id] as const;
    const result = await deleteChapter(...target).catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete chapter failed'], {
        variant: 'error'
      });
      return;
    }

    forgetVisitedPage(`/chapters/${chapter.id}`);
    onDeleted();
    showUndo(
      dictionary['delete chapter success'],
      () => restoreChapter(...target),
      onRestored,
      { restorableForMs: CHAPTER_RESTORABLE_FOR_MS }
    );
  };
}
