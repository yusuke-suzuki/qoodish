'use client';

import { Stack, Typography } from '@mui/material';
import type { JourneyCheckin, Pin } from '@qoodish/api-contract';
import { type FormEvent, useState, useTransition } from 'react';
import type { CheckinParams } from '../../actions/journeys.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import {
  fromDatetimeLocal,
  isWithinRange,
  toDatetimeLocal
} from '../../utils/datetimeLocal.ts';
import AppDialog from '../common/AppDialog.tsx';
import CheckinTimeField from './CheckinTimeField.tsx';
import PinAutocomplete from './PinAutocomplete.tsx';

type Props = {
  open: boolean;
  checkin: JourneyCheckin;
  startedAt: string | null;
  finishedAt: string | null;
  pins: Pin[];
  usedPinIds: Set<number | null>;
  onSave: (changes: CheckinParams) => Promise<boolean>;
  onClose: () => void;
  onExited: () => void;
};

export default function EditCheckinDialog({
  open,
  checkin,
  startedAt,
  finishedAt,
  pins,
  usedPinIds,
  onSave,
  onClose,
  onExited
}: Props) {
  const dictionary = useDictionary();

  const [currentPin] = useState(
    () => pins.find(({ id }) => id === checkin.pin_id) ?? null
  );
  const currentTime = toDatetimeLocal(checkin.checked_in_at);

  const [pin, setPin] = useState(currentPin);
  const [time, setTime] = useState(currentTime);
  const [latest] = useState(
    () =>
      finishedAt ??
      new Date(Math.max(Date.now(), Date.parse(checkin.checked_in_at)))
  );
  const [isPending, startTransition] = useTransition();

  const range = {
    min: startedAt ? toDatetimeLocal(startedAt) : undefined,
    max: toDatetimeLocal(latest)
  };

  const pinCleared = currentPin !== null && pin === null;
  const pinChanged = pin !== null && pin.id !== checkin.pin_id;
  const timeChanged = time !== currentTime;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!pinChanged && !timeChanged) {
      onClose();
      return;
    }

    startTransition(async () => {
      const saved = await onSave({
        ...(pinChanged ? { pin_id: pin.id } : {}),
        ...(timeChanged
          ? { checked_in_at: fromDatetimeLocal(time, startedAt, finishedAt) }
          : {})
      });

      if (saved) {
        onClose();
      }
    });
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      onExited={onExited}
      title={dictionary['edit checkin']}
      fullScreenOnMobile
      maxWidth="xs"
      dividers
      disableQuickDismiss
      disableClose={isPending}
      onSubmit={handleSubmit}
      confirmAction={{
        label: dictionary.save,
        type: 'submit',
        disabled: pinCleared || !isWithinRange(time, range),
        loading: isPending
      }}
    >
      <Stack spacing={3}>
        {!currentPin && (
          <Typography variant="subtitle1">{checkin.spot.name}</Typography>
        )}

        {pins.length > 0 && (
          <PinAutocomplete
            variant="outlined"
            pins={pins}
            value={pin}
            usedPinIds={usedPinIds}
            disabled={isPending}
            onSelect={setPin}
          />
        )}

        <CheckinTimeField
          value={time}
          range={range}
          disabled={isPending}
          onChange={setTime}
        />
      </Stack>
    </AppDialog>
  );
}
