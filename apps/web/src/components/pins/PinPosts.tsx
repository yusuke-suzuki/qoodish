import { Box, CardHeader, Divider, Stack } from '@mui/material';
import { useId } from 'react';
import type { Pin, PinRef } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import PinPostItem from './PinPostItem.tsx';

type Props = {
  pin: Pin;
  onChanged: () => void;
  onPinDeleted: () => void;
};

export default function PinPosts({ pin, onChanged, onPinDeleted }: Props) {
  const dictionary = useDictionary();
  const headingId = useId();

  const pinRef: PinRef = {
    id: pin.id,
    name: pin.name,
    latitude: pin.latitude,
    longitude: pin.longitude,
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

      <Stack divider={<Divider variant="middle" />}>
        {pin.posts.map((post) => (
          <PinPostItem
            key={post.id}
            post={{ ...post, pin: pinRef }}
            onChanged={onChanged}
            onDeleted={pin.posts.length === 1 ? onPinDeleted : onChanged}
          />
        ))}
      </Stack>
    </Box>
  );
}
