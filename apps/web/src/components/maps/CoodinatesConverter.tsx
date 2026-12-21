import { Box, Paper } from '@mui/material';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';
import DraggableMarker from './DraggableMarker.tsx';
import MapControl from './MapControl.tsx';
import PlaceAutocomplete from './PlaceAutocomplete.tsx';

type Props = {
  onChange: (
    center: google.maps.LatLngLiteral,
    googlePlaceId: string | null
  ) => void;
  defaultValue?: google.maps.LatLngLiteral | null;
  defaultGooglePlaceId?: string | null;
};

type Choice = {
  center: google.maps.LatLngLiteral;
  googlePlaceId: string | null;
};

function CoodinatesConverter({
  onChange,
  defaultValue,
  defaultGooglePlaceId = null
}: Props) {
  const { googleMap, loadLibrary } = useGoogleMap();

  const dictionary = useDictionary();

  const pacRef = useRef<HTMLInputElement | null>(null);

  const [choice, setChoice] = useState<Choice | null>(
    defaultValue
      ? { center: defaultValue, googlePlaceId: defaultGooglePlaceId }
      : null
  );
  const [defaultPosition, setDefaultPosition] = useState<
    google.maps.LatLngLiteral | google.maps.LatLng | null
  >(defaultValue ?? null);
  const [pacPosition, setPacPosition] =
    useState<google.maps.ControlPosition | null>(null);

  const handlePlaceChange = (place: google.maps.places.Place) => {
    if (!googleMap || !place?.location) {
      return;
    }

    googleMap.setCenter(place.location);

    setDefaultPosition(place.location);
    setChoice({
      center: {
        lat: place.location.lat(),
        lng: place.location.lng()
      },
      googlePlaceId: place.id || null
    });
  };

  useEffect(() => {
    if (!googleMap || !loadLibrary) {
      return;
    }

    let cancelled = false;

    const initControlPosition = async () => {
      const coreLibrary = await loadLibrary('core');

      if (!coreLibrary) {
        return;
      }

      const { ControlPosition } = coreLibrary;

      if (cancelled) {
        return;
      }

      setPacPosition(ControlPosition.TOP_CENTER);
    };

    initControlPosition();

    return () => {
      cancelled = true;
    };
  }, [googleMap, loadLibrary]);

  const notifyChange = useEffectEvent(onChange);

  useEffect(() => {
    if (choice) {
      notifyChange(choice.center, choice.googlePlaceId);
    }
  }, [choice]);

  return (
    <>
      <MapControl controlPosition={pacPosition} fullWidth>
        <Box sx={{ p: 2 }}>
          <Paper>
            <PlaceAutocomplete
              onChange={handlePlaceChange}
              ref={pacRef}
              label={dictionary['search places']}
            />
          </Paper>
        </Box>
      </MapControl>

      {/* The dragged position becomes the default too, so that a map rebuilt
          for a new theme puts the marker back where it was dropped. */}
      <DraggableMarker
        defaultPosition={defaultPosition}
        onLatLngChanged={(latLng) => {
          setDefaultPosition(latLng);
          setChoice({ center: latLng, googlePlaceId: null });
        }}
      />
    </>
  );
}

export default CoodinatesConverter;
