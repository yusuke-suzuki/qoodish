'use client';

import { Check } from '@mui/icons-material';
import { Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime from '../../hooks/useLocalDateTime.ts';
import { otherDialogShown } from '../../utils/dialogs.ts';
import type { QuietJourney } from '../../utils/quietJourneys.ts';
import AppDialog from './AppDialog.tsx';

const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
};

const OTHER_DIALOG_POLL_MS = 1000;

type Props = {
  quiet: QuietJourney | null;
  loading: boolean;
  onContinue: () => void;
  onEnd: () => void;
};

export default function QuietJourneyDialog({
  quiet,
  loading,
  onContinue,
  onEnd
}: Props) {
  const dictionary = useDictionary();
  const formatLocal = useLocalDateTime();

  const quietKey = quiet ? `${quiet.journey.id}:${quiet.since ?? ''}` : null;
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [lastShown, setLastShown] = useState<QuietJourney | null>(null);

  if (shownKey !== null && shownKey !== quietKey) {
    setShownKey(null);
  }

  if (quiet && quiet !== lastShown && quietKey === shownKey) {
    setLastShown(quiet);
  }

  useEffect(() => {
    if (!quietKey) {
      return;
    }

    const show = () => {
      if (otherDialogShown()) {
        return false;
      }

      setShownKey(quietKey);
      return true;
    };

    if (show()) {
      return;
    }

    const interval = setInterval(() => {
      if (show()) {
        clearInterval(interval);
      }
    }, OTHER_DIALOG_POLL_MS);

    return () => clearInterval(interval);
  }, [quietKey]);

  const mapName = lastShown?.journey.map?.name;
  const journeyName = mapName
    ? dictionary['journey on map'].replace('{map}', mapName)
    : dictionary['untitled journey'];
  const description = lastShown?.since
    ? dictionary['quiet journey description']
        .replace('{journey}', journeyName)
        .replace('{time}', formatLocal(lastShown.since, DATE_TIME_OPTIONS))
    : dictionary['quiet journey undated description'].replace(
        '{journey}',
        journeyName
      );

  return (
    <AppDialog
      open={quietKey !== null && shownKey === quietKey}
      onClose={onContinue}
      title={dictionary['quiet journey title']}
      maxWidth="xs"
      disableClose={loading}
      disableQuickDismiss
      cancelLabel={dictionary['keep journey going']}
      confirmAction={{
        label: dictionary['end journey'],
        color: 'success',
        startIcon: <Check />,
        loading,
        onClick: onEnd
      }}
    >
      <Typography variant="body2">{description}</Typography>
    </AppDialog>
  );
}
