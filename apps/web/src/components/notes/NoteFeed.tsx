'use client';

import { Reviews } from '@mui/icons-material';
import { Button, Stack } from '@mui/material';
import { useParams } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useState, useTransition } from 'react';
import type { GuestNoteWithPin } from '../../../types/index.ts';
import { fetchMoreNoteFeed } from '../../actions/notes.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLoadMoreOnVisible from '../../hooks/useLoadMoreOnVisible.ts';
import LoadingStatus from '../common/LoadingStatus.tsx';
import NoContents from '../common/NoContents.tsx';
import NoteGridList from './NoteGridList.tsx';

type Props = {
  initialNotes: GuestNoteWithPin[];
  nextCursor: string | null;
};

export default function NoteFeed({ initialNotes, nextCursor }: Props) {
  const dictionary = useDictionary();
  const { lang } = useParams<{ lang: string }>();

  const [notes, setNotes] = useState(initialNotes);
  const [cursor, setCursor] = useState(nextCursor);
  const [isPending, startTransition] = useTransition();

  const loadMore = () => {
    if (!cursor || isPending) {
      return;
    }

    startTransition(async () => {
      try {
        const page = await fetchMoreNoteFeed(lang, cursor);
        setNotes((prev) => [...prev, ...page.items]);
        setCursor(page.nextCursor);
      } catch {
        enqueueSnackbar(dictionary['load more failed'], { variant: 'error' });
      }
    });
  };

  const canLoadMore = !isPending && !!cursor && notes.length > 0;
  const loadMoreRef = useLoadMoreOnVisible<HTMLButtonElement>(
    loadMore,
    canLoadMore,
    cursor
  );

  if (notes.length < 1) {
    return <NoContents icon={Reviews} message={dictionary['no notes yet']} />;
  }

  return (
    <>
      <LoadingStatus loading={isPending} />

      <NoteGridList notes={notes} loading={isPending} />

      <Stack
        sx={{
          alignItems: 'center',
          mt: 2
        }}
      >
        {canLoadMore && (
          <Button ref={loadMoreRef} onClick={loadMore} color="secondary">
            {dictionary['load more']}
          </Button>
        )}
      </Stack>
    </>
  );
}
