import { Add } from '@mui/icons-material';
import { Box, Button, Typography } from '@mui/material';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import type { PlaceSelection } from '../../lib/places.ts';
import MapPopup from './MapPopup.tsx';

type Props = {
  disableCreatePin: boolean;
  selection: PlaceSelection | null;
  onCreatePinClick: (
    position: google.maps.LatLngLiteral,
    name: string | null
  ) => void;
  onClose: () => void;
};

function PlacePopup({
  disableCreatePin,
  selection,
  onCreatePinClick,
  onClose
}: Props) {
  const dictionary = useDictionary();

  const [shown, setShown] = useState(selection);

  if (selection && selection !== shown) {
    setShown(selection);
  }

  const place = shown?.place ?? null;
  const name = shown?.name ?? null;

  const handleCreatePinClick = () => {
    if (place?.location) {
      onCreatePinClick(place.location.toJSON(), name);
    }

    onClose();
  };

  return (
    <MapPopup
      label={name ?? place?.formattedAddress ?? ''}
      position={place?.location?.toJSON() ?? null}
      open={selection !== null}
      onClose={onClose}
    >
      {(closeButton) => (
        <Box
          sx={{
            width: {
              xs: 272,
              sm: 352
            },
            px: 2,
            pt: 1,
            pb: 2
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
            <Typography variant="h6" gutterBottom sx={{ flexGrow: 1 }}>
              {name}
            </Typography>
            {closeButton}
          </Box>
          <Typography
            variant="body2"
            gutterBottom
            sx={{
              color: 'text.secondary'
            }}
          >
            {place?.formattedAddress}
          </Typography>

          <Button
            variant="contained"
            color="secondary"
            fullWidth
            size="small"
            disabled={disableCreatePin}
            onClick={handleCreatePinClick}
            startIcon={<Add />}
          >
            {dictionary['add to map']}
          </Button>
        </Box>
      )}
    </MapPopup>
  );
}

export default PlacePopup;
