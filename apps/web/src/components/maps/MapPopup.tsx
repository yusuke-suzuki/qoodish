import { Close } from '@mui/icons-material';
import { Box, Grow, IconButton, Paper } from '@mui/material';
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

function fitIntoView(map: google.maps.Map, popup: HTMLElement) {
  panIntoView(
    map,
    popup,
    VIEW_MARGIN,
    map.controls.flatMap((controls) => controls.getArray())
  );
}

// panBy adds to a pan still under way, while the popup is measured where it
// has got to so far.
function stopPan(map: google.maps.Map) {
  const center = map.getCenter();

  if (center) {
    map.setCenter(center);
  }
}

type Props = {
  children: (closeButton: ReactNode) => ReactNode;
  label: string;
  position: google.maps.LatLngLiteral | null;
  // Where the arrow points, in screen pixels from the position, so that it
  // stays on a marker drawn there at every zoom.
  offset?: { x: number; y: number };
  align?: PopupAlign;
  open: boolean;
  onClose: () => void;
};

function BrowserMapPopup({
  children,
  label,
  position,
  offset,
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
  const dialogRef = useRef<HTMLDivElement>(null);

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

  const [shownPosition, setShownPosition] = useState<{
    lat: number;
    lng: number;
    x: number;
    y: number;
  } | null>(null);

  const offsetX = offset?.x ?? 0;
  const offsetY = offset?.y ?? 0;

  if (
    open &&
    position &&
    (shownPosition?.lat !== position.lat ||
      shownPosition?.lng !== position.lng ||
      shownPosition?.x !== offsetX ||
      shownPosition?.y !== offsetY)
  ) {
    setShownPosition({
      lat: position.lat,
      lng: position.lng,
      x: offsetX,
      y: offsetY
    });
  }

  const shownLat = shownPosition?.lat;
  const shownLng = shownPosition?.lng;
  const shownX = shownPosition?.x ?? 0;
  const shownY = shownPosition?.y ?? 0;
  const shownKey = shownPosition
    ? `${shownLat},${shownLng},${shownX},${shownY}`
    : null;

  const [laidOutKey, setLaidOutKey] = useState<string | null>(null);
  const laidOut = shownKey !== null && laidOutKey === shownKey;

  // Closed before it was laid out, the popup never enters, so onExited
  // never clears it; drop it here to cancel its pending pan.
  if (!open && shownPosition && !laidOut) {
    setShownPosition(null);
  }

  const handleLaidOut = useEffectEvent((map: google.maps.Map, key: string) => {
    setLaidOutKey(key);
    fitIntoView(map, content);
  });

  const refit = useEffectEvent((map: google.maps.Map) => {
    stopPan(map);
    fitIntoView(map, content);
  });

  // The Maps API lays out its controls once the map has loaded, which can
  // be long after the popup opened over the space they take.
  useEffect(() => {
    if (!googleMap || !open || !laidOut) {
      return;
    }

    const sizeOf = (element: Element) => {
      const { width, height } = element.getBoundingClientRect();
      return `${width}x${height}`;
    };
    const sizes = new Map<Element, string>();

    const observer = new ResizeObserver((entries) => {
      let resized = false;

      for (const { target } of entries) {
        const size = sizeOf(target);
        resized ||= size !== sizes.get(target);
        sizes.set(target, size);
      }

      if (resized) {
        refit(googleMap);
      }
    });

    const observe = (element: HTMLElement) => {
      sizes.set(element, sizeOf(element));
      observer.observe(element);
    };

    observe(content);

    const listeners = googleMap.controls.flatMap((controls) => {
      controls.forEach(observe);

      return [
        controls.addListener('insert_at', (index: number) =>
          observe(controls.getAt(index))
        )
      ];
    });

    return () => {
      observer.disconnect();

      for (const listener of listeners) {
        listener.remove();
      }
    };
  }, [googleMap, content, open, laidOut]);

  const centersOnPosition = useEffectEvent(() => align === 'anchor');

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
        anchor.style.transform = `translate(calc(-50% + ${shownX}px), calc(-100% + ${shownY}px))`;
      };
      popupOverlay.onRemove = () => {
        anchor.remove();
      };
      popupOverlay.setMap(googleMap);

      const fitWhenLaidOut = () => {
        idleListener?.remove();
        cancelPan = whenLaidOut(content, () =>
          handleLaidOut(
            googleMap,
            `${shownLat},${shownLng},${shownX},${shownY}`
          )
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
  }, [googleMap, loadLibrary, content, shownLat, shownLng, shownX, shownY]);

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
        timeout="auto"
        style={{
          transformOrigin: `50% calc(100% + ${ARROW_SIZE / Math.SQRT2}px)`
        }}
        onEntering={() => { (((window as any).__diag ??= []) as any[]).push(['entering', performance.now()]); dialogRef.current?.focus({ preventScroll: true }); }}
        onExited={() => {
          setShownPosition(null);
          setLaidOutKey(null);
        }}
      >
        <Paper
          ref={dialogRef}
          role="dialog"
          tabIndex={-1}
          aria-label={label}
          elevation={3}
          onKeyDown={handleKeyDown}
          sx={{
            position: 'relative',
            pointerEvents: 'auto',
            outline: 'none'
          }}
        >
          {children(
            <IconButton aria-label={dictionary.close} onClick={onClose}>
              <Close />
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
