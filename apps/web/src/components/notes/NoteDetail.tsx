'use client';

import { useRouter } from 'next/navigation';
import type { NoteItem } from '../../../types/index.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import NoteCard from '../common/NoteCard.tsx';

type Props = {
  note: NoteItem;
};

export default function NoteDetail({ note }: Props) {
  const localePath = useLocalePath();
  const router = useRouter();

  return (
    <NoteCard
      note={note}
      detail
      onEdited={router.refresh}
      onDeleted={() =>
        router.replace(
          localePath(`/maps/${note.pin.map.id}/pins/${note.pin.id}`)
        )
      }
    />
  );
}
