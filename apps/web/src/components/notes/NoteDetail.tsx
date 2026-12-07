'use client';

import { KeyboardArrowLeft } from '@mui/icons-material';
import { Box, Button } from '@mui/material';
import { useRouter } from 'next/navigation';
import type { NoteItem } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import Link from '../common/Link.tsx';
import NoteCard from '../common/NoteCard.tsx';

type Props = {
  note: NoteItem;
};

export default function NoteDetail({ note }: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();

  const pinPath = localePath(`/maps/${note.pin.map.id}/pins/${note.pin.id}`);

  return (
    <>
      <NoteCard
        note={note}
        detail
        onEdited={router.refresh}
        onDeleted={() => router.replace(pinPath)}
      />

      <Box sx={{ mt: 2 }}>
        <Button
          color="secondary"
          startIcon={<KeyboardArrowLeft />}
          LinkComponent={Link}
          href={pinPath}
        >
          {dictionary['back to map']}
        </Button>
      </Box>
    </>
  );
}
