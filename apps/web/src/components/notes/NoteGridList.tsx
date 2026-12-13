'use client';

import type { GuestNoteWithPin } from '../../../types/index.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import TileGrid from '../common/TileGrid.tsx';
import NoteTile from './NoteTile.tsx';

type Props = {
  notes: GuestNoteWithPin[];
  loading?: boolean;
  hideAuthor?: boolean;
};

export default function NoteGridList({ notes, loading, hideAuthor }: Props) {
  const localePath = useLocalePath();

  return (
    <TileGrid
      items={notes}
      itemKey={(note) => note.id}
      loading={loading}
      renderItem={(note) => (
        <NoteTile
          href={localePath(`/notes/${note.id}`)}
          images={note.images}
          name={note.pin.name}
          authorName={hideAuthor ? undefined : note.author.name}
          mapName={note.pin.map.name}
        />
      )}
    />
  );
}
