import { useMediaQuery, useTheme } from '@mui/material';
import type { AppMap, Pin, PinProperty } from '@qoodish/api-contract';
import { usePathname, useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import {
  Fragment,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';
import { usePlaceLookup } from '../../hooks/usePlaceLookup.ts';
import type { PlaceSelection } from '../../lib/places.ts';
import { spreadAround } from '../../utils/markerGroups.ts';
import type { PopupAlign } from '../../utils/popupFit.ts';
import ProfileBoundary from '../common/ProfileBoundary.tsx';
import CreatePinDialog from '../pins/CreatePinDialog.tsx';
import CurrentPositionMarker from './CurrentPositionMarker.tsx';
import CustomMapControls from './CustomMapControls.tsx';
import { MARKER_SIZE, SPREAD_Z_INDEX } from './constants.ts';
import PinGroupLegs from './PinGroupLegs.tsx';
import PinMarker from './PinMarker.tsx';
import PinPopup from './PinPopup.tsx';
import PlacePopup from './PlacePopup.tsx';
import PositionPopup from './PositionPopup.tsx';

// The room between spread markers.
const SPREAD_GAP = 8;
// Spread markers stand above the markers around them.
type Props = {
  map: AppMap | null;
  pinGroups: Pin[][];
  pinProperties: PinProperty[];
  milestoneOrders: Map<number | null, number>;
  checkedInPinIds: Set<number | null>;
  filter?: ReactNode;
  currentPin: Pin | null;
  pinDetailsOpen: boolean;
  pinDetailsAlign: PopupAlign;
  pinDetailsKey: number;
  pinDetails: HTMLElement | null;
  onPinCreated: (pin: Pin | null) => void;
  onPinClick: (pin: Pin) => void;
  onPinDetailsClose: () => void;
};

function CustomOverlays({
  map,
  pinGroups,
  pinProperties,
  milestoneOrders,
  checkedInPinIds,
  filter,
  currentPin,
  pinDetailsOpen,
  pinDetailsAlign,
  pinDetailsKey,
  pinDetails,
  onPinCreated,
  onPinClick,
  onPinDetailsClose
}: Props) {
  const { googleMap } = useGoogleMap();
  const dictionary = useDictionary();
  const lookUpPlace = usePlaceLookup();

  const { replace } = useRouter();
  const pathname = usePathname();

  const theme = useTheme();
  const mdUp = useMediaQuery(theme.breakpoints.up('md'));

  const [currentBounds, setCurrentBounds] =
    useState<google.maps.LatLngBounds | null>(null);
  const [createPinDialogOpen, setCreatePinDialogOpen] = useState(false);
  const [createPinDefaults, setCreatePinDefaults] = useState<{
    key: number;
    position: google.maps.LatLngLiteral;
    name: string | null;
  } | null>(null);
  const [currentPlace, setCurrentPlace] = useState<PlaceSelection | null>(null);
  const [pinnedPosition, setPinnedPosition] =
    useState<google.maps.LatLng | null>(null);

  // The group whose markers are spread around the point they share, named by
  // its first pin. A collapsing spread stays until its markers are back.
  // `focused` moves keyboard focus to its first marker once it mounts, since
  // the group's own marker that held focus is gone.
  const [spread, setSpread] = useState<{
    groupId: number;
    collapsing: boolean;
    focused: boolean;
  } | null>(null);

  // Spreads the given group, or collapses the spread when given none.
  const changeSpread = (groupId: number | null, focused = false) =>
    setSpread((current) => {
      if (groupId !== null) {
        return { groupId, collapsing: false, focused };
      }

      return current && { ...current, collapsing: true };
    });

  // A spread group stays shown even when the point it spreads from leaves the
  // bounds, as its markers around that point may still lie inside them.
  const shownPinGroups = currentBounds
    ? pinGroups.filter(
        ([pin]) =>
          pin.id === spread?.groupId ||
          currentBounds.contains({ lat: pin.latitude, lng: pin.longitude })
      )
    : [];

  const groupOf = (pin: Pin) =>
    pinGroups.find((pinGroup) => pinGroup.some(({ id }) => id === pin.id));

  // A pin opened from anywhere, the list included, spreads its group so that
  // its details point at its own marker. So does the same pin opened from the
  // list again, and its group renamed when a filter hides its first pin.
  const openedPinGroup =
    pinDetailsOpen && currentPin ? groupOf(currentPin) : undefined;
  const opened = {
    pinId: pinDetailsOpen ? (currentPin?.id ?? null) : null,
    groupId:
      openedPinGroup && openedPinGroup.length > 1 ? openedPinGroup[0].id : null,
    key: pinDetailsKey
  };
  // Starts from none, so that a pin already open when the map is built again
  // after a load error spreads its group too.
  const [spreadFor, setSpreadFor] = useState<typeof opened | null>(null);

  if (
    spreadFor === null ||
    opened.pinId !== spreadFor.pinId ||
    opened.groupId !== spreadFor.groupId ||
    opened.key !== spreadFor.key
  ) {
    setSpreadFor(opened);

    if (opened.pinId !== null) {
      changeSpread(opened.groupId);
    }
  }

  const spreadCollapsing = spread?.collapsing ?? false;
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const collapseDuration = reduceMotion
    ? 0
    : theme.transitions.duration.shorter;

  useEffect(() => {
    if (!spreadCollapsing) {
      return;
    }

    const timeout = setTimeout(
      () => setSpread((current) => (current?.collapsing ? null : current)),
      collapseDuration
    );

    return () => clearTimeout(timeout);
  }, [spreadCollapsing, collapseDuration]);

  const spreadGroup = shownPinGroups.find(
    (pinGroup) => pinGroup.length > 1 && pinGroup[0].id === spread?.groupId
  );
  // Every marker of the group spreads from its first pin, which the group's
  // own marker stands on, rather than from its own pin, which may lie a few
  // meters away.
  const spreadOrigin = spreadGroup
    ? { lat: spreadGroup[0].latitude, lng: spreadGroup[0].longitude }
    : undefined;
  const spreadOffsets = spreadGroup
    ? spreadAround(spreadGroup.length, MARKER_SIZE + SPREAD_GAP)
    : [];

  const currentPinIndex = currentPin
    ? (spreadGroup?.findIndex(({ id }) => id === currentPin.id) ?? -1)
    : -1;
  const currentMarkerPlacement =
    spreadOrigin && currentPinIndex >= 0
      ? { origin: spreadOrigin, offset: spreadOffsets[currentPinIndex] }
      : undefined;

  const milestoneOf = (pinGroup: Pin[]) => {
    const milestones = pinGroup.filter((pin) => milestoneOrders.has(pin.id));

    if (milestones.length < 1) {
      return undefined;
    }

    return milestones.every((pin) => checkedInPinIds.has(pin.id))
      ? 'visited'
      : 'planned';
  };

  const openCreatePin = (
    position: google.maps.LatLngLiteral,
    name: string | null = null
  ) => {
    setCreatePinDefaults((prev) => ({
      key: (prev?.key ?? 0) + 1,
      position,
      name
    }));
    setCreatePinDialogOpen(true);
  };

  const handleCreatePinClose = () => {
    setCreatePinDialogOpen(false);
  };

  const handlePlaceClose = () => {
    setCurrentPlace(null);
  };

  const handlePinnedPositionClose = () => {
    setPinnedPosition(null);
  };

  // An RSC refetch hands down a new `map` object on every `replace`.
  const lastSyncedPlaceRef = useRef<PlaceSelection | null>(null);
  const placeLookupRef = useRef(0);
  const lastLookupRef = useRef<{
    placeId: string;
    place: Promise<google.maps.places.Place>;
  } | null>(null);

  const showPlaceInView = (selection: PlaceSelection) => {
    lastSyncedPlaceRef.current = selection;
    setCurrentPlace(selection);
  };

  const handlePlaceSearched = (selection: PlaceSelection) => {
    placeLookupRef.current += 1;
    setCurrentPlace(selection);
  };

  const editable = map?.editable ?? false;

  const canShowPlace = useEffectEvent(
    () => editable && !pinDetailsOpen && !createPinDialogOpen
  );

  const handlePlaceIconClick = useEffectEvent(async (placeId: string) => {
    if (!editable) {
      return;
    }

    const lookupId = ++placeLookupRef.current;
    const diag = (name: string, data?: unknown) => {
      // biome-ignore lint: diagnostics
      ((window as any).__diag ??= []).push([name, performance.now(), data]);
    };
    const lookup =
      lastLookupRef.current?.placeId === placeId
        ? lastLookupRef.current
        : { placeId, place: lookUpPlace(placeId) };

    lastLookupRef.current = lookup;

    try {
      const place = await lookup.place;
      diag('fetched', { id: placeId, loc: place.location?.toJSON() });

      if (lookupId !== placeLookupRef.current || !canShowPlace()) {
        return;
      }

      showPlaceInView({ place, name: place.displayName ?? null });
    } catch {
      if (lastLookupRef.current === lookup) {
        lastLookupRef.current = null;
      }

      if (lookupId !== placeLookupRef.current) {
        return;
      }

      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
    }
  });

  // Google bills each place lookup.
  useEffect(() => {
    if (!googleMap) {
      return;
    }

    googleMap.setClickableIcons(editable);
    // biome-ignore lint: diagnostics
    (window as any).__map = googleMap;

    return () => googleMap.setClickableIcons(true);
  }, [googleMap, editable]);

  useEffect(() => {
    if (!googleMap) {
      return;
    }

    const handleIdle = () => {
      const bounds = googleMap.getBounds();

      if (bounds) {
        setCurrentBounds(bounds);
      }
    };

    const handleMapClick = (
      event: google.maps.MapMouseEvent | google.maps.IconMouseEvent
    ) => {
      // biome-ignore lint: diagnostics
      ((window as any).__diag ??= []).push([
        'mapclick',
        performance.now(),
        {
          id: 'placeId' in event ? event.placeId : null,
          loc: event.latLng?.toJSON()
        }
      ]);
      if ('placeId' in event) {
        // Google's own info window would open over ours.
        event.stop();

        if (event.placeId) {
          handlePlaceIconClick(event.placeId);
        }
      } else {
        placeLookupRef.current += 1;
      }

      setSpread((current) => current && { ...current, collapsing: true });
    };

    const handleMapRightClick = (
      event: google.maps.MapMouseEvent | google.maps.IconMouseEvent
    ) => {
      placeLookupRef.current += 1;
      setPinnedPosition(event.latLng);
    };

    const handleMapDoubleClick = () => {
      placeLookupRef.current += 1;
    };

    const idleListener = googleMap.addListener('idle', handleIdle);
    const clickListener = googleMap.addListener('click', handleMapClick);
    const doubleClickListener = googleMap.addListener(
      'dblclick',
      handleMapDoubleClick
    );
    const rightCickListener = googleMap.addListener(
      'rightclick',
      handleMapRightClick
    );

    return () => {
      idleListener.remove();
      clickListener.remove();
      doubleClickListener.remove();
      rightCickListener.remove();
    };
  }, [googleMap]);

  useEffect(() => {
    const location = currentPlace?.place.location;

    if (!googleMap || !map || !location) return;
    if (lastSyncedPlaceRef.current === currentPlace) return;

    lastSyncedPlaceRef.current = currentPlace;
    replace(`${pathname}?lat=${location.lat()}&lng=${location.lng()}&zoom=17`, {
      scroll: false
    });
  }, [googleMap, map, currentPlace, pathname, replace]);

  return (
    <>
      <ProfileBoundary>
        {(profile) => (
          <CurrentPositionMarker
            profile={profile}
            disableCreatePin={!map?.editable}
            onCreatePinClick={openCreatePin}
          />
        )}
      </ProfileBoundary>

      {shownPinGroups.map((pinGroup) =>
        pinGroup === spreadGroup && spreadOrigin ? (
          <Fragment key={pinGroup[0].id}>
            <PinGroupLegs
              position={spreadOrigin}
              offsets={spreadOffsets}
              collapsed={spreadCollapsing}
              zIndex={SPREAD_Z_INDEX}
            />
            {pinGroup.map((pin, index) => (
              <PinMarker
                // Keyed apart from the group's own marker, so that each one
                // mounts and emerges from the point they share.
                key={`spread-${pin.id}`}
                pins={[pin]}
                milestone={milestoneOf([pin])}
                origin={spreadOrigin}
                offset={spreadOffsets[index]}
                collapsed={spreadCollapsing}
                zIndex={SPREAD_Z_INDEX + 1}
                autoFocus={index === 0 && spread?.focused}
                onClick={() => onPinClick(pin)}
              />
            ))}
          </Fragment>
        ) : (
          <PinMarker
            key={pinGroup[0].id}
            pins={pinGroup}
            milestone={milestoneOf(pinGroup)}
            onClick={() =>
              pinGroup.length > 1
                ? changeSpread(pinGroup[0].id, true)
                : onPinClick(pinGroup[0])
            }
          />
        )
      )}

      {mdUp && pinDetails && (
        <PinPopup
          key={pinDetailsKey}
          currentPin={currentPin}
          markerPlacement={currentMarkerPlacement}
          details={pinDetails}
          open={pinDetailsOpen}
          align={pinDetailsAlign}
          onClose={onPinDetailsClose}
        />
      )}

      <PlacePopup
        selection={currentPlace}
        disableCreatePin={!map?.editable}
        onCreatePinClick={openCreatePin}
        onClose={handlePlaceClose}
      />

      <PositionPopup
        position={pinnedPosition}
        disableCreatePin={!map?.editable}
        onCreatePinClick={openCreatePin}
        onClose={handlePinnedPositionClose}
      />

      <CustomMapControls filter={filter} onPlaceChange={handlePlaceSearched} />

      <CreatePinDialog
        key={createPinDefaults?.key}
        open={createPinDialogOpen}
        onClose={handleCreatePinClose}
        map={map}
        pinProperties={pinProperties}
        defaultPosition={createPinDefaults?.position ?? null}
        defaultName={createPinDefaults?.name ?? null}
        onSaved={onPinCreated}
      />
    </>
  );
}

export default CustomOverlays;
