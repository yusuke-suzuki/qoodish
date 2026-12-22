import { Box, Paper, Stack, useMediaQuery, useTheme } from '@mui/material';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';
import type { PlaceSelection } from '../../lib/places.ts';
import CurrentPositionButton from './CurrentPositionButton.tsx';
import MapControl from './MapControl.tsx';
import PlaceAutocomplete from './PlaceAutocomplete.tsx';
import ResetHeadingButton from './ResetHeadingButton.tsx';

type Props = {
  filter?: ReactNode;
  onPlaceChange: (selection: PlaceSelection) => void;
};

function CustomMapControls({ filter, onPlaceChange }: Props) {
  const { googleMap, loadLibrary } = useGoogleMap();

  const dictionary = useDictionary();

  const theme = useTheme();
  const mdDown = useMediaQuery(theme.breakpoints.down('md'));

  const pacRef = useRef<HTMLInputElement | null>(null);

  const [pacPosition, setPacPosition] =
    useState<google.maps.ControlPosition | null>(null);
  const [buttonPosition, setButtonPosition] =
    useState<google.maps.ControlPosition | null>(null);

  useEffect(() => {
    if (!googleMap || !loadLibrary) {
      return;
    }

    let cancelled = false;

    const initControlPositions = async () => {
      const coreLibrary = await loadLibrary('core');

      if (!coreLibrary) {
        return;
      }

      const { ControlPosition } = coreLibrary;

      if (cancelled) {
        return;
      }

      setPacPosition(
        mdDown ? ControlPosition.TOP_CENTER : ControlPosition.TOP_LEFT
      );
      setButtonPosition(ControlPosition.RIGHT_BOTTOM);
    };

    initControlPositions();

    return () => {
      cancelled = true;
    };
  }, [googleMap, loadLibrary, mdDown]);

  useEffect(() => {
    if (!googleMap) {
      return;
    }

    const handleMapClick = () => {
      if (pacRef.current) {
        pacRef.current.blur();
      }
    };

    const clickListener = googleMap.addListener('click', handleMapClick);

    return () => {
      clickListener.remove();
    };
  }, [googleMap]);

  return (
    <>
      <MapControl controlPosition={pacPosition} fullWidth={mdDown}>
        <Box
          sx={{
            p: 2
          }}
        >
          <Paper>
            <PlaceAutocomplete
              ref={pacRef}
              onChange={onPlaceChange}
              label={dictionary['search places to add']}
            />
          </Paper>
          {filter && <Box sx={{ mt: 1 }}>{filter}</Box>}
        </Box>
      </MapControl>

      <MapControl controlPosition={buttonPosition}>
        {/* The Maps API gives its own controls a 10px margin. */}
        <Stack spacing={2} sx={{ p: '10px' }}>
          <ResetHeadingButton />
          <CurrentPositionButton />
        </Stack>
      </MapControl>
    </>
  );
}

export default CustomMapControls;
