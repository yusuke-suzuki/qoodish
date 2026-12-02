import { Add, MyLocation } from '@mui/icons-material';
import {
  Box,
  Button,
  List,
  ListItem,
  ListItemIcon,
  ListItemText
} from '@mui/material';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import MapPopup from './MapPopup.tsx';

type Props = {
  disableCreatePin: boolean;
  position: google.maps.LatLng | null;
  onCreatePinClick: (position: google.maps.LatLngLiteral) => void;
  onClose: () => void;
};

function PositionPopup({
  disableCreatePin,
  position,
  onCreatePinClick,
  onClose
}: Props) {
  const dictionary = useDictionary();

  const [dismissed, setDismissed] = useState<google.maps.LatLng | null>(null);
  const popupOpen = position !== null && position !== dismissed;

  if (!position && dismissed) {
    setDismissed(null);
  }

  const handleCreatePinClick = () => {
    setDismissed(position);

    if (position) {
      onCreatePinClick(position.toJSON());
    }
  };

  const handleClose = () => {
    setDismissed(position);
    onClose();
  };

  if (!position) {
    return null;
  }

  const coordinates = `${position.lat()}, ${position.lng()}`;

  return (
    <MapPopup
      label={coordinates}
      position={position.toJSON()}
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
          <List>
            <ListItem secondaryAction={closeButton}>
              <ListItemIcon>
                <MyLocation />
              </ListItemIcon>
              <ListItemText secondary={coordinates} />
            </ListItem>
          </List>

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

export default PositionPopup;
