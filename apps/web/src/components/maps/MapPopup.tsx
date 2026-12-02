import { Close } from '@mui/icons-material';
import { Box, IconButton, Paper } from '@mui/material';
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

  const lat = position?.lat;
  const lng = position?.lng;

  useEffect(() => {
    if (
      !googleMap ||
      !loadLibrary ||
      lat === undefined ||
      lng === undefined ||
      !open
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
        position: { lat, lng },
        content,
        zIndex: Number.MAX_SAFE_INTEGER
      });

      cancelPan = whenLaidOut(content, () =>
        panIntoView(googleMap, content, VIEW_MARGIN)
      );
    };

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

    showPopup();

    return () => {
      cancelled = true;
      cancelPan?.();
      focusWhenShown.disconnect();
      mapClickListener.remove();

      if (
        content.contains(document.activeElement) &&
        previouslyFocused instanceof HTMLElement
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }

      if (marker) {
        marker.map = null;
      }
    };
  }, [googleMap, loadLibrary, content, lat, lng, open]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      onClose();
    }
  };

  return createPortal(
    <Box sx={{ pb: `${ARROW_SIZE / Math.SQRT2 + offset}px` }}>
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
