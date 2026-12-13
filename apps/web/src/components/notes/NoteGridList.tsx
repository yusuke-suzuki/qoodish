'use client';

import { Reviews } from '@mui/icons-material';
import type { GuestNoteWithPin } from '../../../types/index.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import PlaceTile from '../common/PlaceTile.tsx';
import TileGrid from '../common/TileGrid.tsx';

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
        <PlaceTile
          href={localePath(`/notes/${note.id}`)}
          images={note.images}
          placeholderIcon={Reviews}
          name={note.pin.name}
          authorName={hideAuthor ? undefined : note.author.name}
          mapName={note.pin.map.name}
        />
      )}
    />
  );
}
