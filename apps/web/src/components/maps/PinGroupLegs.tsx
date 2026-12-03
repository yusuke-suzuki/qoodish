import { Box } from '@mui/material';
import { useEffect, useState } from 'react';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';
import { spreadFrom } from '../../utils/spreadTransition.ts';
import { MARKER_SIZE } from './constants.ts';
import MarkerView from './MarkerView.tsx';

const DOT_RADIUS = 4;

type Props = {
  position: google.maps.LatLngLiteral;
  offsets: { x: number; y: number }[];
  collapsed?: boolean;
  zIndex?: number;
};

// The lines from the point a group of pins shares to each of its markers once
// they are spread around it, so that they read as pins for the same place.
function PinGroupLegs({ position, offsets, collapsed = false, zIndex }: Props) {
  const { loadLibrary } = useGoogleMap();

  const [latLng, setLatLng] = useState<google.maps.LatLng | null>(null);

  const { lat, lng } = position;

  useEffect(() => {
    if (!loadLibrary) {
      return;
    }

    let cancelled = false;

    const updatePosition = async () => {
      const coreLibrary = await loadLibrary('core');

      if (!coreLibrary || cancelled) {
        return;
      }

      setLatLng(new coreLibrary.LatLng(lat, lng));
    };

    updatePosition();

    return () => {
      cancelled = true;
    };
  }, [loadLibrary, lat, lng]);

  // Markers stand on their position, so the legs join their centers.
  const centerY = -MARKER_SIZE / 2;
  // The marker clips what overflows it, so the drawing gets a box of its own,
  // centered on the shared point and large enough for every leg.
  const reach =
    Math.max(
      MARKER_SIZE / 2,
      ...offsets.map(({ x, y }) => Math.max(Math.abs(x), Math.abs(y + centerY)))
    ) + DOT_RADIUS;

  return (
    <MarkerView
      position={latLng}
      offset={{ x: 0, y: reach }}
      zIndex={zIndex}
      inert
    >
      <Box
        component="svg"
        aria-hidden
        viewBox={`${-reach} ${-reach} ${reach * 2} ${reach * 2}`}
        sx={[
          {
            display: 'block',
            width: reach * 2,
            height: reach * 2,
            color: 'text.primary'
          },
          spreadFrom({ x: 0, y: 0 }, { property: 'opacity', collapsed })
        ]}
      >
        {offsets.map(({ x, y }) => (
          <line
            key={`${x},${y}`}
            x1={0}
            y1={centerY}
            x2={x}
            y2={y + centerY}
            stroke="currentColor"
            strokeOpacity={0.6}
            strokeWidth={2}
          />
        ))}
        <circle cx={0} cy={centerY} r={DOT_RADIUS} fill="currentColor" />
      </Box>
    </MarkerView>
  );
}

export default PinGroupLegs;
