import { Add } from '@mui/icons-material';
import { Box, Button, Skeleton, Typography } from '@mui/material';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import type { PlaceSelection } from '../../lib/places.ts';
import MapPopup from './MapPopup.tsx';

type Props = {
  disableCreatePin: boolean;
  position: google.maps.LatLngLiteral | null;
  selection: PlaceSelection | null;
  onCreatePinClick: (
    position: google.maps.LatLngLiteral,
    name: string | null
  ) => void;
  onClose: () => void;
};

function PlacePopup({
  disableCreatePin,
  position,
  selection,
  onCreatePinClick,
  onClose
}: Props) {
  const dictionary = useDictionary();

  const [shown, setShown] = useState({ position, selection });

  if (
    position &&
    (position !== shown.position || selection !== shown.selection)
  ) {
    setShown({ position, selection });
  }

  const loading = shown.selection === null;
  const place = shown.selection?.place ?? null;
  const name = shown.selection?.name ?? null;

  const handleCreatePinClick = () => {
    const pinPosition = place?.location?.toJSON() ?? shown.position;

    if (pinPosition) {
      onCreatePinClick(pinPosition, name);
    }

    onClose();
  };

  return (
    <MapPopup
      label={
        loading ? dictionary.loading : (name ?? place?.formattedAddress ?? '')
      }
      position={shown.position}
      loading={loading}
      open={position !== null}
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
              {loading ? <Skeleton /> : name}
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
            {loading ? <Skeleton /> : place?.formattedAddress}
          </Typography>

          <Button
            variant="contained"
            color="secondary"
            fullWidth
            size="small"
            disabled={disableCreatePin || loading}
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
