import { Close } from '@mui/icons-material';
import { Box, Grow, IconButton, Paper, useMediaQuery } from '@mui/material';
import {
  type KeyboardEvent,
  type ReactNode,
  Suspense,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react';
import { browser, createPortal } from 'react-dom';
import useDictionary from '../../hooks/useDictionary.ts';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';
import { panIntoView, whenLaidOut } from '../../utils/popupFit.ts';

const ARROW_SIZE = 16;
const VIEW_MARGIN = 16;

type Props = {
  children: ReactNode;
  label: string;
  position: google.maps.LatLngLiteral | null;
  offset?: number;
  open: boolean;
  onClose: () => void;
};

function BrowserMapPopup({
  children,
  label,
  position,
  offset = 0,
  open,
  onClose
}: Props) {
  use(browser());

  const dictionary = useDictionary();
  const { googleMap, loadLibrary } = useGoogleMap();

  const [content] = useState(() => {
    const element = document.createElement('div');
    element.style.cursor = 'auto';
    element.style.pointerEvents = 'none';

    return element;
  });
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const keepContextMenu = (event: MouseEvent) => event.stopPropagation();

    content.addEventListener('contextmenu', keepContextMenu);

    return () => content.removeEventListener('contextmenu', keepContextMenu);
  }, [content]);

  const handleClose = useEffectEvent(() => onClose());

  useEffect(() => {
    if (!loadLibrary) {
      return;
    }

    let cancelled = false;

    const isolateFromMap = async () => {
      const mapsLibrary = await loadLibrary('maps');

      if (!mapsLibrary) {
        return;
      }

      const { OverlayView } = mapsLibrary;

      if (cancelled) {
        return;
      }

      OverlayView.preventMapHitsAndGesturesFrom(content);
    };

    isolateFromMap();

    return () => {
      cancelled = true;
    };
  }, [loadLibrary, content]);

  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');

  const [shownPosition, setShownPosition] =
    useState<google.maps.LatLngLiteral | null>(null);

  if (
    open &&
    position &&
    (shownPosition?.lat !== position.lat || shownPosition?.lng !== position.lng)
  ) {
    setShownPosition({ lat: position.lat, lng: position.lng });
  }

  const shownLat = shownPosition?.lat;
  const shownLng = shownPosition?.lng;
  const shownKey = shownPosition ? `${shownLat},${shownLng}` : null;

  const [laidOutKey, setLaidOutKey] = useState<string | null>(null);
  const laidOut = shownKey !== null && laidOutKey === shownKey;

  useEffect(() => {
    if (
      !googleMap ||
      !loadLibrary ||
      shownLat === undefined ||
      shownLng === undefined
    ) {
      return;
    }

    let cancelled = false;
    let marker: google.maps.marker.AdvancedMarkerElement | null = null;
    let cancelPan: (() => void) | null = null;

    const showPopup = async () => {
      const markerLibrary = await loadLibrary('marker');

      if (!markerLibrary) {
        return;
      }

      const { AdvancedMarkerElement } = markerLibrary;

      if (cancelled) {
        return;
      }

      marker = new AdvancedMarkerElement({
        map: googleMap,
        position: { lat: shownLat, lng: shownLng },
        content,
        zIndex: Number.MAX_SAFE_INTEGER
      });

      cancelPan = whenLaidOut(content, () => {
        setLaidOutKey(`${shownLat},${shownLng}`);
        panIntoView(googleMap, content, VIEW_MARGIN);
      });
    };

    showPopup();

    return () => {
      cancelled = true;
      cancelPan?.();

      if (marker) {
        marker.map = null;
      }
    };
  }, [googleMap, loadLibrary, content, shownLat, shownLng]);

  useEffect(() => {
    if (!googleMap || !open) {
      return;
    }

    const previouslyFocused = document.activeElement;

    const focusWhenShown = new IntersectionObserver(([entry], observer) => {
      if (entry?.isIntersecting) {
        closeButtonRef.current?.focus({ preventScroll: true });
        observer.disconnect();
      }
    });
    focusWhenShown.observe(content);

    const mapClickListener = googleMap.addListener('click', () =>
      handleClose()
    );

    return () => {
      focusWhenShown.disconnect();
      mapClickListener.remove();

      if (
        content.contains(document.activeElement) &&
        previouslyFocused instanceof HTMLElement
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [googleMap, content, open]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      onClose();
    }
  };

  return createPortal(
    <Box sx={{ pb: `${ARROW_SIZE / Math.SQRT2 + offset}px` }}>
      <Grow
        key={shownKey}
        in={open && laidOut}
        timeout={reduceMotion ? 0 : 'auto'}
        style={{
          transformOrigin: `50% calc(100% + ${ARROW_SIZE / Math.SQRT2}px)`
        }}
        onExited={() => {
          setShownPosition(null);
          setLaidOutKey(null);
        }}
      >
        <Paper
          role="dialog"
          aria-label={label}
          elevation={3}
          onKeyDown={handleKeyDown}
          sx={{
            position: 'relative',
            px: 2,
            pt: 1,
            pb: 2,
            pointerEvents: 'auto'
          }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mr: -1 }}>
            <IconButton
              ref={closeButtonRef}
              size="small"
              aria-label={dictionary.close}
              onClick={onClose}
            >
              <Close fontSize="small" />
            </IconButton>
          </Box>
          {children}
          <Box
            sx={{
              position: 'absolute',
              left: '50%',
              bottom: -ARROW_SIZE / 2,
              width: ARROW_SIZE,
              height: ARROW_SIZE,
              transform: 'translateX(-50%) rotate(45deg)',
              backgroundColor: 'inherit',
              backgroundImage: 'inherit'
            }}
          />
        </Paper>
      </Grow>
    </Box>,
    content
  );
}

function MapPopup(props: Props) {
  return (
    <Suspense fallback={null}>
      <BrowserMapPopup {...props} />
    </Suspense>
  );
}

export default MapPopup;
