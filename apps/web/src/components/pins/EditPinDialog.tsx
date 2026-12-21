import { Box } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type FormEvent, useState, useTransition } from 'react';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import { updatePin } from '../../actions/pins.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import { offeredOptionIds } from '../../utils/pinPropertyOptions.ts';
import AppDialog from '../common/AppDialog.tsx';
import PositionForm from '../maps/PositionForm.tsx';
import PinNameForm from './PinNameForm.tsx';
import PinPropertyOptionsField from './PinPropertyOptionsField.tsx';

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  currentPin: Pin | null;
  map: AppMap | null;
  pinProperties: PinProperty[];
};

export default function EditPinDialog({
  open,
  onClose,
  onSaved,
  currentPin,
  map,
  pinProperties
}: Props) {
  const dictionary = useDictionary();

  const [name, setName] = useState('');
  const [optionIds, setOptionIds] = useState<number[]>([]);
  const [position, setPosition] = useState<google.maps.LatLngLiteral | null>(
    null
  );
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);

  const disabled = !(name && position);

  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!currentPin || !position) {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      return;
    }

    startTransition(async () => {
      try {
        const result = await updatePin(currentPin.id, {
          name,
          latitude: position.lat,
          longitude: position.lng,
          google_place_id: googlePlaceId,
          property_option_ids: offeredOptionIds(pinProperties, optionIds)
        });

        if (result.success) {
          enqueueSnackbar(dictionary['edit pin success'], {
            variant: 'success'
          });

          onClose();
          onSaved();
          return;
        }

        enqueueSnackbar(result.error ?? dictionary['an error occurred'], {
          variant: 'error'
        });
      } catch (_error) {
        enqueueSnackbar(dictionary['an error occurred'], {
          variant: 'error'
        });
      }
    });
  };

  const handleExited = () => {
    setName('');
    setOptionIds([]);
    setPosition(null);
    setGooglePlaceId(null);
  };

  const handleEnter = () => {
    if (!currentPin) {
      return;
    }

    setOptionIds(
      offeredOptionIds(pinProperties, currentPin.property_option_ids)
    );
  };

  const defaultLatitude = currentPin?.latitude;
  const defaultLongitude = currentPin?.longitude;

  const defaultPosition =
    defaultLatitude === undefined || defaultLongitude === undefined
      ? null
      : { lat: defaultLatitude, lng: defaultLongitude };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={dictionary['edit post']}
      fullScreenOnMobile
      dividers
      disableQuickDismiss
      onSubmit={handleSubmit}
      onEnter={handleEnter}
      onExited={handleExited}
      disableClose={isPending}
      confirmAction={{
        label: dictionary.save,
        type: 'submit',
        disabled,
        loading: isPending
      }}
    >
      <Box sx={{ mb: 2 }}>
        <PositionForm
          onChange={(chosen, chosenPlaceId) => {
            setPosition(chosen);
            setGooglePlaceId(chosenPlaceId);
          }}
          defaultValue={defaultPosition}
          defaultGooglePlaceId={currentPin?.google_place_id ?? null}
        />
      </Box>

      <PinNameForm defaultValue={currentPin?.name} onChange={setName} />

      <PinPropertyOptionsField
        map={map}
        pinProperties={pinProperties}
        value={optionIds}
        disabled={isPending}
        onChange={setOptionIds}
      />
    </AppDialog>
  );
}
