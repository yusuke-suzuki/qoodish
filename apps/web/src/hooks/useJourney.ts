'use client';

import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import type {
  AppMap,
  Image,
  Journey,
  JourneyCheckin,
  JourneyPathPoint,
  Milestone,
  Pin
} from '../../types/index.ts';
import {
  addCheckin,
  addMilestone as addMilestoneAction,
  deleteJourney,
  finishJourney,
  initJourney,
  removeCheckin as removeCheckinAction,
  removeMilestone as removeMilestoneAction,
  startJourney,
  updateCheckin
} from '../actions/journeys.ts';
import AuthContext from '../context/AuthContext.ts';
import {
  deletePaused,
  loadPaused,
  savePaused
} from '../utils/journeyPauseStorage.ts';
import {
  imageIdsWith,
  imageIdsWithout,
  isEmptyPlan,
  isInactive,
  isRecording,
  type RemainingSpots,
  remainingSpots,
  withDepartures,
  withoutCheckin,
  withoutDeparture,
  withReplacedCheckin
} from '../utils/journeyState.ts';
import {
  departedSpots,
  MOVING_SAMPLE_MIN_INTERVAL_MS,
  nextHighAccuracy,
  type PreviousFix,
  type StationaryAnchor,
  type TrackingFix,
  trackPosition
} from '../utils/journeyTracking.ts';
import {
  deleteTrail,
  loadTrail,
  saveTrail
} from '../utils/journeyTrailStorage.ts';
import { encodePath } from '../utils/polyline.ts';
import { retryUnconfirmed } from '../utils/unconfirmedRetry.ts';

const CHECKIN_VIBRATION_MS = 30;

const UNCONFIRMED_CHECKIN_RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

const INACTIVITY_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const INITIAL_POSITION_TIMEOUT_MS = 15000;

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

type Arrival = { requestKey: string; arrivedAt: string };

type Args = {
  map: AppMap;
  pins: Pin[];
  initialJourney: Journey | null;
  canRecord: boolean;
  onCheckin: (pin: Pin) => void;
  onCheckinFailed: (pin: Pin) => void;
  onPosition: (position: GeolocationPosition) => void;
  onLocationError: () => void;
  onPaused: (reason: PauseReason) => void;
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
  canRecord,
  onCheckin,
  onCheckinFailed,
  onPosition,
  onLocationError,
  onPaused,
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
  const [highAccuracy, setHighAccuracy] = useState(true);
  const [stationary, setStationary] = useState(false);
  const stationaryRef = useRef(false);
  const anchorRef = useRef<StationaryAnchor | null>(null);
  const lastFixRef = useRef<PreviousFix | null>(null);
  const sampleIntervalRef = useRef(MOVING_SAMPLE_MIN_INTERVAL_MS);
  const lastPositionAtRef = useRef<number | null>(null);

  const pendingCheckinsRef = useRef(new Set<number>());
  const failedCheckinsRef = useRef(new Set<number>());
  const goneCheckinsRef = useRef(new Set<number>());
  const arrivalsRef = useRef(new Map<number, Arrival>());

  // resume and start hand a fix to processPosition after awaiting the device,
  // which can take the best part of a minute; a router refresh landing in that
  // window must not leave the check-in decision judging a stale spot list.
  // The copy runs as a layout effect so it lands in the commit itself: a
  // geolocation callback is a task, and no task can run before the commit
  // finishes, whereas one can arrive ahead of a passive effect.
  const pinsRef = useRef(pins);

  useLayoutEffect(() => {
    pinsRef.current = pins;
    goneCheckinsRef.current.clear();
  }, [pins]);

  const remainingRef = useRef<RemainingSpots | null>(null);
  const departuresRef = useRef<ReadonlySet<number>>(new Set());

  const trailSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trailDirtyRef = useRef(false);

  const commitJourney = (next: Journey | null) => {
    if (next?.id !== journeyRef.current?.id) {
      pendingCheckinsRef.current.clear();
      failedCheckinsRef.current.clear();
      goneCheckinsRef.current.clear();
      arrivalsRef.current.clear();
    }

    journeyRef.current = next;
    setJourney(next);
  };

  const discardTrailSave = useCallback(() => {
    if (trailSaveRef.current !== null) {
      clearTimeout(trailSaveRef.current);
      trailSaveRef.current = null;
    }

    trailDirtyRef.current = false;
  }, []);

  const flushTrail = useCallback(() => {
    const dirty = trailDirtyRef.current;

    discardTrailSave();

    const current = journeyRef.current;

    if (dirty && uid && current) {
      saveTrail(uid, current.id, trailRef.current);
    }
  }, [uid, discardTrailSave]);

  const commitTrail = (points: JourneyPathPoint[]) => {
    trailRef.current = points;
    setTrail(points);

    trailDirtyRef.current = true;

    if (trailSaveRef.current === null) {
      trailSaveRef.current = setTimeout(flushTrail, TRAIL_SAVE_INTERVAL_MS);
    }
  };

  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') {
        flushTrail();
      }
    };

    // pagehide is the only one of the two a bfcache navigation guarantees,
    // and visibilitychange the only one backgrounding an app fires.
    window.addEventListener('pagehide', flushTrail);
    document.addEventListener('visibilitychange', flush);

    return () => {
      window.removeEventListener('pagehide', flushTrail);
      document.removeEventListener('visibilitychange', flush);
      flushTrail();
    };
  }, [flushTrail]);

  const commitPaused = useCallback(
    (next: boolean) => {
      pausedRef.current = next;
      setPaused(next);

      // The gap that led to an inactivity pause would still be there on
      // resume and would pause the journey again right away. A stationary
      // anchor from before the pause would resume already backed off.
      if (!next) {
        lastPositionAtRef.current = null;
        lastFixRef.current = null;
        anchorRef.current = null;
        stationaryRef.current = false;
        setStationary(false);
        sampleIntervalRef.current = MOVING_SAMPLE_MIN_INTERVAL_MS;
      }

      const current = journeyRef.current;

      if (uid && current) {
        savePaused(uid, current.id, next);
      }
    },
    [uid]
  );

  // Must run before the watch effect below registers: a position delivered
  // while the stored trail is not yet hydrated would make commitTrail
  // overwrite it with a single fresh point.
  useEffect(() => {
    if (!uid) {
      return;
    }

    const current = journeyRef.current;

    if (current?.started_at && !current.finished_at) {
      const stored = loadTrail(uid, current.id);
      trailRef.current = stored;
      setTrail(stored);

      const storedPaused = loadPaused(uid, current.id);
      pausedRef.current = storedPaused;
      setPaused(storedPaused);
    }
  }, [uid]);

  const commitCheckin = (journeyId: number, next: JourneyCheckin) => {
    const latest = journeyRef.current;

    if (!latest || latest.id !== journeyId) {
      return;
    }

    commitJourney(withReplacedCheckin(latest, next));
  };

  const mutateCheckin = async (
    checkin: JourneyCheckin,
    params: { image_ids?: number[]; note?: string | null }
  ): Promise<boolean> => {
    const current = journeyRef.current;

    if (!current) {
      return false;
    }

    const { success, data, error } = await updateCheckin(
      current.id,
      checkin.id,
      params
    );

    if (!success || !data) {
      onError(error ?? null);
      return false;
    }

    commitCheckin(current.id, data);
    return true;
  };

  const findLatestCheckin = (checkin: JourneyCheckin) => {
    return (
      journeyRef.current?.checkins.find(
        (existing) => existing.id === checkin.id
      ) ?? checkin
    );
  };

  const attachCheckinImage = async (checkin: JourneyCheckin, image: Image) => {
    const latest = findLatestCheckin(checkin);

    await mutateCheckin(checkin, {
      image_ids: imageIdsWith(latest.images, image.id)
    });
  };

  const removeCheckinImage = (
    checkin: JourneyCheckin,
    imageId: number
  ): Promise<boolean> => {
    const latest = findLatestCheckin(checkin);

    return mutateCheckin(checkin, {
      image_ids: imageIdsWithout(latest.images, imageId)
    });
  };

  const updateCheckinNote = (
    checkin: JourneyCheckin,
    note: string | null
  ): Promise<boolean> => {
    return mutateCheckin(checkin, { note });
  };

  const performCheckin = async (pin: Pin, reachedAt: number) => {
    const current = journeyRef.current;

    if (
      !current ||
      pendingCheckinsRef.current.has(pin.id) ||
      goneCheckinsRef.current.has(pin.id)
    ) {
      return;
    }

    pendingCheckinsRef.current.add(pin.id);
    departuresRef.current = withoutDeparture(departuresRef.current, pin.id);

    const arrival = arrivalsRef.current.get(pin.id) ?? {
      requestKey: crypto.randomUUID(),
      arrivedAt: new Date(reachedAt).toISOString()
    };

    arrivalsRef.current.set(pin.id, arrival);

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

    const latest = journeyRef.current;

    if (!latest || latest.id !== current.id) {
      return;
    }

    pendingCheckinsRef.current.delete(pin.id);

    if (!result.unconfirmed) {
      arrivalsRef.current.delete(pin.id);
    }

    const data = result.success ? result.data : null;

    if (!data) {
      if ('gone' in result && result.gone) {
        goneCheckinsRef.current.add(pin.id);
      }

      if (!failedCheckinsRef.current.has(pin.id)) {
        failedCheckinsRef.current.add(pin.id);
        onCheckinFailed(pin);
      }

      return;
    }

    failedCheckinsRef.current.delete(pin.id);

    commitJourney({ ...latest, checkins: [...latest.checkins, data] });

    if ('vibrate' in navigator) {
      navigator.vibrate(CHECKIN_VIBRATION_MS);
    }

    onCheckin(pin);
  };

  const resendArrivals = useEffectEvent(() => {
    if (!uid) {
      return;
    }

    for (const [pinId, arrival] of arrivalsRef.current) {
      const pin = pinsRef.current.find((candidate) => candidate.id === pinId);

      if (pin) {
        performCheckin(pin, Date.parse(arrival.arrivedAt));
      } else {
        arrivalsRef.current.delete(pinId);
      }
    }
  });

  useEffect(() => {
    const resend = () => resendArrivals();

    window.addEventListener('online', resend);

    return () => window.removeEventListener('online', resend);
  }, []);

  const processPosition = (position: GeolocationPosition) => {
    onPosition(position);

    const current = journeyRef.current;

    if (!uid || !current?.started_at) {
      return;
    }

    lastPositionAtRef.current = position.timestamp;

    const fix: TrackingFix = {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracy: position.coords.accuracy,
      speed: position.coords.speed,
      timestamp: position.timestamp
    };

    const remaining = remainingSpots(
      remainingRef.current,
      pinsRef.current,
      current.checkins,
      departuresRef.current
    );

    departuresRef.current = withDepartures(
      departuresRef.current,
      departedSpots(fix, remaining.lingering)
    );
    remainingRef.current = remainingSpots(
      remaining,
      pinsRef.current,
      current.checkins,
      departuresRef.current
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

    if (decision.extendTrail) {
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
    const sync = () => setVisible(document.visibilityState === 'visible');

    sync();
    document.addEventListener('visibilitychange', sync);

    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  const notifyPaused = useEffectEvent(onPaused);

  // A journey left running overnight would keep the device fixing positions
  // for nothing, so a long gap without a fix stops it until the traveller
  // sets off again.
  useEffect(() => {
    if (!visible || !recording) {
      return;
    }

    const check = () => {
      if (isInactive(lastPositionAtRef.current, Date.now())) {
        commitPaused(true);
        notifyPaused('inactivity');
      }
    };

    check();

    const intervalId = setInterval(check, INACTIVITY_CHECK_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [visible, recording, commitPaused]);

  const notifyLocationError = useEffectEvent(onLocationError);

  useEffect(() => {
    if (!uid || !watching) {
      return;
    }

    if (!('geolocation' in navigator)) {
      notifyLocationError();
      return;
    }

    // Only a moving traveller near an unvisited spot needs the fix rate a
    // continuous watch provides; everywhere else timed samples are enough.
    if (highAccuracy && !stationary) {
      const watchId = navigator.geolocation.watchPosition(
        (position) => handlePosition(position),
        (error) => handleError(error),
        HIGH_ACCURACY_OPTIONS
      );

      return () => navigator.geolocation.clearWatch(watchId);
    }

    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;

    const options: PositionOptions = {
      ...(highAccuracy ? HIGH_ACCURACY_OPTIONS : LOW_ACCURACY_OPTIONS),
      timeout: SAMPLE_TIMEOUT_MS
    };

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

    // The fix that switched the journey into sampling mode has just been
    // handled, so the first sample can wait a full interval.
    schedule();

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [uid, watching, highAccuracy, stationary]);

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

  const removeMilestone = async (milestone: Milestone) => {
    const current = journeyRef.current;

    if (!uid || !current) {
      return;
    }

    const { success, error } = await removeMilestoneAction(
      current.id,
      milestone.id
    );

    if (!success) {
      onError(error);
      return;
    }

    const latest = journeyRef.current;

    if (!latest || latest.id !== current.id) {
      return;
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
        return;
      }

      // Clearing a journey the server still holds would strand it: the next
      // milestone would open a second one for the same map.
      onError(deleteError);
    }

    commitJourney(next);
  };

  const removeCheckin = async (target: JourneyCheckin): Promise<boolean> => {
    const current = journeyRef.current;

    if (!uid || !current) {
      return false;
    }

    const { success, error } = await removeCheckinAction(current.id, target.id);

    if (!success) {
      onError(error);
      return false;
    }

    const latest = journeyRef.current;

    if (latest?.id === current.id) {
      commitJourney(withoutCheckin(latest, target.id));
    }

    return true;
  };

  const end = async (): Promise<FinishedJourney | null> => {
    const current = journeyRef.current;

    if (!uid || !current) {
      return null;
    }

    const points = trailRef.current;
    const { success, data, error } = await finishJourney(
      current.id,
      encodePath(points)
    );

    if (!success || !data) {
      onError(error);
      return null;
    }

    // A pending write would put the finished trail straight back.
    discardTrailSave();

    deleteTrail(uid, current.id);
    deletePaused(uid, current.id);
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

    return { journey: data, trail: points };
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
    removeCheckin,
    attachCheckinImage,
    removeCheckinImage,
    updateCheckinNote
  };
}
