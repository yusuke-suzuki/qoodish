import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react';
import { createPortal } from 'react-dom';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';

type Props = {
  children: ReactNode;
  position: google.maps.LatLng | null;
  // Moves the marker by this many screen pixels from its position, so it
  // keeps that distance at every zoom.
  offset?: { x: number; y: number };
  zIndex?: number;
  // Lets clicks through to the map and the markers beneath, for a marker that
  // only decorates.
  inert?: boolean;
  // Focuses a clickable marker once it is on the map.
  autoFocus?: boolean;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
};

export default function MarkerView({
  children,
  position,
  offset,
  zIndex,
  inert = false,
  autoFocus = false,
  onClick,
  onMouseEnter,
  onMouseLeave
}: Props) {
  const { loadLibrary, googleMap } = useGoogleMap();

  // The marker is an imperative map object that the effects below write to, so
  // it is held in a ref rather than in state; the flag is what lets them run
  // once it exists.
  const markerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(
    null
  );
  const [ready, setReady] = useState(false);

  // The marker holds this element, so the portal has to keep rendering into
  // the same one. A lazy initial state guarantees that; useMemo does not.
  const [content] = useState<HTMLDivElement>(() =>
    document.createElement('div')
  );

  const clickable = onClick !== undefined;

  const handleClick = useEffectEvent(() => onClick?.());
  const handleMouseEnter = useEffectEvent(() => onMouseEnter?.());
  const handleMouseLeave = useEffectEvent(() => onMouseLeave?.());

  useEffect(() => {
    if (!googleMap || !loadLibrary) {
      return;
    }

    let cancelled = false;

    const initMarker = async () => {
      const markerLibrary = await loadLibrary('marker');

      if (!markerLibrary) {
        return;
      }

      const { AdvancedMarkerElement } = markerLibrary;

      if (cancelled) {
        return;
      }

      const marker = new AdvancedMarkerElement({
        map: googleMap,
        content: content
      });

      markerRef.current = marker;

      setReady(true);
    };

    initMarker();

    return () => {
      cancelled = true;

      if (markerRef.current) {
        markerRef.current.map = null;
        markerRef.current = null;
      }

      setReady(false);
    };
  }, [googleMap, loadLibrary, content]);

  useEffect(() => {
    const marker = markerRef.current;

    if (!ready || !marker || !clickable) {
      return;
    }

    const click = () => handleClick();

    marker.gmpClickable = true;
    marker.addEventListener('gmp-click', click);

    return () => {
      marker.removeEventListener('gmp-click', click);
      marker.gmpClickable = false;
    };
  }, [ready, clickable]);

  useEffect(() => {
    const mouseEnter = () => handleMouseEnter();
    const mouseLeave = () => handleMouseLeave();

    content.addEventListener('mouseenter', mouseEnter);
    content.addEventListener('mouseleave', mouseLeave);

    return () => {
      content.removeEventListener('mouseenter', mouseEnter);
      content.removeEventListener('mouseleave', mouseLeave);
    };
  }, [content]);

  useEffect(() => {
    const marker = markerRef.current;

    if (!ready || !marker || !position) {
      return;
    }

    marker.position = position;
  }, [ready, position]);

  const offsetX = offset?.x ?? 0;
  const offsetY = offset?.y ?? 0;

  useEffect(() => {
    const marker = markerRef.current;

    if (!ready || !marker) {
      return;
    }

    // Both default to anchoring the bottom center of the content.
    marker.anchorLeft = `calc(-50% + ${offsetX}px)`;
    marker.anchorTop = `calc(-100% + ${offsetY}px)`;
  }, [ready, offsetX, offsetY]);

  useEffect(() => {
    const marker = markerRef.current;

    if (!ready || !marker) {
      return;
    }

    marker.zIndex = zIndex ?? null;
  }, [ready, zIndex]);

  useEffect(() => {
    const marker = markerRef.current;

    if (!ready || !marker) {
      return;
    }

    marker.inert = inert;
  }, [ready, inert]);

  useEffect(() => {
    const marker = markerRef.current;

    if (!googleMap || !ready || !marker || !clickable || !autoFocus) {
      return;
    }

    // The map puts a new marker on the page and makes it focusable a few
    // frames later, so it is tried again as the map changes until it holds
    // focus.
    const focus = () => {
      marker.focus({ preventScroll: true });

      return document.activeElement === marker;
    };

    if (focus()) {
      return;
    }

    const observer = new MutationObserver((_, self) => {
      if (focus()) {
        self.disconnect();
      }
    });

    observer.observe(googleMap.getDiv(), {
      childList: true,
      subtree: true,
      attributeFilter: ['tabindex']
    });

    return () => observer.disconnect();
  }, [googleMap, ready, clickable, autoFocus]);

  return createPortal(children, content);
}
