'use client';

import type {
  AppMap,
  Image,
  Journey,
  JourneyCheckin,
  Milestone,
  Pin
} from '@qoodish/api-contract';
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import {
  addCheckin,
  addMilestone as addMilestoneAction,
  type CheckinParams,
  deleteJourney,
  finishJourney,
  initJourney,
  removeCheckin as removeCheckinAction,
  removeMilestone as removeMilestoneAction,
  restoreCheckin as restoreCheckinAction,
  restoreJourney,
  restoreMilestone as restoreMilestoneAction,
  saveJourneyPath,
  startJourney
} from '../actions/journeys.ts';
import type { SaveNote } from '../components/journeys/CheckinNoteField.tsx';
import AuthContext from '../context/AuthContext.ts';
import {
  automaticCheckins,
  beginCheckin,
  type CheckinOutcome,
  forgetCheckins,
  releaseGoneCheckins,
  settleCheckin,
  unansweredArrivals
} from '../utils/automaticCheckins.ts';
import {
  forgetArrival,
  keepArrival,
  loadArrivals
} from '../utils/checkinArrivalStorage.ts';
import {
  PATH_SYNC_INTERVAL_MS,
  shouldSyncPath
} from '../utils/journeyPathSync.ts';
import {
  deletePaused,
  loadPaused,
  savePaused
} from '../utils/journeyPauseStorage.ts';
import {
  idleSince,
  imageIdsWith,
  imageIdsWithout,
  isEmptyPlan,
  isInactive,
  isRecording,
  lastRecordedAt,
  type RemainingSpots,
  remainingSpots,
  withCheckin,
  withDepartures,
  withMilestoneAt,
  withoutCheckin,
  withoutDeparture,
  withReplacedCheckin
} from '../utils/journeyState.ts';
import type { JourneyPathPoint } from '../utils/journeyTracking.ts';
import {
  CHECKIN_MAX_ACCURACY_METERS,
  departedSpots,
  MOVING_SAMPLE_MIN_INTERVAL_MS,
  nextHighAccuracy,
  type PreviousFix,
  type StationaryAnchor,
  type TrackingFix,
  trackPosition
} from '../utils/journeyTracking.ts';
import {
  aheadOfSaved,
  deleteTrail,
  loadTrailSavedAt,
  restoreTrail,
  saveTrail,
  undatedTrail
} from '../utils/journeyTrailStorage.ts';
import { sendablePath } from '../utils/polyline.ts';
import {
  type QuietJourney,
  quietJourney,
  storedJourneyTimes
} from '../utils/quietJourneys.ts';
import reviseCheckin from '../utils/reviseCheckin.ts';
import { retryUnconfirmed } from '../utils/unconfirmedRetry.ts';
import useResendWhenOnline from './useResendWhenOnline.ts';

const CHECKIN_VIBRATION_MS = 30;

const UNCONFIRMED_CHECKIN_RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

const INACTIVITY_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const INITIAL_POSITION_TIMEOUT_MS = 15000;
const LOCATING_LIMIT_MS = 60000;

const HIGH_ACCURACY_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 10000
};

const LOW_ACCURACY_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  maximumAge: 60000
};

// A fix that never resolves would otherwise stall the sampling loop.
const SAMPLE_TIMEOUT_MS = 30000;

// Every write serialises the whole trail, so writing on each point makes the
// cost grow with the journey inside the position callback. The store only has
// to survive a reload, and a flush before the page goes away covers that.
const TRAIL_SAVE_INTERVAL_MS = 15000;

export type PauseReason = 'permission' | 'inactivity';

export type RemovedMilestone = {
  journeyId: number;
  milestone: Milestone;
  index: number;
  journeyDeleted: boolean;
};

type ActionResult<T> = {
  success: boolean;
  data?: T | null;
  error?: string;
  gone?: boolean;
  retry?: boolean;
};

const unanswered: ActionResult<never> = { success: false };

type PathSync = {
  unsynced: boolean;
  sending: boolean;
  lastSyncedAt: number;
  requested: boolean;
  refusedJourneyId: number | null;
  active: boolean;
  wake: (() => void) | null;
};

const freshPathSync = (): PathSync => ({
  unsynced: false,
  sending: false,
  lastSyncedAt: 0,
  requested: false,
  refusedJourneyId: null,
  active: true,
  wake: null
});

const retryWait = (state: PathSync, ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);

    state.wake = () => {
      clearTimeout(timer);
      resolve();
    };
  }).finally(() => {
    state.wake = null;
  });

type Args = {
  map: AppMap;
  pins: Pin[];
  initialJourney: Journey | null;
  quietSince: string | null;
  canRecord: boolean;
  onCheckin: (pin: Pin) => void;
  onCheckinFailed: (pin: Pin) => void;
  onPosition: (position: GeolocationPosition) => void;
  onLocationError: () => void;
  onPaused: (reason: PauseReason) => void;
  onQuiet: (quiet: QuietJourney) => void;
  onError: (message?: string | null) => void;
};

type FinishedJourney = {
  journey: Journey;
  trail: JourneyPathPoint[];
};

export default function useJourney({
  map,
  pins,
  initialJourney,
  quietSince,
  canRecord,
  onCheckin,
  onCheckinFailed,
  onPosition,
  onLocationError,
  onPaused,
  onQuiet,
  onError
}: Args) {
  const { uid, authenticated, setSignInRequired } = useContext(AuthContext);

  const [journey, setJourney] = useState<Journey | null>(initialJourney);
  const journeyRef = useRef<Journey | null>(initialJourney);

  const trailRef = useRef<JourneyPathPoint[]>([]);
  const [trail, setTrail] = useState<JourneyPathPoint[]>([]);

  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [visible, setVisible] = useState(true);
  const [locating, setLocating] = useState(false);
  const locatingRef = useRef(false);
  const [highAccuracy, setHighAccuracy] = useState(true);
  const [stationary, setStationary] = useState(false);
  const stationaryRef = useRef(false);
  const anchorRef = useRef<StationaryAnchor | null>(null);
  const lastFixRef = useRef<PreviousFix | null>(null);
  const sampleIntervalRef = useRef(MOVING_SAMPLE_MIN_INTERVAL_MS);
  const lastPositionAtRef = useRef<number | null>(null);

  const checkinsRef = useRef(automaticCheckins());
  const checkinSavesRef = useRef(new Map<number, Promise<unknown>>());

  // resume and start hand a fix to processPosition after awaiting the device,
  // which can take the best part of a minute; a router refresh landing in that
  // window must not leave the check-in decision judging a stale spot list.
  // The copy runs as a layout effect so it lands in the commit itself: a
  // geolocation callback is a task, and no task can run before the commit
  // finishes, whereas one can arrive ahead of a passive effect.
  const pinsRef = useRef(pins);

  useLayoutEffect(() => {
    pinsRef.current = pins;
    releaseGoneCheckins(checkinsRef.current);
  }, [pins]);

  const remainingRef = useRef<RemainingSpots | null>(null);
  const departuresRef = useRef<ReadonlySet<number>>(new Set());
  const dismissedRef = useRef<ReadonlySet<number>>(new Set());

  const trailSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trailGainedAtRef = useRef<string | null>(null);
  const pathSyncRef = useRef<PathSync>(freshPathSync());

  const commitJourney = (next: Journey | null) => {
    if (next?.id !== journeyRef.current?.id) {
      forgetCheckins(checkinsRef.current);
      dismissedRef.current = new Set();
    }

    journeyRef.current = next;
    setJourney(next);
  };

  const discardTrailSave = useCallback(() => {
    if (trailSaveRef.current !== null) {
      clearTimeout(trailSaveRef.current);
      trailSaveRef.current = null;
    }

    trailGainedAtRef.current = null;
  }, []);

  const syncPath = useCallback((immediate: boolean) => {
    const state = pathSyncRef.current;

    if (immediate && state.sending) {
      state.requested = true;
      state.wake?.();
    }

    const sendable = () => {
      const current = journeyRef.current;

      if (
        (!state.active && !state.requested) ||
        !current?.started_at ||
        current.finished_at ||
        current.id === state.refusedJourneyId
      ) {
        return null;
      }

      return trailRef.current.length > 0 ? current : null;
    };

    if (!sendable() || !shouldSyncPath(state, Date.now(), { immediate })) {
      return;
    }

    state.sending = true;

    const send = async () => {
      for (;;) {
        const current = sendable();

        if (!current || !state.unsynced) {
          break;
        }

        state.requested = false;
        state.unsynced = false;

        const encoded = sendablePath(trailRef.current);

        if (encoded === null) {
          state.refusedJourneyId = current.id;
          break;
        }

        const result = await saveJourneyPath(current.id, encoded).catch(
          () => unanswered
        );

        if (result.success) {
          if (!state.requested) {
            break;
          }

          continue;
        }

        if (result.retry === false) {
          state.refusedJourneyId = current.id;
          break;
        }

        state.unsynced = true;

        if (!state.requested) {
          await retryWait(state, PATH_SYNC_INTERVAL_MS);
        }
      }

      state.sending = false;
      state.requested = false;
      state.lastSyncedAt = Date.now();
    };

    send();
  }, []);

  const flushTrail = useCallback(() => {
    const gainedAt = trailGainedAtRef.current;

    discardTrailSave();

    const current = journeyRef.current;

    if (gainedAt && uid && current) {
      saveTrail(uid, current.id, trailRef.current, gainedAt);
      syncPath(false);
    }
  }, [uid, discardTrailSave, syncPath]);

  const commitTrail = (points: JourneyPathPoint[]) => {
    trailRef.current = points;
    setTrail(points);

    trailGainedAtRef.current = new Date().toISOString();
    pathSyncRef.current.unsynced = true;

    if (trailSaveRef.current === null) {
      trailSaveRef.current = setTimeout(flushTrail, TRAIL_SAVE_INTERVAL_MS);
    }
  };

  useEffect(() => {
    const putAway = () => {
      flushTrail();
      syncPath(true);
    };

    const flush = () => {
      if (document.visibilityState === 'hidden') {
        putAway();
      }
    };

    // pagehide is the only one of the two a bfcache navigation guarantees,
    // and visibilitychange the only one backgrounding an app fires.
    window.addEventListener('pagehide', putAway);
    document.addEventListener('visibilitychange', flush);
    pathSyncRef.current.active = true;

    return () => {
      window.removeEventListener('pagehide', putAway);
      document.removeEventListener('visibilitychange', flush);
      putAway();
      pathSyncRef.current.active = false;
    };
  }, [flushTrail, syncPath]);

  const commitLocating = useCallback((next: boolean) => {
    locatingRef.current = next;
    setLocating(next);
  }, []);

  // A stationary anchor from before the gap would resume already backed off.
  const locateAgain = useCallback(() => {
    commitLocating(true);
    anchorRef.current = null;
    stationaryRef.current = false;
    setStationary(false);
    sampleIntervalRef.current = MOVING_SAMPLE_MIN_INTERVAL_MS;
  }, [commitLocating]);

  const commitPaused = useCallback(
    (next: boolean) => {
      pausedRef.current = next;
      setPaused(next);

      // The gap that led to an inactivity pause would still be there on
      // resume and would pause the journey again right away.
      if (!next) {
        lastPositionAtRef.current = null;
        lastFixRef.current = null;
        locateAgain();
      }

      const current = journeyRef.current;

      if (uid && current) {
        savePaused(uid, current.id, next);
      }
    },
    [uid, locateAgain]
  );

  const notifyPaused = useEffectEvent(onPaused);
  const notifyQuiet = useEffectEvent(onQuiet);
  const serverQuietSince = useEffectEvent(() => quietSince);

  // Must run before the watch effect below registers: a position delivered
  // while the stored trail is not yet hydrated would make commitTrail
  // overwrite it with a single fresh point.
  useEffect(() => {
    if (!uid) {
      return;
    }

    const current = journeyRef.current;

    if (current?.started_at && !current.finished_at) {
      const stored = restoreTrail(uid, current.id, current.encoded_path);
      trailRef.current = stored;
      setTrail(stored);

      const savedAt = loadTrailSavedAt(uid, current.id);
      const undated = undatedTrail(uid, current.id);

      const now = Date.now();
      const since = serverQuietSince();
      const asked = quietJourney(
        current,
        since,
        now,
        storedJourneyTimes(uid, current.id)
      );
      const quiet = !undated && since !== null && idleSince(savedAt, now);

      if (aheadOfSaved(stored, current.encoded_path)) {
        pathSyncRef.current.unsynced = true;
        syncPath(true);
      }

      const storedPaused = loadPaused(uid, current.id);

      if (asked && !undated) {
        commitPaused(true);
        notifyQuiet(asked);
      } else if (asked) {
        pausedRef.current = storedPaused;
        setPaused(storedPaused);
        notifyQuiet(asked);
      } else if (quiet && !storedPaused) {
        commitPaused(true);
        notifyPaused('inactivity');
      } else {
        pausedRef.current = storedPaused;
        setPaused(storedPaused);
      }
    }
  }, [uid, syncPath, commitPaused]);

  const commitCheckin = (journeyId: number, next: JourneyCheckin) => {
    const latest = journeyRef.current;

    if (!latest || latest.id !== journeyId) {
      return;
    }

    commitJourney(withReplacedCheckin(latest, next));
  };

  const mutateCheckin = (
    checkin: JourneyCheckin,
    paramsFor: (latest: JourneyCheckin) => CheckinParams,
    { notify = true }: { notify?: boolean } = {}
  ): Promise<boolean> => {
    const current = journeyRef.current;

    if (!current) {
      return Promise.resolve(false);
    }

    const persist = async () => {
      const { success, data, error } = await reviseCheckin(
        current.id,
        findLatestCheckin(checkin),
        paramsFor
      );

      if (data) {
        commitCheckin(current.id, data);
      }

      if (!success && notify) {
        onError(error ?? null);
      }

      return success;
    };
    const previous =
      checkinSavesRef.current.get(checkin.id) ?? Promise.resolve();
    const saved = previous.then(persist, persist);

    checkinSavesRef.current.set(checkin.id, saved);

    return saved;
  };

  const findLatestCheckin = (checkin: JourneyCheckin) => {
    return (
      journeyRef.current?.checkins.find(
        (existing) => existing.id === checkin.id
      ) ?? checkin
    );
  };

  const attachCheckinImage = async (checkin: JourneyCheckin, image: Image) => {
    await mutateCheckin(checkin, (latest) => ({
      image_ids: imageIdsWith(latest.images, image.id)
    }));
  };

  const removeCheckinImage = (
    checkin: JourneyCheckin,
    imageId: number
  ): Promise<boolean> => {
    return mutateCheckin(checkin, (latest) => ({
      image_ids: imageIdsWithout(latest.images, imageId)
    }));
  };

  const updateCheckinNote: SaveNote = (checkin, noteFor) => {
    return mutateCheckin(checkin, ({ note }) => ({ note: noteFor(note) }), {
      notify: false
    });
  };

  const performCheckin = async (
    pin: Pin,
    reachedAt: number,
    { resend = false }: { resend?: boolean } = {}
  ) => {
    const current = journeyRef.current;

    if (!current) {
      return;
    }

    const arrival = beginCheckin(
      checkinsRef.current,
      pin.id,
      () => ({
        requestKey: crypto.randomUUID(),
        arrivedAt: new Date(reachedAt).toISOString()
      }),
      { now: Date.now(), resend }
    );

    if (!arrival) {
      return;
    }

    if (uid) {
      keepArrival(uid, current.id, pin.id, arrival);
    }

    departuresRef.current = withoutDeparture(departuresRef.current, pin.id);

    const result = await retryUnconfirmed(
      () =>
        addCheckin(current.id, pin.id, arrival).catch(() => ({
          success: false,
          data: null,
          unconfirmed: true
        })),
      {
        delays: UNCONFIRMED_CHECKIN_RETRY_DELAYS_MS,
        stopped: () => journeyRef.current?.id !== current.id
      }
    );

    if (uid && !result.unconfirmed) {
      forgetArrival(uid, current.id, pin.id, arrival);
    }

    const latest = journeyRef.current;

    if (!latest || latest.id !== current.id) {
      return;
    }

    const data = result.success ? result.data : null;
    const outcome: CheckinOutcome = data
      ? 'recorded'
      : result.unconfirmed
        ? 'unconfirmed'
        : 'gone' in result && result.gone
          ? 'gone'
          : 'refused';
    const { reportFailure } = settleCheckin(
      checkinsRef.current,
      pin.id,
      outcome,
      Date.now()
    );

    if (!data) {
      if (reportFailure) {
        onCheckinFailed(pin);
      }

      return;
    }

    commitJourney(withCheckin(latest, data));

    if ('vibrate' in navigator) {
      navigator.vibrate(CHECKIN_VIBRATION_MS);
    }

    onCheckin(pin);
  };

  useResendWhenOnline(uid, (signedIn) => {
    const current = journeyRef.current;

    if (!current) {
      return;
    }

    for (const [pinId, arrival] of loadArrivals(signedIn, current.id)) {
      checkinsRef.current.arrivals.set(pinId, arrival);
    }

    const pinIds = unansweredArrivals(checkinsRef.current, (pinId) =>
      pinsRef.current.some((pin) => pin.id === pinId)
    );

    for (const pinId of pinIds) {
      const pin = pinsRef.current.find((candidate) => candidate.id === pinId);

      if (pin) {
        performCheckin(pin, Date.now(), { resend: true });
      }
    }
  });

  const processPosition = (position: GeolocationPosition) => {
    onPosition(position);

    const current = journeyRef.current;

    if (!uid || !current?.started_at) {
      return;
    }

    lastPositionAtRef.current = Date.now();

    const fix: TrackingFix = {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracy: position.coords.accuracy,
      speed: position.coords.speed,
      timestamp: position.timestamp
    };

    if (fix.accuracy <= CHECKIN_MAX_ACCURACY_METERS) {
      commitLocating(false);
    }

    const remaining = remainingSpots(
      remainingRef.current,
      pinsRef.current,
      current.checkins,
      departuresRef.current,
      dismissedRef.current
    );

    departuresRef.current = withDepartures(
      departuresRef.current,
      departedSpots(fix, remaining.lingering)
    );
    remainingRef.current = remainingSpots(
      remaining,
      pinsRef.current,
      current.checkins,
      departuresRef.current,
      dismissedRef.current
    );

    const decision = trackPosition(
      {
        anchor: anchorRef.current,
        stationary: stationaryRef.current,
        previousFix: lastFixRef.current,
        lastTrailPoint: trailRef.current.at(-1) ?? null
      },
      fix,
      remainingRef.current.spots
    );

    lastFixRef.current = {
      latitude: fix.latitude,
      longitude: fix.longitude,
      timestamp: fix.timestamp
    };

    anchorRef.current = decision.anchor;
    stationaryRef.current = decision.stationary;
    setStationary(decision.stationary);
    sampleIntervalRef.current = decision.sampleIntervalMs;

    const settled = !locatingRef.current || trailRef.current.length === 0;

    if (decision.extendTrail && settled) {
      commitTrail([
        ...trailRef.current,
        { latitude: fix.latitude, longitude: fix.longitude }
      ]);
    }

    setHighAccuracy((enabled) =>
      nextHighAccuracy(enabled, decision.nearestMeters)
    );

    for (const pin of decision.reached) {
      performCheckin(pin, fix.timestamp);
    }

    syncPath(false);
  };

  // The geolocation watch and the sampling timer outlive the render that
  // registered them, so they deliver fixes through an effect event, which
  // always sees the latest committed callbacks without the watch having to
  // re-register every time they change. Event handlers call processPosition
  // directly, which effect events do not allow.
  const handlePosition = useEffectEvent(processPosition);

  // Losing the permission mid-journey must not cost the traveller their
  // milestones and check-ins, so recording only pauses.
  const handleError = useEffectEvent((error: GeolocationPositionError) => {
    // The watch stays live until the effect cleanup runs, so a second
    // error can arrive before it is torn down. The ref settles at once
    // where the state would not.
    if (pausedRef.current || error.code !== error.PERMISSION_DENIED) {
      return;
    }

    commitPaused(true);
    onPaused('permission');
  });

  const recording = isRecording(canRecord, journey, paused);

  const watching = recording && visible;

  useEffect(() => {
    const sync = () => {
      const shown = document.visibilityState === 'visible';

      setVisible(shown);

      if (shown) {
        locateAgain();
      }
    };

    sync();
    document.addEventListener('visibilitychange', sync);

    return () => document.removeEventListener('visibilitychange', sync);
  }, [locateAgain]);

  useEffect(() => {
    if (!watching || !locating) {
      return;
    }

    const timeoutId = setTimeout(() => {
      commitLocating(false);
      sampleIntervalRef.current = MOVING_SAMPLE_MIN_INTERVAL_MS;
    }, LOCATING_LIMIT_MS);

    return () => clearTimeout(timeoutId);
  }, [watching, locating, commitLocating]);

  // A journey left running overnight would keep the device fixing positions
  // for nothing, so a long gap without a fix stops it until the traveller
  // sets off again.
  useEffect(() => {
    if (!visible || !recording) {
      return;
    }

    const check = () => {
      if (!isInactive(lastPositionAtRef.current, Date.now())) {
        return;
      }

      const current = journeyRef.current;
      const stored =
        uid && current ? storedJourneyTimes(uid, current.id) : null;
      const asked =
        current && stored
          ? quietJourney(
              current,
              stored.trailSavedAt ?? lastRecordedAt(current),
              Date.now(),
              { ...stored, undated: stored.trailSavedAt === null }
            )
          : null;

      commitPaused(true);

      if (asked) {
        notifyQuiet(asked);
      } else {
        notifyPaused('inactivity');
      }
    };

    check();

    const intervalId = setInterval(check, INACTIVITY_CHECK_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [uid, visible, recording, commitPaused]);

  const notifyLocationError = useEffectEvent(onLocationError);
  const sampleAccuracy = highAccuracy
    ? HIGH_ACCURACY_OPTIONS
    : LOW_ACCURACY_OPTIONS;
  // Once located, only a moving traveller near an unvisited spot needs the
  // fix rate a continuous watch provides; everywhere else timed samples are
  // enough.
  const sampling =
    locating || (highAccuracy && !stationary) ? null : sampleAccuracy;

  useEffect(() => {
    if (!uid || !watching) {
      return;
    }

    if (!('geolocation' in navigator)) {
      notifyLocationError();
      return;
    }

    if (!sampling) {
      const watchId = navigator.geolocation.watchPosition(
        (position) => handlePosition(position),
        (error) => handleError(error),
        HIGH_ACCURACY_OPTIONS
      );

      return () => navigator.geolocation.clearWatch(watchId);
    }

    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;

    const options = { ...sampling, timeout: SAMPLE_TIMEOUT_MS };

    const schedule = () => {
      timeoutId = setTimeout(() => {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            if (!cancelled) {
              handlePosition(position);
              schedule();
            }
          },
          (error) => {
            if (!cancelled) {
              handleError(error);
              schedule();
            }
          },
          options
        );
      }, sampleIntervalRef.current);
    };

    // A watch or an earlier sample has only just run, so the first sample can
    // wait a full interval.
    schedule();

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [uid, watching, sampling]);

  const requestPosition = (): Promise<GeolocationPosition | null> => {
    if (!('geolocation' in navigator)) {
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (fix) => resolve(fix),
        () => resolve(null),
        { ...HIGH_ACCURACY_OPTIONS, timeout: INITIAL_POSITION_TIMEOUT_MS }
      );
    });
  };

  const pause = () => commitPaused(true);

  // Asking here rather than letting the watch ask keeps a refused resume from
  // reporting success and bouncing straight back to paused.
  const resume = async (): Promise<boolean> => {
    const position = await requestPosition();

    if (!position) {
      return false;
    }

    commitPaused(false);
    processPosition(position);

    return true;
  };

  const ensureJourney = async (): Promise<Journey | null> => {
    const current = journeyRef.current;

    if (current) {
      return current;
    }

    const { success, data, error } = await initJourney(map.id);

    if (!success || !data) {
      onError(error);
      return null;
    }

    commitJourney(data);

    return data;
  };

  const addMilestone = async (pin: Pin): Promise<boolean> => {
    if (!authenticated || !uid) {
      setSignInRequired(true);
      return false;
    }

    const current = await ensureJourney();

    if (!current) {
      return false;
    }

    if (current.milestones.some((existing) => existing.pin_id === pin.id)) {
      return true;
    }

    const { success, data, error } = await addMilestoneAction(
      current.id,
      pin.id
    );

    if (!success || !data) {
      onError(error);
      return false;
    }

    const latest = journeyRef.current;

    if (!latest || latest.id !== current.id) {
      return false;
    }

    commitJourney({ ...latest, milestones: [...latest.milestones, data] });
    return true;
  };

  // The permission prompt belongs to this tap rather than to the watch that
  // follows, so a refused journey never reaches the started state.
  const start = async (): Promise<boolean> => {
    if (!uid) {
      return false;
    }

    const position = await requestPosition();

    if (!position) {
      onLocationError();
      return false;
    }

    const current = await ensureJourney();

    if (!current) {
      return false;
    }

    const { success, data, error } = await startJourney(current.id);

    if (success && data) {
      commitJourney(data);
      commitPaused(false);
      processPosition(position);
      return true;
    }

    onError(error);
    return false;
  };

  const removeMilestone = async (
    milestone: Milestone
  ): Promise<RemovedMilestone | null> => {
    const current = journeyRef.current;

    if (!uid || !current) {
      return null;
    }

    const { success, error } = await removeMilestoneAction(
      current.id,
      milestone.id
    ).catch(() => unanswered);

    if (!success) {
      onError(error);
      return null;
    }

    const index = current.milestones.findIndex(
      (existing) => existing.id === milestone.id
    );
    const removed = {
      journeyId: current.id,
      milestone,
      index: index < 0 ? current.milestones.length : index,
      journeyDeleted: false
    };
    const latest = journeyRef.current;

    if (!latest || latest.id !== current.id) {
      return removed;
    }

    const next = {
      ...latest,
      milestones: latest.milestones.filter(
        (existing) => existing.id !== milestone.id
      )
    };

    if (isEmptyPlan(next)) {
      const { success: deleted, error: deleteError } = await deleteJourney(
        latest.id
      );

      if (deleted) {
        commitJourney(null);
        return { ...removed, journeyDeleted: true };
      }

      // Clearing a journey the server still holds would strand it: the next
      // milestone would open a second one for the same map.
      onError(deleteError);
    }

    commitJourney(next);
    return removed;
  };

  const restoreMilestone = async ({
    journeyId,
    milestone,
    index,
    journeyDeleted
  }: RemovedMilestone): Promise<ActionResult<Milestone>> => {
    if (journeyDeleted) {
      const revived = await restoreJourney(journeyId).catch(() => unanswered);

      if (!revived.success || !revived.data) {
        return { success: false, error: revived.error };
      }

      if (!journeyRef.current) {
        commitJourney(revived.data);
      }
    }

    const result = await restoreMilestoneAction(journeyId, milestone.id).catch(
      () => unanswered
    );
    const latest = journeyRef.current;

    if (!result.success || !result.data) {
      if (journeyDeleted) {
        const { success: deleted } = await deleteJourney(journeyId).catch(
          () => unanswered
        );

        if (deleted && journeyRef.current?.id === journeyId) {
          commitJourney(null);
        }
      }

      return result;
    }

    if (latest?.id === journeyId) {
      commitJourney(withMilestoneAt(latest, result.data, index));
    }

    return result;
  };

  const removeCheckin = async (
    target: JourneyCheckin
  ): Promise<number | null> => {
    const current = journeyRef.current;

    if (!uid || !current) {
      return null;
    }

    const { success, error } = await removeCheckinAction(
      current.id,
      target.id
    ).catch(() => unanswered);

    if (!success) {
      onError(error);
      return null;
    }

    const latest = journeyRef.current;

    if (latest?.id === current.id) {
      if (target.pin_id !== null) {
        dismissedRef.current = new Set(dismissedRef.current).add(target.pin_id);
        departuresRef.current = withoutDeparture(
          departuresRef.current,
          target.pin_id
        );
      }

      commitJourney(withoutCheckin(latest, target.id));
    }

    return current.id;
  };

  const restoreCheckin = async (
    journeyId: number,
    checkin: JourneyCheckin
  ): Promise<ActionResult<JourneyCheckin>> => {
    const result = await restoreCheckinAction(journeyId, checkin.id).catch(
      () => unanswered
    );
    const latest = journeyRef.current;

    if (result.success && result.data && latest?.id === journeyId) {
      commitJourney(withCheckin(latest, result.data));
    }

    return result;
  };

  const end = async (): Promise<FinishedJourney | null> => {
    const current = journeyRef.current;

    if (!uid || !current) {
      return null;
    }

    const points = trailRef.current;
    const result = await finishJourney(current.id, sendablePath(points)).catch(
      () => unanswered
    );
    const finished = result.gone ? current : result.data;

    if (!finished) {
      onError(result.error);
      return null;
    }

    // A pending write would put the finished trail straight back.
    discardTrailSave();

    if (!result.gone) {
      deleteTrail(uid, current.id);
      deletePaused(uid, current.id);
    }

    pathSyncRef.current.active = false;
    pathSyncRef.current = freshPathSync();
    commitJourney(null);
    trailRef.current = [];
    setTrail([]);
    pausedRef.current = false;
    setPaused(false);
    lastFixRef.current = null;
    anchorRef.current = null;
    stationaryRef.current = false;
    setStationary(false);
    sampleIntervalRef.current = MOVING_SAMPLE_MIN_INTERVAL_MS;

    return { journey: finished, trail: points };
  };

  return {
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
  };
}
