import { Add } from '@mui/icons-material';
import { Box, Button, Typography } from '@mui/material';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import MapPopup from './MapPopup.tsx';
import type { PlaceSelection } from './PlaceAutocomplete.tsx';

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

  const [dismissed, setDismissed] = useState<PlaceSelection | null>(null);
  const popupOpen = selection !== null && selection !== dismissed;
  const place = selection?.place ?? null;
  const name = selection
    ? (selection.prediction.mainText?.text ?? selection.prediction.text.text)
    : null;

  if (!selection && dismissed) {
    setDismissed(null);
  }

  const handleCreatePinClick = () => {
    setDismissed(selection);

    if (place?.location) {
      onCreatePinClick(place.location.toJSON(), name);
    }
  };

  const handleClose = () => {
    setDismissed(selection);
    onClose();
  };

  return (
    <MapPopup
      label={name ?? ''}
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
