'use client';

import { Button } from '@mui/material';
import { usePathname, useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useContext, useEffect, useRef, useState } from 'react';
import { finishJourney } from '../../actions/journeys.ts';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { endUndoScope } from '../../hooks/useUndoSnackbar.tsx';
import { deletePaused } from '../../utils/journeyPauseStorage.ts';
import {
  deleteTrail,
  forgetKeptOpenExcept,
  restoreTrail,
  saveKeptOpenAt
} from '../../utils/journeyTrailStorage.ts';
import { sendablePath } from '../../utils/polyline.ts';
import {
  askableOn,
  type OpenJourney,
  onJourneyScreen,
  type QuietJourney,
  quietJourneys,
  storedJourneyTimes
} from '../../utils/quietJourneys.ts';
import { journeyMilestonesUndoScope } from '../../utils/undoScopes.ts';
import { keepVisitedPage } from '../../utils/visitedPages.ts';
import Link from '../common/Link.tsx';
import QuietJourneyDialog from '../common/QuietJourneyDialog.tsx';

const CHECK_DELAY_MS = 2000;

const RECHECK_AFTER_HIDDEN_MS = 10 * 60 * 1000;

type OpenJourneys = { journeys: OpenJourney[] };

async function fetchOpenJourneys(): Promise<OpenJourneys | null> {
  const res = await fetch('/api/v1/me/journeys/open', { cache: 'no-store' });

  return res.ok ? ((await res.json()) as OpenJourneys) : null;
}

export default function QuietJourneyNotice() {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();
  const pathname = usePathname();
  const { authenticated, uid, isLoading } = useContext(AuthContext);

  const [quiet, setQuiet] = useState<QuietJourney[]>([]);
  const [shown, setShown] = useState<QuietJourney | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkedUid, setCheckedUid] = useState<string | null>(null);
  const [failedOn, setFailedOn] = useState<string | null>(null);

  const [reading, setReading] = useState(false);
  const uidRef = useRef(uid);

  useEffect(() => {
    uidRef.current = uid;
  }, [uid]);

  useEffect(() => {
    if (
      isLoading ||
      !authenticated ||
      !uid ||
      checkedUid === uid ||
      failedOn === pathname ||
      reading
    ) {
      return;
    }

    const timer = setTimeout(async () => {
      if (!navigator.onLine) {
        setFailedOn(pathname);
        return;
      }

      setReading(true);

      const open = await fetchOpenJourneys().catch(() => null);

      setReading(false);

      if (!open) {
        setFailedOn(pathname);
        return;
      }

      if (uidRef.current !== uid) {
        return;
      }

      forgetKeptOpenExcept(
        uid,
        open.journeys.map(({ journey }) => journey.id)
      );
      setCheckedUid(uid);
      setQuiet(
        quietJourneys(open.journeys, Date.now(), (journeyId) =>
          storedJourneyTimes(uid, journeyId)
        )
      );
    }, CHECK_DELAY_MS);

    return () => clearTimeout(timer);
  }, [authenticated, uid, isLoading, checkedUid, failedOn, pathname, reading]);

  if (quiet.some(({ journey }) => onJourneyScreen(pathname, journey))) {
    setQuiet(
      quiet.filter(({ journey }) => !onJourneyScreen(pathname, journey))
    );
  }

  if (shown && onJourneyScreen(pathname, shown.journey)) {
    setShown(null);
  }

  const next = shown
    ? null
    : (quiet.find(({ journey }) => askableOn(pathname, journey)) ?? null);

  if (next) {
    setShown(next);
  }

  useEffect(() => {
    let hiddenAt: number | null = null;

    const sync = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }

      if (
        hiddenAt !== null &&
        Date.now() - hiddenAt >= RECHECK_AFTER_HIDDEN_MS
      ) {
        setCheckedUid(null);
        setFailedOn(null);
      }

      hiddenAt = null;
    };

    const retry = () => setFailedOn(null);

    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', retry);

    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('online', retry);
    };
  }, []);

  if (checkedUid && uid !== checkedUid) {
    setCheckedUid(null);
    setQuiet([]);
    setShown(null);
  }

  const done = (journeyId: number) => {
    setQuiet((current) =>
      current.filter(({ journey }) => journey.id !== journeyId)
    );
    setShown(null);
  };

  const handleContinue = () => {
    if (!shown || !uid) {
      return;
    }

    saveKeptOpenAt(uid, shown.journey.id);
    done(shown.journey.id);
  };

  const handleEnd = async () => {
    if (!shown || !uid) {
      return;
    }

    const { journey } = shown;

    setLoading(true);

    const { success, error, gone } = await finishJourney(
      journey.id,
      sendablePath(restoreTrail(uid, journey.id, journey.encoded_path))
    ).catch(() => ({ success: false, error: undefined, gone: false }));

    setLoading(false);

    if (!success && !gone) {
      enqueueSnackbar(error ?? dictionary['an error occurred'], {
        variant: 'error'
      });
      return;
    }

    if (!gone) {
      deleteTrail(uid, journey.id);
      deletePaused(uid, journey.id);
      enqueueSnackbar(dictionary['journey ended'], {
        variant: 'success',
        action: (
          <Button
            component={Link}
            href={localePath(`/journeys/${journey.id}`)}
            color="inherit"
          >
            {dictionary['open journey']}
          </Button>
        )
      });
    }

    endUndoScope(journeyMilestonesUndoScope(journey.id));
    keepVisitedPage(localePath('/journeys'));
    keepVisitedPage(localePath(`/journeys/${journey.id}`));
    done(journey.id);
    router.refresh();
  };

  return (
    <QuietJourneyDialog
      quiet={shown}
      loading={loading}
      onContinue={handleContinue}
      onEnd={handleEnd}
    />
  );
}
