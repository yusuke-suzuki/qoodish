'use client';

import { Reviews } from '@mui/icons-material';
import { Box, Button, Stack } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState, useTransition } from 'react';
import type { NoteItem } from '../../../types/index.ts';
import { fetchMoreTimelineNotes } from '../../actions/notes.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLoadMoreOnVisible from '../../hooks/useLoadMoreOnVisible.ts';
import CreateMapButton from '../common/CreateMapButton.tsx';
import DiscoverButton from '../common/DiscoverButton.tsx';
import LoadingStatus from '../common/LoadingStatus.tsx';
import NoContents from '../common/NoContents.tsx';
import NoteCard from '../common/NoteCard.tsx';
import TimelinePinCardSkeleton from './TimelinePinCardSkeleton.tsx';

type Props = {
  initialNotes: NoteItem[];
  nextCursor: string | null;
};

const skeletonKeys = ['skeleton-1', 'skeleton-2'];

export default function Timeline({ initialNotes, nextCursor }: Props) {
  const dictionary = useDictionary();

  const [notes, setNotes] = useState(initialNotes);
  const [cursor, setCursor] = useState(nextCursor);
  const [isPending, startTransition] = useTransition();

  const loadMore = () => {
    if (!cursor || isPending) return;

    startTransition(async () => {
      try {
        const page = await fetchMoreTimelineNotes(cursor);
        setNotes((prev) => [...prev, ...page.items]);
        setCursor(page.nextCursor);
      } catch {
        enqueueSnackbar(dictionary['load more failed'], { variant: 'error' });
      }
    });
  };

  const canLoadMore = !isPending && !!cursor;
  const loadMoreRef = useLoadMoreOnVisible<HTMLButtonElement>(
    loadMore,
    canLoadMore,
    cursor
  );

  const replaceNote = (edited: NoteItem) => {
    setNotes((prev) =>
      prev.map((note) => (note.id === edited.id ? edited : note))
    );
  };

  const removeNote = (removed: NoteItem) => {
    setNotes((prev) => prev.filter((note) => note.id !== removed.id));
  };

  const restoreNote = (restored: NoteItem) => {
    setNotes((prev) =>
      [...prev, restored].sort(
        (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id
      )
    );
  };

  const removeNotesByAuthor = (authorId: number) => {
    setNotes((prev) => prev.filter((note) => note.author.id !== authorId));
  };

  return (
    <>
      {notes.length < 1 && !isPending && !cursor && (
        <NoContents
          message={dictionary['empty timeline']}
          icon={Reviews}
          action={
            <>
              <DiscoverButton />
              <CreateMapButton />
            </>
          }
        />
      )}

      <LoadingStatus loading={isPending} />

      <Box sx={{ display: 'grid', gap: 3 }} aria-busy={isPending}>
        {notes.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            onEdited={replaceNote}
            onDeleted={removeNote}
            onRestored={restoreNote}
            onMuted={removeNotesByAuthor}
            onBlocked={removeNotesByAuthor}
          />
        ))}

        {isPending &&
          skeletonKeys.map((key) => <TimelinePinCardSkeleton key={key} />)}
      </Box>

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
