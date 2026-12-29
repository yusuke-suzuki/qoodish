import { Box } from '@mui/material';
import type { Pin } from '@qoodish/api-contract';
import type { PopupAlign } from '../../utils/popupFit.ts';
import { MARKER_HEIGHT } from './constants.ts';
import MapPopup from './MapPopup.tsx';
import { PinDetailsSlot } from './PinDetails.tsx';

type Props = {
  currentPin: Pin | null;
  // Where the pin's marker is drawn when it is spread: moved by `offset`
  // screen pixels from its group's `origin`.
  markerPlacement?: {
    origin: google.maps.LatLngLiteral;
    offset: { x: number; y: number };
  };
  details: HTMLElement;
  open: boolean;
  align: PopupAlign;
  onClose: () => void;
};

function PinPopup({
  currentPin,
  markerPlacement,
  details,
  open,
  align,
  onClose
}: Props) {
  const pin = currentPin;

  return (
    <MapPopup
      label={pin?.name ?? ''}
      position={
        markerPlacement?.origin ??
        (pin ? { lat: pin.latitude, lng: pin.longitude } : null)
      }
      offset={{
        x: markerPlacement?.offset.x ?? 0,
        y: (markerPlacement?.offset.y ?? 0) - MARKER_HEIGHT
      }}
      align={align}
      open={open}
      onClose={onClose}
    >
      {() => (
        <Box
          sx={{
            width: 360,
            maxHeight: '60dvh',
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <PinDetailsSlot container={details} />
        </Box>
      )}
    </MapPopup>
  );
}

export default PinPopup;
