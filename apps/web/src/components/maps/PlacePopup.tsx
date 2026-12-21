import { Add } from '@mui/icons-material';
import { Box, Button, Typography } from '@mui/material';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import MapPopup from './MapPopup.tsx';

type Props = {
  disableCreatePin: boolean;
  place: google.maps.places.Place | null;
  onCreatePinClick: (
    position: google.maps.LatLngLiteral,
    name: string | null,
    googlePlaceId: string | null
  ) => void;
  onClose: () => void;
};

function PlacePopup({
  disableCreatePin,
  place,
  onCreatePinClick,
  onClose
}: Props) {
  const dictionary = useDictionary();

  const [dismissed, setDismissed] = useState<google.maps.places.Place | null>(
    null
  );
  const popupOpen = place !== null && place !== dismissed;

  if (!place && dismissed) {
    setDismissed(null);
  }

  const handleCreatePinClick = () => {
    setDismissed(place);

    if (place?.location) {
      onCreatePinClick(
        place.location.toJSON(),
        place.displayName ?? null,
        place.id || null
      );
    }
  };

  const handleClose = () => {
    setDismissed(place);
    onClose();
  };

  return (
    <MapPopup
      label={place?.displayName ?? ''}
      position={place?.location?.toJSON() ?? null}
      open={popupOpen}
      onClose={handleClose}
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
              {place?.displayName}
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
