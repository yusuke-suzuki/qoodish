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
import {
  type PopupAlign,
  panIntoView,
  whenLaidOut
} from '../../utils/popupFit.ts';

const ARROW_SIZE = 16;
const VIEW_MARGIN = 16;

type Props = {
  children: (closeButton: ReactNode) => ReactNode;
  label: string;
  position: google.maps.LatLngLiteral | null;
  offset?: number;
  align?: PopupAlign;
  open: boolean;
  onClose: () => void;
};

function BrowserMapPopup({
  children,
  label,
  position,
  offset = 0,
  align = 'fit',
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

  // Closed before it was laid out, the popup never enters, so onExited
  // never clears it; drop it here to cancel its pending pan.
  if (!open && shownPosition && !laidOut) {
    setShownPosition(null);
  }

  const handleLaidOut = useEffectEvent((map: google.maps.Map, key: string) => {
    setLaidOutKey(key);
    panIntoView(map, content, VIEW_MARGIN);
  });

  const centersOnPosition = useEffectEvent(() => align === 'anchor');
  const anchorTransform = useEffectEvent(
    () => `translate(-50%, calc(-100% - ${offset}px))`
  );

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
    let overlay: google.maps.OverlayView | null = null;
    let cancelPan: (() => void) | null = null;
    let idleListener: google.maps.MapsEventListener | null = null;

    const showPopup = async () => {
      const [mapsLibrary, coreLibrary] = await Promise.all([
        loadLibrary('maps'),
        loadLibrary('core')
      ]);

      if (!mapsLibrary || !coreLibrary) {
        return;
      }

      const { OverlayView } = mapsLibrary;
      const { LatLng } = coreLibrary;

      if (cancelled) {
        return;
      }

      const position = new LatLng(shownLat, shownLng);
      const anchor = document.createElement('div');
      anchor.style.position = 'absolute';
      anchor.appendChild(content);

      overlay = new OverlayView();
      const popupOverlay = overlay;

      popupOverlay.onAdd = () => {
        popupOverlay.getPanes()?.floatPane.appendChild(anchor);
      };
      popupOverlay.draw = () => {
        const point = popupOverlay
          .getProjection()
          .fromLatLngToDivPixel(position);

        if (!point) {
          return;
        }

        anchor.style.left = `${point.x}px`;
        anchor.style.top = `${point.y}px`;
        anchor.style.transform = anchorTransform();
      };
      popupOverlay.onRemove = () => {
        anchor.remove();
      };
      popupOverlay.setMap(googleMap);

      const fitWhenLaidOut = () => {
        idleListener?.remove();
        cancelPan = whenLaidOut(content, () =>
          handleLaidOut(googleMap, `${shownLat},${shownLng}`)
        );
      };

      if (centersOnPosition()) {
        idleListener = googleMap.addListener('idle', fitWhenLaidOut);
        googleMap.panTo({ lat: shownLat, lng: shownLng });
      } else {
        fitWhenLaidOut();
      }
    };

    showPopup();

    return () => {
      cancelled = true;
      idleListener?.remove();
      cancelPan?.();
      overlay?.setMap(null);
    };
  }, [googleMap, loadLibrary, content, shownLat, shownLng]);

  useEffect(() => {
    if (!googleMap || !open) {
      return;
    }

    const previouslyFocused = document.activeElement;

    const mapClickListener = googleMap.addListener('click', () =>
      handleClose()
    );

    return () => {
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
    <Box sx={{ pb: `${ARROW_SIZE / Math.SQRT2}px` }}>
      <Grow
        key={shownKey}
        in={open && laidOut}
        timeout={reduceMotion ? 0 : 'auto'}
        style={{
          transformOrigin: `50% calc(100% + ${ARROW_SIZE / Math.SQRT2}px)`
        }}
        onEntering={() =>
          closeButtonRef.current?.focus({ preventScroll: true })
        }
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
            pointerEvents: 'auto'
          }}
        >
          {children(
            <IconButton
              ref={closeButtonRef}
              size="small"
              aria-label={dictionary.close}
              onClick={onClose}
            >
              <Close fontSize="small" />
            </IconButton>
          )}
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
