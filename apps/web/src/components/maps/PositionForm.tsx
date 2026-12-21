import { Done, Edit, PinDrop } from '@mui/icons-material';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import { useEffect, useEffectEvent, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import CoodinatesConverter from './CoodinatesConverter.tsx';
import GoogleMaps from './GoogleMaps.tsx';
import StaticMap from './StaticMap.tsx';

type Props = {
  onChange: (
    position: google.maps.LatLngLiteral,
    googlePlaceId: string | null
  ) => void;
  defaultValue: google.maps.LatLngLiteral | null;
  defaultGooglePlaceId?: string | null;
};

type Choice = {
  position: google.maps.LatLngLiteral;
  googlePlaceId: string | null;
};

type Camera = {
  center: google.maps.LatLngLiteral;
  zoom: number;
};

const PLACE_ZOOM = 15;
const WORLD_CAMERA: Camera = { center: { lat: 0, lng: 0 }, zoom: 2 };

function PositionForm({
  onChange,
  defaultValue,
  defaultGooglePlaceId = null
}: Props) {
  const [editPosition, setEditPosition] = useState<boolean>(false);
  const [draft, setDraft] = useState<Choice | null>(null);
  const [saved, setSaved] = useState<Choice | null>(null);
  const [locating, setLocating] = useState(false);
  const [located, setLocated] = useState<google.maps.LatLngLiteral | null>(
    null
  );

  const position = saved?.position ?? defaultValue;
  const googlePlaceId = saved ? saved.googlePlaceId : defaultGooglePlaceId;
  const markerPosition = position ?? located;
  const camera = markerPosition
    ? { center: markerPosition, zoom: PLACE_ZOOM }
    : WORLD_CAMERA;

  const dictionary = useDictionary();

  const handleSave = () => {
    if (draft) {
      setSaved(draft);
      onChange(draft.position, draft.googlePlaceId);
    }

    setEditPosition(false);
  };

  const openEditor = () => {
    setDraft(null);
    setLocating(false);
    setEditPosition(true);
  };

  const handleChooseClick = () => {
    if (!('geolocation' in navigator)) {
      openEditor();
      return;
    }

    setLocating(true);

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocated({ lat: coords.latitude, lng: coords.longitude });
        openEditor();
      },
      openEditor,
      { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 }
    );
  };

  const notifyChange = useEffectEvent(onChange);
  const defaultLat = defaultValue?.lat;
  const defaultLng = defaultValue?.lng;

  useEffect(() => {
    if (!saved && defaultLat !== undefined && defaultLng !== undefined) {
      notifyChange({ lat: defaultLat, lng: defaultLng }, defaultGooglePlaceId);
    }
  }, [saved, defaultLat, defaultLng, defaultGooglePlaceId]);

  if (editPosition) {
    return (
      <Stack spacing={1}>
        <GoogleMaps
          mapId={process.env.NEXT_PUBLIC_GOOGLE_MAP_ID}
          sx={{
            height: 280,
            width: '100%'
          }}
          mapOptions={{
            zoomControl: false,
            streetViewControl: false,
            scaleControl: false,
            mapTypeControl: false
          }}
          center={camera.center}
          zoom={camera.zoom}
        >
          <CoodinatesConverter
            onChange={(chosen, chosenPlaceId) =>
              setDraft({ position: chosen, googlePlaceId: chosenPlaceId })
            }
            defaultValue={markerPosition}
            defaultGooglePlaceId={position ? googlePlaceId : null}
          />
        </GoogleMaps>

        <Stack direction="row" spacing={1}>
          <Button
            type="button"
            onClick={() => setEditPosition(false)}
            fullWidth
            variant="outlined"
            color="secondary"
            size="small"
          >
            {dictionary.cancel}
          </Button>
          <Button
            type="button"
            startIcon={<Done />}
            onClick={handleSave}
            fullWidth
            variant="contained"
            color="success"
            disabled={!draft}
            size="small"
          >
            {dictionary.save}
          </Button>
        </Stack>
      </Stack>
    );
  }

  if (!position) {
    return (
      <Stack
        spacing={1}
        sx={{
          alignItems: 'center',
          justifyContent: 'center',
          height: 160,
          p: 2,
          textAlign: 'center',
          borderRadius: 1,
          border: '1px dashed',
          borderColor: 'divider'
        }}
      >
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary'
          }}
        >
          {dictionary['choose position hint']}
        </Typography>
        <Button
          type="button"
          variant="outlined"
          color="secondary"
          startIcon={<PinDrop />}
          loading={locating}
          loadingPosition="start"
          onClick={handleChooseClick}
        >
          {dictionary['choose position']}
        </Button>
      </Stack>
    );
  }

  return (
    <Box sx={{ position: 'relative' }}>
      <StaticMap
        position={position}
        googlePlaceId={googlePlaceId}
        width={552}
        height={280}
      />

      <Box
        sx={{
          position: 'absolute',
          zIndex: 1,
          bottom: 1,
          p: 2,
          width: '100%',
          display: 'flex',
          justifyContent: 'center'
        }}
      >
        <Chip
          label={dictionary['edit position']}
          color="secondary"
          icon={<Edit fontSize="small" />}
          onClick={openEditor}
        />
      </Box>
    </Box>
  );
}

export default PositionForm;
