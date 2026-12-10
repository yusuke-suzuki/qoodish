import { Box } from '@mui/material';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import type { PopupAlign } from '../../utils/popupFit.ts';
import { MARKER_SIZE } from './constants.ts';
import MapPopup from './MapPopup.tsx';
import PinDetails from './PinDetails.tsx';

type Props = {
  currentPin: Pin | null;
  // Where the pin's marker is drawn when it is spread: moved by `offset`
  // screen pixels from its group's `origin`.
  markerPlacement?: {
    origin: google.maps.LatLngLiteral;
    offset: { x: number; y: number };
  };
  map: AppMap | null;
  pinProperties: PinProperty[];
  open: boolean;
  align: PopupAlign;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: (pin: Pin) => void;
};

function PinPopup({
  currentPin,
  markerPlacement,
  map,
  pinProperties,
  open,
  align,
  onClose,
  onSaved,
  onDeleted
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
        y: (markerPlacement?.offset.y ?? 0) - MARKER_SIZE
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
          <PinDetails
            layout="popup"
            currentPin={pin}
            open={open}
            map={map}
            pinProperties={pinProperties}
            onClose={onClose}
            onSaved={onSaved}
            onDeleted={onDeleted}
          />
        </Box>
      )}
    </MapPopup>
  );
}

export default PinPopup;
