'use client';

import {
  AddLocationAlt,
  Check,
  CheckCircle,
  ChevronRight,
  Delete,
  DirectionsWalk,
  Edit,
  HistoryEdu,
  MoreVert,
  Place,
  RadioButtonUnchecked
} from '@mui/icons-material';
import {
  Timeline,
  TimelineConnector,
  TimelineContent,
  TimelineDot,
  TimelineItem,
  TimelineSeparator,
  timelineItemClasses
} from '@mui/lab';
import {
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  LinearProgress,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Typography
} from '@mui/material';
import type {
  AppMap,
  Image,
  Journey,
  JourneyCheckin,
  Pin
} from '@qoodish/api-contract';
import { useParams, useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  addCheckin,
  type CheckinParams,
  changeJourneyPeriod,
  deleteJourney,
  finishJourney,
  removeCheckin,
  restoreCheckin,
  restoreJourney
} from '../../actions/journeys.ts';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime, {
  LOCAL_DATE_TIME_PLACEHOLDER
} from '../../hooks/useLocalDateTime.ts';
import useResendWhenOnline from '../../hooks/useResendWhenOnline.ts';
import useUndoSnackbar, { endUndoScope } from '../../hooks/useUndoSnackbar.tsx';
import useWriteJourneyChapter from '../../hooks/useWriteJourneyChapter.ts';
import type { Chapter } from '../../lib/chapters.ts';
import type { Arrival } from '../../utils/automaticCheckins.ts';
import { loadArrivals } from '../../utils/checkinArrivalStorage.ts';
import {
  fromDatetimeLocal,
  isWithinRange,
  toDatetimeLocal
} from '../../utils/datetimeLocal.ts';
import { trailDistanceMeters } from '../../utils/geo.ts';
import { deletePaused } from '../../utils/journeyPauseStorage.ts';
import {
  deleteTrail,
  restoreTrail,
  saveKeptOpenAt
} from '../../utils/journeyTrailStorage.ts';
import { visitedSpots } from '../../utils/mapFeatures.ts';
import { decodePath, sendablePath } from '../../utils/polyline.ts';
import {
  type QuietJourney,
  quietJourney,
  storedJourneyTimes
} from '../../utils/quietJourneys.ts';
import {
  CHECKIN_RESTORABLE_FOR_MS,
  JOURNEY_RESTORABLE_FOR_MS
} from '../../utils/restorablePeriods.ts';
import reviseCheckin from '../../utils/reviseCheckin.ts';
import sendArrivals from '../../utils/sendArrivals.ts';
import { journeyMilestonesUndoScope } from '../../utils/undoScopes.ts';
import {
  forgetVisitedPage,
  keepVisitedPage
} from '../../utils/visitedPages.ts';
import MapLinkChip from '../chapters/MapLinkChip.tsx';
import ConfirmDeleteDialog from '../common/ConfirmDeleteDialog.tsx';
import DeleteMenuItem from '../common/DeleteMenuItem.tsx';
import Link from '../common/Link.tsx';
import NoContents from '../common/NoContents.tsx';
import QuietJourneyDialog from '../common/QuietJourneyDialog.tsx';
import SaveStatusIcon from '../common/SaveStatusIcon.tsx';
import CheckinHeading from './CheckinHeading.tsx';
import CheckinImageStrip from './CheckinImageStrip.tsx';
import CheckinNoteField, { type SaveNote } from './CheckinNoteField.tsx';
import DateTimeField from './DateTimeField.tsx';
import EditCheckinDialog from './EditCheckinDialog.tsx';
import EditJourneyDialog from './EditJourneyDialog.tsx';
import EndJourneyDialog from './EndJourneyDialog.tsx';
import JourneyMap from './JourneyMap.tsx';
import PinPickerDialog from './PinPickerDialog.tsx';

const DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'long',
  day: 'numeric'
};

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit'
};

const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
};

type Props = {
  journey: Journey;
  chapter: Chapter | null;
  // Deleting a map nullifies the journeys on it, so the journey outlives it.
  map: AppMap | null;
  pins: Pin[];
  quietSince: string | null;
};

export default function JourneyDetailView({
  journey,
  chapter,
  map,
  pins,
  quietSince
}: Props) {
  const dictionary = useDictionary();
  const showUndo = useUndoSnackbar();
  const { lang } = useParams<{ lang: string }>();
  const formatLocal = useLocalDateTime();
  const router = useRouter();
  const { uid } = useContext(AuthContext);

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  // router.refresh() cannot be awaited, so the journey prop still reads as
  // unfinished for a moment after the request succeeds.
  const [ended, setEnded] = useState(false);
  const { writingId, write } = useWriteJourneyChapter();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState<JourneyCheckin | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [savingCheckinIds, setSavingCheckinIds] = useState<ReadonlySet<number>>(
    () => new Set()
  );
  const [pendingPin, setPendingPin] = useState<Pin | null>(null);
  const [pendingTime, setPendingTime] = useState('');
  const [latestTime, setLatestTime] = useState('');
  const [addingCheckin, setAddingCheckin] = useState(false);

  const [checkins, setCheckins] = useState(journey.checkins);
  const checkinsRef = useRef(journey.checkins);
  const saveQueuesRef = useRef(new Map<number, Promise<boolean>>());
  const [arrivals, setArrivals] = useState<[number, Arrival][]>([]);
  const [arrivalSends, setArrivalSends] = useState(0);
  const removingCheckinIdsRef = useRef(new Set<number>());
  const requestKeysRef = useRef(new Map<number, string>());

  const trail = decodePath(journey.encoded_path);

  const sortedCheckins = checkins.toSorted(
    (a, b) => a.checked_in_at.localeCompare(b.checked_in_at) || a.id - b.id
  );

  const checkinSpots = visitedSpots(checkins);

  const mapCenter = map
    ? { latitude: map.latitude, longitude: map.longitude }
    : undefined;

  const usedPinIds = new Set(checkins.map((checkin) => checkin.pin_id));

  const unsentCheckins = arrivals.flatMap(([pinId, { arrivedAt }]) => {
    const pin = pins.find(({ id }) => id === pinId);
    const recorded = checkins.some(
      (checkin) =>
        checkin.pin_id === pinId &&
        Date.parse(checkin.checked_in_at) === Date.parse(arrivedAt)
    );

    return pin && !recorded ? [{ pin, arrivedAt }] : [];
  });
  const checkinCount = sortedCheckins.length + unsentCheckins.length;

  const milestones = journey.milestones.map((milestone) => ({
    id: milestone.id,
    name: milestone.name,
    latitude: milestone.latitude,
    longitude: milestone.longitude,
    visited: usedPinIds.has(milestone.pin_id)
  }));

  // A reached milestone already has a check-in pin at the same place.
  const pendingMilestones = milestones.filter(
    (milestone) => !milestone.visited
  );

  const visitedMilestones = milestones.length - pendingMilestones.length;

  const milestoneProgress =
    milestones.length > 0 ? (visitedMilestones / milestones.length) * 100 : 0;

  const persistCheckin = async (
    checkinId: number,
    paramsFor: (latest: JourneyCheckin) => CheckinParams,
    notify: boolean
  ): Promise<boolean> => {
    const latest = checkinsRef.current.find(
      (existing) => existing.id === checkinId
    );

    if (!latest) {
      return false;
    }

    const { success, data, error } = await reviseCheckin(
      journey.id,
      latest,
      paramsFor
    );

    if (data) {
      checkinsRef.current = checkinsRef.current.map((existing) =>
        existing.id === data.id ? data : existing
      );
      setCheckins(checkinsRef.current);
    }

    if (!success && notify) {
      enqueueSnackbar(error ?? dictionary['an error occurred'], {
        variant: 'error'
      });
    }

    return success;
  };

  const saveCheckin = (
    checkin: JourneyCheckin,
    paramsFor: (latest: JourneyCheckin) => CheckinParams,
    { notify = true }: { notify?: boolean } = {}
  ): Promise<boolean> => {
    const persist = () => persistCheckin(checkin.id, paramsFor, notify);
    const queued = (
      saveQueuesRef.current.get(checkin.id) ?? Promise.resolve()
    ).then(persist, persist);

    saveQueuesRef.current.set(checkin.id, queued);
    setSavingCheckinIds((ids) => new Set(ids).add(checkin.id));

    const settle = () => {
      if (saveQueuesRef.current.get(checkin.id) !== queued) {
        return;
      }

      saveQueuesRef.current.delete(checkin.id);
      setSavingCheckinIds((ids) => {
        const next = new Set(ids);
        next.delete(checkin.id);
        return next;
      });
    };
    queued.then(settle, settle);

    return queued;
  };

  const handleAttachImage = async (checkin: JourneyCheckin, image: Image) => {
    await saveCheckin(checkin, (latest) => ({
      image_ids: [...latest.images.map((existing) => existing.id), image.id]
    }));
  };

  const handleRemoveImage = (
    checkin: JourneyCheckin,
    imageId: number
  ): Promise<boolean> => {
    return saveCheckin(checkin, (latest) => ({
      image_ids: latest.images
        .filter((existing) => existing.id !== imageId)
        .map((existing) => existing.id)
    }));
  };

  const handleSaveNote: SaveNote = (checkin, noteFor) => {
    return saveCheckin(checkin, ({ note }) => ({ note: noteFor(note) }), {
      notify: false
    });
  };

  const saveChanges = (
    checkin: JourneyCheckin,
    changes: CheckinParams
  ): Promise<boolean> =>
    saveCheckin(checkin, () => changes).catch(() => {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      return false;
    });

  const handleEdit = (checkin: JourneyCheckin) => {
    if (removingCheckinIdsRef.current.has(checkin.id)) {
      return;
    }

    setEditing(checkin);
    setEditOpen(true);
  };

  const handleSelectPin = (pin: Pin) => {
    setPickerOpen(false);
    setPendingPin(pin);
    setLatestTime(journey.finished_at ?? new Date().toISOString());

    const last = sortedCheckins.at(-1);
    const seed =
      last?.checked_in_at ??
      journey.finished_at ??
      journey.started_at ??
      new Date().toISOString();

    setPendingTime(toDatetimeLocal(seed));
  };

  const timeRange = {
    min: journey.started_at ? toDatetimeLocal(journey.started_at) : undefined,
    max: latestTime && toDatetimeLocal(latestTime)
  };

  const handleClosePending = () => {
    if (!addingCheckin) {
      setPendingPin(null);
    }
  };

  const handleConfirmCheckin = async () => {
    if (!pendingPin) {
      return;
    }

    const checkedInAt = fromDatetimeLocal(
      pendingTime,
      sortedCheckins.at(-1)?.checked_in_at,
      journey.started_at,
      journey.finished_at
    );

    const requestKey =
      requestKeysRef.current.get(pendingPin.id) ?? crypto.randomUUID();

    requestKeysRef.current.set(pendingPin.id, requestKey);
    setAddingCheckin(true);

    const { success, data, error, unconfirmed } = await addCheckin(
      journey.id,
      pendingPin.id,
      { checkedInAt, requestKey }
    ).catch(() => ({
      success: false,
      data: null,
      error: undefined,
      unconfirmed: true
    }));

    setAddingCheckin(false);

    if (!unconfirmed) {
      requestKeysRef.current.delete(pendingPin.id);
    }

    if (!success || !data) {
      enqueueSnackbar(error ?? dictionary['an error occurred'], {
        variant: 'error'
      });
      return;
    }

    checkinsRef.current = [...checkinsRef.current, data];
    setCheckins(checkinsRef.current);
    setPendingPin(null);

    if (Date.parse(data.checked_in_at) !== Date.parse(checkedInAt)) {
      saveChanges(data, { checked_in_at: checkedInAt });
    }
  };

  const handleRemoveCheckin = async (removed: JourneyCheckin) => {
    if (removingCheckinIdsRef.current.has(removed.id)) {
      return;
    }

    removingCheckinIdsRef.current.add(removed.id);

    const { success, error } = await removeCheckin(journey.id, removed.id)
      .catch(() => ({ success: false, error: undefined }))
      .finally(() => removingCheckinIdsRef.current.delete(removed.id));

    if (!success) {
      enqueueSnackbar(error ?? dictionary['an error occurred'], {
        variant: 'error'
      });
      return;
    }

    checkinsRef.current = checkinsRef.current.filter(
      (existing) => existing.id !== removed.id
    );
    setCheckins(checkinsRef.current);
    showUndo(
      dictionary['delete checkin success'],
      () => restoreCheckin(journey.id, removed.id),
      (restored) => {
        if (!restored) {
          return;
        }

        checkinsRef.current = [...checkinsRef.current, restored].toSorted(
          (a, b) =>
            a.checked_in_at.localeCompare(b.checked_in_at) || a.id - b.id
        );
        setCheckins(checkinsRef.current);
      },
      { restorableForMs: CHECKIN_RESTORABLE_FOR_MS }
    );
  };

  const trailMeters = trailDistanceMeters(trail);
  const trailKm = trailMeters > 0 ? (trailMeters / 1000).toFixed(1) : null;

  const started = Boolean(journey.started_at);
  const active = started && !journey.finished_at && !ended;

  const [quiet, setQuiet] = useState<QuietJourney | null>(null);
  const [endingQuiet, setEndingQuiet] = useState(false);
  const askedRef = useRef<number | null>(null);
  const journeyId = journey.id;

  const askIfQuiet = useEffectEvent((signedIn: string) => {
    setQuiet(
      quietJourney(
        journey,
        quietSince,
        Date.now(),
        storedJourneyTimes(signedIn, journey.id)
      )
    );
  });

  useEffect(() => {
    if (!uid || !active || askedRef.current === journeyId) {
      return;
    }

    askedRef.current = journeyId;
    askIfQuiet(uid);
  }, [uid, active, journeyId]);

  useResendWhenOnline(uid, async (signedIn) => {
    const showArrivals = () =>
      setArrivals([...loadArrivals(signedIn, journeyId)]);

    showArrivals();
    setArrivalSends((sends) => sends + 1);

    await sendArrivals(signedIn, journeyId, (recorded) => {
      if (!checkinsRef.current.some(({ id }) => id === recorded.id)) {
        checkinsRef.current = [...checkinsRef.current, recorded];
        setCheckins(checkinsRef.current);
      }

      showArrivals();
    });

    showArrivals();
    setArrivalSends((sends) => sends - 1);
  });

  useEffect(() => {
    if (uid && journey.finished_at) {
      deleteTrail(uid, journey.id);
      deletePaused(uid, journey.id);
    }
  }, [uid, journey.id, journey.finished_at]);

  const handleEnd = async (): Promise<boolean> => {
    const { success, error, gone } = await finishJourney(
      journey.id,
      uid
        ? sendablePath(restoreTrail(uid, journey.id, journey.encoded_path))
        : ''
    ).catch(() => ({ success: false, error: undefined, gone: false }));

    if (!success && !gone) {
      enqueueSnackbar(error ?? dictionary['an error occurred'], {
        variant: 'error'
      });
      return false;
    }

    if (uid && !gone) {
      deleteTrail(uid, journey.id);
      deletePaused(uid, journey.id);
    }

    endUndoScope(journeyMilestonesUndoScope(journey.id));
    keepVisitedPage(`/${lang}/journeys`);
    keepVisitedPage(`/${lang}/journeys/${journey.id}`);
    setEnded(true);
    setEndOpen(false);
    router.refresh();

    return true;
  };

  const handleEndQuiet = async () => {
    setEndingQuiet(true);

    const ended = await handleEnd();

    setEndingQuiet(false);

    if (ended) {
      setQuiet(null);
    }
  };

  const handleKeepQuiet = () => {
    if (uid) {
      saveKeptOpenAt(uid, journey.id);
    }

    setQuiet(null);
  };

  const handleSavePeriod = async (
    startedAt: string,
    finishedAt: string
  ): Promise<boolean> => {
    const { success, error } = await changeJourneyPeriod(
      journey.id,
      startedAt,
      finishedAt
    ).catch(() => ({ success: false, error: undefined }));

    if (!success) {
      enqueueSnackbar(error ?? dictionary['an error occurred'], {
        variant: 'error'
      });
      return false;
    }

    keepVisitedPage(`/${lang}/journeys`);
    keepVisitedPage(`/${lang}/journeys/${journey.id}`);
    router.refresh();

    return true;
  };

  const handleDeleteConfirm = async () => {
    const result = await deleteJourney(journey.id).catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete journey failed'], {
        variant: 'error'
      });
      return;
    }

    forgetVisitedPage(`/journeys/${journey.id}`);
    showUndo(
      dictionary['delete journey success'],
      () => restoreJourney(journey.id),
      undefined,
      { restorableForMs: JOURNEY_RESTORABLE_FOR_MS }
    );
    setDeleteOpen(false);
    router.replace(`/${lang}/journeys`);
  };

  const formatDay = (value: string) => formatLocal(value, DAY_OPTIONS);

  const formatTime = (value: string) => formatLocal(value, TIME_OPTIONS);

  const formatDateTime = (value: string) =>
    formatLocal(value, DATE_TIME_OPTIONS);

  const checkinTimes = [
    ...checkins.map(({ checked_in_at }) => checked_in_at),
    ...unsentCheckins.map(({ arrivedAt }) => arrivedAt)
  ];
  const lastDay = journey.finished_at ?? checkinTimes.toSorted().at(-1);
  const formatCheckinTime =
    journey.started_at &&
    lastDay &&
    formatDay(journey.started_at) !== formatDay(lastDay)
      ? formatDateTime
      : formatTime;

  const startFormatted = journey.started_at
    ? formatDateTime(journey.started_at)
    : null;
  const finishFormatted = journey.finished_at
    ? formatDateTime(journey.finished_at)
    : null;
  const dateRangeText =
    startFormatted === LOCAL_DATE_TIME_PLACEHOLDER &&
    finishFormatted === LOCAL_DATE_TIME_PLACEHOLDER
      ? LOCAL_DATE_TIME_PLACEHOLDER
      : [startFormatted, finishFormatted].filter(Boolean).join(' – ');

  return (
    <>
      <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
        <JourneyMap
          spots={checkinSpots}
          milestones={pendingMilestones}
          path={trail}
          fallbackCenter={mapCenter}
          height={{ xs: 260, sm: 320 }}
        />

        <Box sx={{ p: { xs: 2.5, sm: 4 } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <MapLinkChip
                map={map}
                mapDeleted={journey.map_id === null}
                locale={lang}
              />
            </Box>
            <IconButton
              size="small"
              aria-label={dictionary.more}
              onClick={(event) => setMenuAnchor(event.currentTarget)}
            >
              <MoreVert fontSize="small" />
            </IconButton>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <Typography variant="h6" component="h2">
              {journey.started_at
                ? formatDay(journey.started_at)
                : dictionary['untitled journey']}
            </Typography>
            {active && (
              <Chip
                size="small"
                color="primary"
                label={dictionary['in progress']}
              />
            )}
            {!started && <Chip size="small" label={dictionary.planned} />}
          </Box>

          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 3
            }}
          >
            {dateRangeText}
          </Typography>

          <Stack
            direction="row"
            divider={<Divider orientation="vertical" flexItem />}
            spacing={2}
          >
            <Stack
              sx={{
                justifyContent: 'center'
              }}
            >
              <Typography
                variant="h6"
                align="center"
                sx={{
                  fontWeight: 'bold'
                }}
              >
                {checkinCount}
              </Typography>
              <Typography
                variant="subtitle2"
                align="center"
                sx={{
                  color: 'text.secondary'
                }}
              >
                {dictionary.checkins}
              </Typography>
            </Stack>

            {trailKm && (
              <Stack
                sx={{
                  justifyContent: 'center'
                }}
              >
                <Typography
                  variant="h6"
                  align="center"
                  sx={{
                    fontWeight: 'bold'
                  }}
                >
                  {trailKm}
                </Typography>
                <Typography
                  variant="subtitle2"
                  align="center"
                  sx={{
                    color: 'text.secondary'
                  }}
                >
                  {dictionary.km}
                </Typography>
              </Stack>
            )}
          </Stack>

          {milestones.length > 0 && (
            <Box sx={{ mt: 3 }}>
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  mb: 1
                }}
              >
                <Typography variant="subtitle2" component="h3">
                  {dictionary.milestones}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary'
                  }}
                >
                  {visitedMilestones} / {milestones.length}
                </Typography>
              </Box>

              <LinearProgress
                variant="determinate"
                value={milestoneProgress}
                color="success"
                sx={{ height: 8, borderRadius: 4 }}
              />

              <Stack spacing={0.5} sx={{ mt: 1.5 }}>
                {milestones.map((milestone) => (
                  <Box
                    key={milestone.id}
                    sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
                  >
                    {milestone.visited ? (
                      <CheckCircle color="success" fontSize="small" />
                    ) : (
                      <RadioButtonUnchecked color="disabled" fontSize="small" />
                    )}
                    <Typography
                      variant="body2"
                      color={
                        milestone.visited ? 'text.primary' : 'text.secondary'
                      }
                      noWrap
                    >
                      {milestone.name}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </Box>
          )}

          <Divider sx={{ my: 3 }} />

          {checkinCount < 1 ? (
            <NoContents icon={Place} message={dictionary['no checkins']} />
          ) : (
            <Timeline
              sx={{
                p: 0,
                [`& .${timelineItemClasses.root}:before`]: {
                  flex: 0,
                  padding: 0
                }
              }}
            >
              {sortedCheckins.map((checkin, index) => (
                <TimelineItem key={checkin.id}>
                  <TimelineSeparator>
                    <TimelineDot color="primary">
                      <Place fontSize="small" />
                    </TimelineDot>
                    {index < checkinCount - 1 && <TimelineConnector />}
                  </TimelineSeparator>
                  <TimelineContent sx={{ py: '12px', px: 2 }}>
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 1
                      }}
                    >
                      <CheckinHeading
                        name={checkin.spot.name}
                        time={formatCheckinTime(checkin.checked_in_at)}
                      />

                      {checkin.origin === 'manual' && (
                        <IconButton
                          size="small"
                          aria-label={dictionary.edit}
                          onClick={() => handleEdit(checkin)}
                        >
                          <Edit fontSize="small" />
                        </IconButton>
                      )}

                      <IconButton
                        size="small"
                        aria-label={dictionary.delete}
                        onClick={() => handleRemoveCheckin(checkin)}
                      >
                        <Delete fontSize="small" />
                      </IconButton>
                    </Box>

                    <Box sx={{ mt: 0.5 }}>
                      <CheckinNoteField
                        checkin={checkin}
                        onSave={handleSaveNote}
                      />
                    </Box>

                    <Box sx={{ mt: 1 }}>
                      <CheckinImageStrip
                        checkin={checkin}
                        onAttach={handleAttachImage}
                        onRemove={handleRemoveImage}
                      />
                    </Box>
                  </TimelineContent>
                </TimelineItem>
              ))}
              {unsentCheckins.map(({ pin, arrivedAt }, index) => (
                <TimelineItem key={pin.id}>
                  <TimelineSeparator>
                    <TimelineDot color="primary">
                      <Place fontSize="small" />
                    </TimelineDot>
                    {index < unsentCheckins.length - 1 && <TimelineConnector />}
                  </TimelineSeparator>
                  <TimelineContent
                    sx={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 1,
                      py: '12px',
                      px: 2
                    }}
                  >
                    <CheckinHeading
                      name={pin.name}
                      time={formatCheckinTime(arrivedAt)}
                    />
                    <SaveStatusIcon
                      status={arrivalSends > 0 ? 'saving' : 'failed'}
                    />
                  </TimelineContent>
                </TimelineItem>
              ))}
            </Timeline>
          )}

          {started && map && pins.length > 0 && (
            <Button
              fullWidth
              variant="outlined"
              color="secondary"
              startIcon={<AddLocationAlt />}
              onClick={() => setPickerOpen(true)}
              sx={{ mt: checkinCount < 1 ? 3 : 1 }}
            >
              {dictionary['add checkin']}
            </Button>
          )}

          {active && (
            <Button
              fullWidth
              disableElevation
              variant="contained"
              color="success"
              startIcon={<Check />}
              onClick={() => setEndOpen(true)}
              sx={{ mt: 1 }}
            >
              {dictionary['end journey']}
            </Button>
          )}

          {/* Starting has to happen where the trail is recorded, so this only
              carries the reader to the map. */}
          {!started && map && (
            <Button
              fullWidth
              disableElevation
              variant="contained"
              color="secondary"
              startIcon={<DirectionsWalk />}
              component={Link}
              href={`/${lang}/maps/${map.id}`}
              sx={{ mt: 3 }}
            >
              {dictionary['start journey']}
            </Button>
          )}
        </Box>
      </Paper>

      {(chapter || map) && (
        <Card sx={{ mt: 2 }}>
          {chapter ? (
            <CardActionArea
              component={Link}
              href={`/${lang}/chapters/${chapter.id}`}
            >
              <CardContent
                sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}
              >
                <HistoryEdu color="action" />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="subtitle2" noWrap>
                    {chapter.title || dictionary['untitled chapter']}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary'
                    }}
                  >
                    {chapter.status === 'published'
                      ? dictionary.published
                      : dictionary['writing in progress']}
                  </Typography>
                </Box>
                <ChevronRight color="action" />
              </CardContent>
            </CardActionArea>
          ) : (
            <Box sx={{ p: { xs: 2.5, sm: 4 } }}>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                  mb: 2
                }}
              >
                {dictionary['not recorded as chapter']}
              </Typography>
              <Button
                fullWidth
                disableElevation
                variant="contained"
                color="secondary"
                startIcon={<HistoryEdu />}
                loading={writingId !== null}
                disabled={savingCheckinIds.size > 0}
                onClick={() => write(journey.id)}
              >
                {dictionary['record as chapter']}
              </Button>
            </Box>
          )}
        </Card>
      )}

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={() => setMenuAnchor(null)}
      >
        {journey.finished_at && (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setPeriodOpen(true);
            }}
          >
            <ListItemIcon>
              <Edit fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary.edit} />
          </MenuItem>
        )}
        <DeleteMenuItem
          onClick={() => {
            setMenuAnchor(null);
            setDeleteOpen(true);
          }}
        />
      </Menu>

      {journey.started_at && journey.finished_at && (
        <EditJourneyDialog
          open={periodOpen}
          startedAt={journey.started_at}
          finishedAt={journey.finished_at}
          checkinTimes={checkinTimes}
          onSave={handleSavePeriod}
          onClose={() => setPeriodOpen(false)}
        />
      )}

      <EndJourneyDialog
        open={endOpen}
        onClose={() => setEndOpen(false)}
        onEnd={async () => {
          await handleEnd();
        }}
      />

      <QuietJourneyDialog
        quiet={active ? quiet : null}
        loading={endingQuiet}
        onContinue={handleKeepQuiet}
        onEnd={handleEndQuiet}
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDeleteConfirm}
        title={dictionary['sure to delete journey']}
      />

      <PinPickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handleSelectPin}
        pins={pins}
        usedPinIds={usedPinIds}
      />

      {editing && (
        <EditCheckinDialog
          key={editing.id}
          open={editOpen}
          checkin={editing}
          startedAt={journey.started_at}
          finishedAt={journey.finished_at}
          pins={pins}
          usedPinIds={
            new Set(
              checkins
                .filter(({ id }) => id !== editing.id)
                .map((checkin) => checkin.pin_id)
            )
          }
          onSave={(changes) => saveChanges(editing, changes)}
          onClose={() => setEditOpen(false)}
          onExited={() => setEditing(null)}
        />
      )}

      <Dialog
        open={Boolean(pendingPin)}
        onClose={handleClosePending}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>{dictionary['add checkin']}</DialogTitle>
        <DialogContent>
          <Typography variant="subtitle1" sx={{ mb: 2 }}>
            {pendingPin?.name}
          </Typography>
          <DateTimeField
            label={dictionary['checkin time']}
            value={pendingTime}
            range={timeRange}
            disabled={addingCheckin}
            onChange={setPendingTime}
          />
        </DialogContent>
        <DialogActions>
          <Button
            color="inherit"
            disabled={addingCheckin}
            onClick={handleClosePending}
          >
            {dictionary.cancel}
          </Button>
          <Button
            variant="contained"
            loading={addingCheckin}
            disabled={!isWithinRange(pendingTime, timeRange)}
            onClick={handleConfirmCheckin}
          >
            {dictionary.add}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
