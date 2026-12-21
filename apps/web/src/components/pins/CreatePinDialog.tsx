import { Box, Typography } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type FormEvent, useId, useState, useTransition } from 'react';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import { createPin } from '../../actions/pins.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import usePhotoUploads from '../../hooks/usePhotoUploads.ts';
import { offeredOptionIds } from '../../utils/pinPropertyOptions.ts';
import { uploadFailureMessage } from '../../utils/uploadImage.ts';
import AddPhotoButton from '../common/AddPhotoButton.tsx';
import AppDialog from '../common/AppDialog.tsx';
import NoteComposer from '../common/NoteComposer.tsx';
import PositionForm from '../maps/PositionForm.tsx';
import PinNameForm from './PinNameForm.tsx';
import PinPropertyOptionsField from './PinPropertyOptionsField.tsx';

type Props = {
  open: boolean;
  onClose: () => void;
  onExited?: () => void;
  onSaved: (pin: Pin | null) => void;
  map: AppMap | null;
  pinProperties: PinProperty[];
  defaultPosition: google.maps.LatLngLiteral | null;
  defaultGooglePlaceId?: string | null;
  defaultName: string | null;
};

export default function CreatePinDialog({
  open,
  onClose,
  onExited,
  onSaved,
  map,
  pinProperties,
  defaultPosition,
  defaultGooglePlaceId = null,
  defaultName
}: Props) {
  const dictionary = useDictionary();
  const noteHeadingId = useId();

  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [optionIds, setOptionIds] = useState<number[]>([]);
  const { items, isUploading, uploadedImages, upload, removeAt, reset } =
    usePhotoUploads();
  const [position, setPosition] = useState<google.maps.LatLngLiteral | null>(
    null
  );
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);

  const disabled = !(name && comment && map && position) || isUploading;

  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!map || !position) {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      return;
    }

    startTransition(async () => {
      try {
        const result = await createPin(map.id, {
          name,
          comment,
          latitude: position.lat,
          longitude: position.lng,
          google_place_id: googlePlaceId,
          image_ids: uploadedImages.map((image) => image.id),
          property_option_ids: offeredOptionIds(pinProperties, optionIds)
        });

        if (result.success) {
          enqueueSnackbar(dictionary['create pin success'], {
            variant: 'success'
          });

          onClose();
          onSaved(result.data ?? null);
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
    setComment('');
    setOptionIds([]);
    reset();
    setPosition(null);
    setGooglePlaceId(null);

    if (onExited) {
      onExited();
    }
  };

  const handleImagesChange = async (files: File[]) => {
    try {
      await upload(files);
    } catch (error) {
      enqueueSnackbar(uploadFailureMessage(error, dictionary), {
        variant: 'error'
      });
    }
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={dictionary['create new post']}
      fullScreenOnMobile
      dividers
      disableQuickDismiss
      onSubmit={handleSubmit}
      onExited={handleExited}
      secondaryActions={
        <AddPhotoButton
          onChange={handleImagesChange}
          multiple
          disabled={isUploading || isPending}
        />
      }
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
          defaultValue={defaultPosition}
          defaultGooglePlaceId={defaultGooglePlaceId}
          onChange={(chosen, chosenPlaceId) => {
            setPosition(chosen);
            setGooglePlaceId(chosenPlaceId);
          }}
        />
      </Box>

      <PinNameForm defaultValue={defaultName} onChange={setName} />

      <PinPropertyOptionsField
        map={map}
        pinProperties={pinProperties}
        value={optionIds}
        disabled={isPending}
        onChange={setOptionIds}
      />

      <Box component="section" aria-labelledby={noteHeadingId} sx={{ mt: 2 }}>
        <Typography id={noteHeadingId} variant="subtitle1" component="h3">
          {dictionary.notes}
        </Typography>
        <Box sx={{ mt: 1 }}>
          <NoteComposer
            mapName={map?.name ?? ''}
            placeName={name}
            value={comment}
            onChange={setComment}
            photos={items}
            onPhotoDelete={removeAt}
          />
        </Box>
      </Box>
    </AppDialog>
  );
}
