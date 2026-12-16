import { Reviews } from '@mui/icons-material';
import { Button, Stack } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState, useTransition } from 'react';
import type { NoteItem } from '../../../types/index.ts';
import { fetchMoreMyNotes, fetchMoreUserNotes } from '../../actions/notes.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLoadMoreOnVisible from '../../hooks/useLoadMoreOnVisible.ts';
import LoadingStatus from '../common/LoadingStatus.tsx';
import NoContents from '../common/NoContents.tsx';
import NoteGridList from '../notes/NoteGridList.tsx';

type Props = {
  userId: number;
  initialNotes: NoteItem[];
  nextCursor: string | null;
  isOwnProfile: boolean;
};

export default function UserNotes({
  userId,
  initialNotes,
  nextCursor,
  isOwnProfile
}: Props) {
  const dictionary = useDictionary();

  const [notes, setNotes] = useState(initialNotes);
  const [cursor, setCursor] = useState(nextCursor);
  const [isPending, startTransition] = useTransition();

  const loadMore = () => {
    if (!cursor || isPending) return;

    startTransition(async () => {
      try {
        const page = isOwnProfile
          ? await fetchMoreMyNotes(cursor)
          : await fetchMoreUserNotes(userId, cursor);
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

  return (
    <>
      {notes.length < 1 && !isPending && !cursor && (
        <NoContents
          message={
            isOwnProfile
              ? dictionary['notes will see here']
              : dictionary['no notes yet']
          }
          icon={Reviews}
        />
      )}

      <LoadingStatus loading={isPending} />

      <NoteGridList notes={notes} loading={isPending} hideAuthor />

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
