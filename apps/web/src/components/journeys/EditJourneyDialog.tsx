'use client';

import { Stack } from '@mui/material';
import { useState, useTransition } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import {
  fromDatetimeLocal,
  isWithinRange,
  toDatetimeLocal
} from '../../utils/datetimeLocal.ts';
import AppDialog from '../common/AppDialog.tsx';
import DateTimeField from './DateTimeField.tsx';

type Props = {
  open: boolean;
  startedAt: string;
  finishedAt: string;
  checkinTimes: string[];
  onSave: (startedAt: string, finishedAt: string) => Promise<boolean>;
  onClose: () => void;
};

export default function EditJourneyDialog({
  open,
  startedAt,
  finishedAt,
  checkinTimes,
  onSave,
  onClose
}: Props) {
  const dictionary = useDictionary();

  const [start, setStart] = useState('');
  const [finish, setFinish] = useState('');
  const [latest, setLatest] = useState('');
  const [isPending, startTransition] = useTransition();

  const sortedTimes = checkinTimes.toSorted();
  const firstCheckin = sortedTimes.at(0);
  const lastCheckin = sortedTimes.at(-1);

  const startRange = {
    min: undefined,
    max: firstCheckin ? toDatetimeLocal(firstCheckin) : finish || latest
  };
  const finishRange = {
    min: lastCheckin ? toDatetimeLocal(lastCheckin) : start,
    max: latest
  };

  const handleEnter = () => {
    setStart(toDatetimeLocal(startedAt));
    setFinish(toDatetimeLocal(finishedAt));
    setLatest(
      toDatetimeLocal(new Date(Math.max(Date.now(), Date.parse(finishedAt))))
    );
  };

  const handleSave = () => {
    if (
      start === toDatetimeLocal(startedAt) &&
      finish === toDatetimeLocal(finishedAt)
    ) {
      onClose();
      return;
    }

    startTransition(async () => {
      const saved = await onSave(
        fromDatetimeLocal(start, startedAt, firstCheckin),
        fromDatetimeLocal(finish, finishedAt, lastCheckin)
      );

      if (saved) {
        onClose();
      }
    });
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      onEnter={handleEnter}
      title={dictionary['edit journey']}
      fullScreenOnMobile
      maxWidth="xs"
      dividers
      disableQuickDismiss
      disableClose={isPending}
      confirmAction={{
        label: dictionary.save,
        disabled:
          !isWithinRange(start, startRange) ||
          !isWithinRange(finish, finishRange),
        loading: isPending,
        onClick: handleSave
      }}
    >
      <Stack spacing={3}>
        <DateTimeField
          label={dictionary['journey start time']}
          value={start}
          range={startRange}
          disabled={isPending}
          onChange={setStart}
        />
        <DateTimeField
          label={dictionary['journey end time']}
          value={finish}
          range={finishRange}
          disabled={isPending}
          onChange={setFinish}
        />
      </Stack>
    </AppDialog>
  );
}
