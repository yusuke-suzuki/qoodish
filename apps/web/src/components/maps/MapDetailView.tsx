'use client';

import { Box, useMediaQuery, useTheme } from '@mui/material';
import type {
  AppMap,
  Coauthor,
  Journey,
  JourneyCheckin,
  Milestone,
  Pin,
  PinProperty,
  Profile
} from '@qoodish/api-contract';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useContext, useEffect, useRef, useState } from 'react';
import AuthContext from '../../context/AuthContext.ts';
import ShellContext from '../../context/ShellContext.tsx';
import useDictionary from '../../hooks/useDictionary.ts';
import useHydrated from '../../hooks/useHydrated.ts';
import useJourney, { type PauseReason } from '../../hooks/useJourney.ts';
import useUndoSnackbar, { endUndoScope } from '../../hooks/useUndoSnackbar.tsx';
import type { Chapter } from '../../lib/chapters.ts';
import { saveKeptOpenAt } from '../../utils/journeyTrailStorage.ts';
import { mapTitle } from '../../utils/mapTitle.ts';
import { groupOverlapping } from '../../utils/markerGroups.ts';
import { matchesOptions } from '../../utils/pinPropertyOptions.ts';
import { pinTitle } from '../../utils/pinTitle.ts';
import type { PopupAlign } from '../../utils/popupFit.ts';
import type { QuietJourney } from '../../utils/quietJourneys.ts';
import {
  CHECKIN_RESTORABLE_FOR_MS,
  MILESTONE_RESTORABLE_FOR_MS
} from '../../utils/restorablePeriods.ts';
import { journeyMilestonesUndoScope } from '../../utils/undoScopes.ts';
import { keepVisitedPage } from '../../utils/visitedPages.ts';
import QuietJourneyDialog from '../common/QuietJourneyDialog.tsx';
import ReportDialog from '../common/ReportDialog.tsx';
import EndJourneyDialog from '../journeys/EndJourneyDialog.tsx';
import JourneyFab from '../journeys/JourneyFab.tsx';
import JourneyOverlay from '../journeys/JourneyOverlay.tsx';
import JourneyProgressSheet from '../journeys/JourneyProgressSheet.tsx';
import StartJourneyDialog from '../journeys/StartJourneyDialog.tsx';
import CustomOverlays from './CustomOverlays.tsx';
import { DEEPEST_ZOOM, drawerBleeding, MARKER_SIZE } from './constants.ts';
import DeleteMapDialog from './DeleteMapDialog.tsx';
import EditMapDialog from './EditMapDialog.tsx';
import GoogleMaps from './GoogleMaps.tsx';
import MapSummaryCard from './MapSummaryCard.tsx';
import MobileMapDrawer from './MobileMapDrawer.tsx';
import PinDetails, { createPinDetailsContainer } from './PinDetails.tsx';
import PinDrawer from './PinDrawer.tsx';
import PinPropertiesDialog from './PinPropertiesDialog.tsx';
import PinPropertyFilter from './PinPropertyFilter.tsx';

const summaryCardHeight = 360;

type Props = {
  map: AppMap;
  pins: Pin[];
  pinProperties: PinProperty[];
  coauthors: Coauthor[];
  chapters: Chapter[];
  currentProfile: Profile | null;
  currentJourney: Journey | null;
  quietSince: string | null;
};

export default function MapDetailView({
  map,
  pins,
  pinProperties,
  coauthors,
  chapters,
  currentProfile,
  currentJourney,
  quietSince
}: Props) {
  const theme = useTheme();
  const canRecord = useMediaQuery(theme.breakpoints.down('lg'));
  const { uid } = useContext(AuthContext);
  const mdDown = useMediaQuery(theme.breakpoints.down('md'));
  const dictionary = useDictionary();

  const { lang, pinId } = useParams<{ lang: string; pinId?: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();

  const handleCheckin = (pin: Pin) => {
    enqueueSnackbar(dictionary['checked in'].replace('{name}', pin.name), {
      variant: 'success'
    });
  };

  const handleCheckinFailed = (pin: Pin) => {
    enqueueSnackbar(dictionary['checkin failed'].replace('{name}', pin.name), {
      variant: 'error'
    });
  };

  const handleLocationError = () => {
    enqueueSnackbar(dictionary['location unavailable'], { variant: 'error' });
  };

  const handlePaused = (reason: PauseReason) => {
    enqueueSnackbar(
      reason === 'permission'
        ? dictionary['journey paused permission']
        : dictionary['journey paused inactivity'],
      { variant: 'warning' }
    );
  };

  const [quietJourney, setQuietJourney] = useState<QuietJourney | null>(null);
  const [endingQuiet, setEndingQuiet] = useState(false);

  const handleJourneyError = (message?: string | null) => {
    enqueueSnackbar(message ?? dictionary['an error occurred'], {
      variant: 'error'
    });
  };

  const [journeyPosition, setJourneyPosition] =
    useState<GeolocationPosition | null>(null);

  const {
    journey,
    trail,
    paused,
    addMilestone,
    start,
    end,
    pause,
    resume,
    removeMilestone,
    restoreMilestone,
    removeCheckin,
    restoreCheckin,
    attachCheckinImage,
    removeCheckinImage,
    updateCheckinNote
  } = useJourney({
    map,
    pins,
    initialJourney: currentJourney,
    quietSince,
    canRecord,
    onCheckin: handleCheckin,
    onCheckinFailed: handleCheckinFailed,
    onPosition: setJourneyPosition,
    onLocationError: handleLocationError,
    onPaused: handlePaused,
    onQuiet: setQuietJourney,
    onError: handleJourneyError
  });

  const showUndo = useUndoSnackbar();
  const removingRef = useRef(new Set<string>());

  const handleRemoveItem = async ({
    milestone,
    checkin
  }: {
    milestone: Milestone | undefined;
    checkin: JourneyCheckin | undefined;
  }) => {
    const keys = [
      milestone ? `milestone:${milestone.id}` : null,
      checkin ? `checkin:${checkin.id}` : null
    ].filter((key) => key !== null);

    if (keys.some((key) => removingRef.current.has(key))) {
      return;
    }

    for (const key of keys) {
      removingRef.current.add(key);
    }

    const [removedMilestone, checkinJourneyId] = await Promise.all([
      milestone ? removeMilestone(milestone) : null,
      checkin ? removeCheckin(checkin) : null
    ]).finally(() => {
      for (const key of keys) {
        removingRef.current.delete(key);
      }
    });

    if (!removedMilestone && checkinJourneyId === null) {
      return;
    }

    const message =
      checkinJourneyId !== null || !removedMilestone
        ? dictionary['delete checkin success']
        : dictionary['removed from milestones'].replace(
            '{name}',
            removedMilestone.milestone.name
          );

    showUndo(
      message,
      async () => {
        if (removedMilestone) {
          const { success, error } = await restoreMilestone(removedMilestone);

          if (!success) {
            return { success, error };
          }
        }

        if (checkin && checkinJourneyId !== null) {
          return restoreCheckin(checkinJourneyId, checkin);
        }

        return { success: true };
      },
      () => {},
      {
        restorableForMs:
          checkinJourneyId !== null
            ? CHECKIN_RESTORABLE_FOR_MS
            : MILESTONE_RESTORABLE_FOR_MS,
        scope: removedMilestone
          ? journeyMilestonesUndoScope(removedMilestone.journeyId)
          : undefined
      }
    );
  };

  const [progressOpen, setProgressOpen] = useState(false);
  const [startDialogOpen, setStartDialogOpen] = useState(false);
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [mapDrawerOpen, setMapDrawerOpen] = useState(false);

  const routedPinId = pinId ?? searchParams.get('pin');

  const [requestedPin, setRequestedPin] = useState<{
    id: string | null;
  } | null>(null);

  const lat = searchParams.get('lat');
  const lng = searchParams.get('lng');
  const zoom = searchParams.get('zoom');
  const camera = lat && lng ? `${lat},${lng}` : null;

  const [focus, setFocus] = useState(() => {
    const pin = pins.find((pin) => String(pin.id) === routedPinId);

    return {
      pinId: routedPinId,
      camera,
      revision: 0,
      center:
        lat && lng
          ? { lat: Number(lat), lng: Number(lng) }
          : pin
            ? { lat: pin.latitude, lng: pin.longitude }
            : { lat: map.latitude, lng: map.longitude }
    };
  });

  if (routedPinId !== focus.pinId || camera !== focus.camera) {
    const routeMoved = routedPinId !== focus.pinId;
    const requested = routeMoved && requestedPin?.id === routedPinId;
    const linkedPin =
      routedPinId === focus.pinId || requested
        ? null
        : pins.find((pin) => String(pin.id) === routedPinId);
    const center =
      lat && lng && camera !== focus.camera
        ? { lat: Number(lat), lng: Number(lng) }
        : linkedPin
          ? { lat: linkedPin.latitude, lng: linkedPin.longitude }
          : null;

    if (routeMoved && requestedPin) {
      setRequestedPin(null);
    }

    setFocus({
      pinId: routedPinId,
      camera,
      revision: center ? focus.revision + 1 : focus.revision,
      center: center ?? focus.center
    });
  }

  const selectedPinId = requestedPin ? requestedPin.id : routedPinId;
  const selectedPin =
    pins.find((pin) => String(pin.id) === selectedPinId) ?? null;
  const pinDrawerOpen = selectedPin !== null;

  const [dismissedPinId, setDismissedPinId] = useState<string | null>(null);

  if (dismissedPinId !== null && dismissedPinId !== selectedPinId) {
    setDismissedPinId(null);
  }

  const pinSheetOpen = pinDrawerOpen && dismissedPinId === null;

  // The details keep showing the pin they last showed while they close, and
  // swiping the drawer back up reopens it.
  const [lastPin, setLastPin] = useState(selectedPin);

  const hydrated = useHydrated();
  const [pinDetailsContainer] = useState(() =>
    typeof document === 'undefined' ? null : createPinDetailsContainer()
  );
  const pinDetails = hydrated ? pinDetailsContainer : null;

  const pinPageTitle = selectedPin ? pinTitle(selectedPin) : null;
  const mapPageTitle = mapTitle(map);

  // Restoring the map's title in a cleanup would also run when the map is left
  // for another page, after that page has set its own title.
  const [titledByPin, setTitledByPin] = useState(false);

  if (pinPageTitle && !titledByPin) {
    setTitledByPin(true);
  }

  useEffect(() => {
    if (!titledByPin) {
      return;
    }

    document.title = pinPageTitle ?? mapPageTitle;
  }, [titledByPin, pinPageTitle, mapPageTitle]);

  if (selectedPin && selectedPin !== lastPin) {
    setLastPin(selectedPin);
  }

  const { setAppBarHidden } = useContext(ShellContext);

  const appBarHidden = mapDrawerOpen && !pinDrawerOpen;

  useEffect(() => {
    // biome-ignore lint/nursery/useReactCompiler: the app bar is the shell's, and this syncs it to the drawers however they change, back and forward included.
    setAppBarHidden(appBarHidden);

    return () => setAppBarHidden(false);
  }, [appBarHidden, setAppBarHidden]);

  const mapPath = `/${lang}/maps/${map.id}`;

  const withoutFocus = (path: string) => {
    const query = new URLSearchParams(searchParams);

    for (const key of ['lat', 'lng', 'zoom', 'pin']) {
      query.delete(key);
    }

    return query.size > 0 ? `${path}?${query}` : path;
  };

  const openPin = (pin: Pin, moveMap = false) => {
    const path = `${mapPath}/pins/${pin.id}`;

    setDismissedPinId(null);
    setRequestedPin(
      String(pin.id) === routedPinId ? null : { id: String(pin.id) }
    );
    router.push(
      moveMap
        ? `${path}?lat=${pin.latitude}&lng=${pin.longitude}&zoom=17`
        : withoutFocus(path),
      { scroll: false }
    );
  };

  const deselectPin = () =>
    setRequestedPin(routedPinId === null ? null : { id: null });

  const closePin = ({ replace = false } = {}) => {
    const path = withoutFocus(mapPath);

    deselectPin();

    if (replace) {
      router.replace(path, { scroll: false });
    } else {
      router.push(path, { scroll: false });
    }
  };

  const showPlace = ({ lat, lng }: google.maps.LatLngLiteral) => {
    deselectPin();
    router.replace(`${mapPath}?lat=${lat}&lng=${lng}&zoom=17`, {
      scroll: false
    });
  };

  // The route change renders the whole map again, so on a phone it waits until
  // the sheet has slid away instead of holding up its first frame.
  const dismissPinSheet = () => setDismissedPinId(selectedPinId);

  const selectedPinIdRef = useRef(selectedPinId);

  useEffect(() => {
    selectedPinIdRef.current = selectedPinId;
  }, [selectedPinId]);

  const isSelected = (pin: Pin) => selectedPinIdRef.current === String(pin.id);

  const [filterOptionIds, setFilterOptionIds] = useState<number[]>([]);

  const visiblePins = pins.filter((pin) =>
    matchesOptions(pin.property_option_ids, pinProperties, filterOptionIds)
  );

  const pinGroups = groupOverlapping(visiblePins, {
    zoom: DEEPEST_ZOOM,
    radius: MARKER_SIZE
  });

  const currentPin =
    selectedPin ??
    (lastPin ? (pins.find((pin) => pin.id === lastPin.id) ?? lastPin) : null);

  const journeyActive = Boolean(journey?.started_at && !journey?.finished_at);

  const milestoneOrders = new Map(
    (journey?.milestones ?? []).map((milestone, index) => [
      milestone.pin_id,
      index + 1
    ])
  );

  const checkedInPinIds = new Set(
    (journey?.checkins ?? []).map((checkin) => checkin.pin_id)
  );

  const handleAddMilestone = async (pin: Pin) => {
    const added = await addMilestone(pin);

    if (added) {
      enqueueSnackbar(
        dictionary['added to milestones'].replace('{name}', pin.name),
        { variant: 'success' }
      );

      if (isSelected(pin)) {
        dismissPinSheet();
      }
    }
  };

  const handleStart = async () => {
    const started = await start();

    if (started) {
      setStartDialogOpen(false);
    }
  };

  const handlePause = () => {
    pause();
    enqueueSnackbar(dictionary['journey recording paused'], {
      variant: 'info'
    });
  };

  const handleResume = async () => {
    const resumed = await resume();

    enqueueSnackbar(
      resumed
        ? dictionary['journey recording resumed']
        : dictionary['journey resume unavailable'],
      { variant: resumed ? 'success' : 'error' }
    );
  };

  const handleEnd = async (): Promise<boolean> => {
    const finished = await end();

    if (!finished) {
      return false;
    }

    endUndoScope(journeyMilestonesUndoScope(finished.journey.id));
    keepVisitedPage(`/${lang}/journeys`);
    setEndDialogOpen(false);
    setProgressOpen(false);
    router.push(`/${lang}/journeys/${finished.journey.id}`);

    return true;
  };

  const handleEndQuiet = async () => {
    setEndingQuiet(true);

    const ended = await handleEnd();

    setEndingQuiet(false);

    if (ended) {
      setQuietJourney(null);
    }
  };

  const handleKeepQuiet = () => {
    if (uid && quietJourney) {
      saveKeptOpenAt(uid, quietJourney.journey.id);
    }

    setQuietJourney(null);

    if (canRecord && paused) {
      handlePaused('inactivity');
    }
  };

  const currentZoom = zoom ? Number(zoom) : undefined;

  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [pinPropertiesDialogOpen, setPinPropertiesDialogOpen] = useState(false);

  const handlePinSaved = () => {
    router.refresh();
  };

  // router.refresh() does nothing while a navigation is pending, so the markers
  // are refreshed once the route has moved on, wherever the user went meanwhile.
  const refreshAfterRouteFrom = useRef<{ pinId: string | null } | null>(null);

  useEffect(() => {
    const pending = refreshAfterRouteFrom.current;

    if (pending && routedPinId !== pending.pinId) {
      refreshAfterRouteFrom.current = null;
      router.refresh();
    }
  }, [routedPinId, router]);

  const [pinDetailsAlign, setPinDetailsAlign] = useState<PopupAlign>('fit');
  const [pinDetailsKey, setPinDetailsKey] = useState(0);

  const handleMarkerClick = (pin: Pin) => {
    setPinDetailsAlign('fit');
    openPin(pin);
  };

  const handlePinCreated = (pin: Pin | null) => {
    if (!pin) {
      router.refresh();
      return;
    }

    refreshAfterRouteFrom.current = { pinId: routedPinId };
    handleMarkerClick(pin);
  };

  const handleDesktopListPinClick = (pin: Pin) => {
    setPinDetailsAlign('anchor');
    setPinDetailsKey((key) => key + 1);
    openPin(pin);
  };

  const refreshesOnClose = useRef(false);

  useEffect(() => {
    if (routedPinId === null && refreshesOnClose.current) {
      refreshesOnClose.current = false;
      router.refresh();
    }
  }, [routedPinId, router]);

  const handlePinDeleted = (pin: Pin) => {
    if (!isSelected(pin)) {
      router.refresh();
      return;
    }

    refreshesOnClose.current = true;
    closePin({ replace: true });
  };

  const handleMobileListPinClick = (pin: Pin) => {
    openPin(pin, true);
  };

  return (
    <>
      <MobileMapDrawer
        map={map}
        pins={visiblePins}
        coauthors={coauthors}
        chapters={chapters}
        currentProfile={currentProfile}
        onEditClick={() => setEditDialogOpen(true)}
        onDeleteClick={() => setDeleteDialogOpen(true)}
        onReportClick={() => setReportDialogOpen(true)}
        onPinPropertiesClick={() => setPinPropertiesDialogOpen(true)}
        onSaved={router.refresh}
        onPinClick={handleMobileListPinClick}
        pinDrawerOpen={pinDrawerOpen}
        open={mapDrawerOpen}
        onOpenChange={setMapDrawerOpen}
      />

      {pinDetails && (
        <PinDetails
          container={pinDetails}
          layout={mdDown ? 'sheet' : 'popup'}
          currentPin={currentPin}
          open={pinDrawerOpen}
          map={map}
          pinProperties={pinProperties}
          milestoneAction={
            mdDown && currentPin
              ? {
                  selected: milestoneOrders.has(currentPin.id),
                  onAdd: () => handleAddMilestone(currentPin)
                }
              : null
          }
          onClose={() => closePin()}
          onSaved={handlePinSaved}
          onDeleted={handlePinDeleted}
        />
      )}

      <PinDrawer
        details={mdDown ? pinDetails : null}
        open={pinSheetOpen && mdDown}
        onOpen={() => lastPin && openPin(lastPin)}
        onClose={dismissPinSheet}
        onExited={() => {
          if (dismissedPinId !== null) {
            closePin();
          }
        }}
      />

      <Box sx={{ display: { xs: 'block', md: 'flex' } }}>
        <Box
          sx={{
            display: { xs: 'none', md: 'block' },
            width: summaryCardHeight,
            zIndex: 1,
            height: 'calc(100dvh - var(--chrome-top, 0px))'
          }}
        >
          <MapSummaryCard
            map={map}
            pins={visiblePins}
            coauthors={coauthors}
            chapters={chapters}
            currentProfile={currentProfile}
            onEditClick={() => setEditDialogOpen(true)}
            onDeleteClick={() => setDeleteDialogOpen(true)}
            onReportClick={() => setReportDialogOpen(true)}
            onPinPropertiesClick={() => setPinPropertiesDialogOpen(true)}
            onSaved={router.refresh}
            onPinClick={handleDesktopListPinClick}
          />
        </Box>

        <GoogleMaps
          mapId={process.env.NEXT_PUBLIC_GOOGLE_MAP_ID}
          sx={{
            height: {
              xs: `calc(100dvh - ${drawerBleeding}px - var(--chrome-top, 0px))`,
              md: 'calc(100dvh - var(--chrome-top, 0px))'
            },
            width: {
              md: `calc(100dvw - ${summaryCardHeight}px - var(--chrome-left, 0px))`
            }
          }}
          center={focus.center}
          centerRevision={focus.revision}
          zoom={currentZoom}
          position={journeyPosition}
        >
          <CustomOverlays
            map={map}
            pinGroups={pinGroups}
            pinProperties={pinProperties}
            milestoneOrders={milestoneOrders}
            checkedInPinIds={checkedInPinIds}
            filter={
              <PinPropertyFilter
                pinProperties={pinProperties}
                value={filterOptionIds}
                onChange={setFilterOptionIds}
              />
            }
            currentPin={currentPin}
            pinDetailsOpen={pinDrawerOpen}
            pinDetailsAlign={pinDetailsAlign}
            pinDetailsKey={pinDetailsKey}
            pinDetails={pinDetails}
            onPinCreated={handlePinCreated}
            onPinClick={handleMarkerClick}
            onPinDetailsClose={() => closePin()}
            onPlaceSearched={showPlace}
          />
          <JourneyOverlay
            position={journeyPosition}
            path={journeyActive ? trail : null}
          />
          {canRecord && (
            <>
              <JourneyFab
                disabled={false}
                journey={journey}
                paused={paused}
                onStartClick={() => setStartDialogOpen(true)}
                onOpenProgress={() => setProgressOpen(true)}
              />
              <JourneyProgressSheet
                open={progressOpen}
                onClose={() => setProgressOpen(false)}
                onOpen={() => setProgressOpen(true)}
                journey={journey}
                pins={pins}
                paused={paused}
                onRemoveItem={handleRemoveItem}
                onAttachImage={attachCheckinImage}
                onRemoveImage={removeCheckinImage}
                onSaveNote={updateCheckinNote}
                onStartClick={() => setStartDialogOpen(true)}
                onPauseClick={handlePause}
                onResumeClick={handleResume}
                onEndClick={() => setEndDialogOpen(true)}
              />
            </>
          )}
        </GoogleMaps>
      </Box>

      <EditMapDialog
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        currentMap={map}
        onSaved={router.refresh}
      />

      <DeleteMapDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        map={map}
        onDeleted={() => router.replace(`/${lang}/users/${map.author.id}`)}
      />

      {map.editable && (
        <PinPropertiesDialog
          open={pinPropertiesDialogOpen}
          onClose={() => setPinPropertiesDialogOpen(false)}
          map={map}
          pinProperties={pinProperties}
        />
      )}

      <ReportDialog
        open={reportDialogOpen}
        onClose={() => setReportDialogOpen(false)}
        moderatableType="Map"
        moderatableId={map.id}
      />

      <StartJourneyDialog
        open={startDialogOpen}
        onClose={() => setStartDialogOpen(false)}
        onConfirm={handleStart}
      />

      <EndJourneyDialog
        open={endDialogOpen}
        onClose={() => setEndDialogOpen(false)}
        onEnd={async () => {
          await handleEnd();
        }}
      />

      <QuietJourneyDialog
        quiet={journey && quietJourney}
        loading={endingQuiet}
        onContinue={handleKeepQuiet}
        onEnd={handleEndQuiet}
      />
    </>
  );
}
