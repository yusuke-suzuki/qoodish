import { Reviews } from '@mui/icons-material';
import { Box, CardHeader, Divider, Stack } from '@mui/material';
import { useId } from 'react';
import type { Pin, PinRef } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import NoContents from '../common/NoContents.tsx';
import PinNoteItem from './PinNoteItem.tsx';

type Props = {
  pin: Pin;
  onChanged: () => void;
};

export default function PinNotes({ pin, onChanged }: Props) {
  const dictionary = useDictionary();
  const headingId = useId();

  const pinRef: PinRef = {
    id: pin.id,
    name: pin.name,
    latitude: pin.latitude,
    longitude: pin.longitude,
    google_place_id: pin.google_place_id,
    property_option_ids: pin.property_option_ids,
    map: pin.map
  };

  return (
    <Box component="section" aria-labelledby={headingId}>
      <CardHeader
        title={dictionary.notes}
        slotProps={{
          title: { id: headingId, variant: 'subtitle1', component: 'h3' }
        }}
        sx={{ pb: 0 }}
      />

      {pin.notes.length > 0 ? (
        <Stack divider={<Divider variant="middle" />}>
          {pin.notes.map((note) => (
            <PinNoteItem
              key={note.id}
              note={{ ...note, pin: pinRef }}
              onChanged={onChanged}
            />
          ))}
        </Stack>
      ) : (
        <NoContents icon={Reviews} message={dictionary['no notes yet']} />
      )}
    </Box>
  );
}
