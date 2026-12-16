import { Box, Typography } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type FormEvent, useState, useTransition } from 'react';
import type { AppMap } from '../../../types/index.ts';
import type { MapParams } from '../../actions/maps.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import usePhotoUploads from '../../hooks/usePhotoUploads.ts';
import { textProblem } from '../../utils/textProblem.ts';
import { uploadFailureMessage } from '../../utils/uploadImage.ts';
import AppDialog from '../common/AppDialog.tsx';
import {
  MAP_DESCRIPTION_MAX_LENGTH,
  MAP_NAME_MAX_LENGTH
} from './constants.ts';
import MapDescriptionForm from './MapDescriptionForm.tsx';
import MapNameForm from './MapNameForm.tsx';
import MapOptions from './MapOptions.tsx';
import MapThumbnailField from './MapThumbnailField.tsx';
import PositionForm from './PositionForm.tsx';

type SaveResult = {
  success: boolean;
  data?: AppMap | null;
  error?: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  map: AppMap | null;
  save: (params: MapParams) => Promise<SaveResult>;
  successMessage: string;
  onSaved: (map: AppMap | null) => void;
  visibilityEditable?: boolean;
};

export default function MapFormDialog({
  open,
  onClose,
  title,
  map,
  save,
  successMessage,
  onSaved,
  visibilityEditable = true
}: Props) {
  const dictionary = useDictionary();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [position, setPosition] = useState<google.maps.LatLngLiteral | null>(
    null
  );
  const { items, isUploading, uploadedImages, upload, reset } =
    usePhotoUploads();
  const [thumbnailRemoved, setThumbnailRemoved] = useState(false);

  const [wasOpen, setWasOpen] = useState(false);

  if (open !== wasOpen) {
    setWasOpen(open);

    if (open) {
      setName(map?.name ?? '');
      setDescription(map?.description ?? '');
      setIsPrivate(map?.private ?? false);
      setPosition(null);
      reset();
      setThumbnailRemoved(false);
    }
  }

  const changed =
    !map ||
    name !== map.name ||
    description !== map.description ||
    isPrivate !== map.private ||
    position?.lat !== map.latitude ||
    position?.lng !== map.longitude ||
    items.length > 0 ||
    (thumbnailRemoved && map.image !== null);

  const disabled =
    !changed ||
    textProblem(name, MAP_NAME_MAX_LENGTH) !== null ||
    textProblem(description, MAP_DESCRIPTION_MAX_LENGTH) !== null ||
    !position ||
    isUploading;

  const previewItem = items[0];
  const newThumbnailUrl =
    previewItem?.status === 'uploading'
      ? previewItem.previewUrl
      : (previewItem?.image.card ?? null);
  const thumbnailUrl =
    newThumbnailUrl ?? (thumbnailRemoved ? null : (map?.image?.card ?? null));

  const handleImagesChange = async (files: File[]) => {
    if (files.length < 1) {
      return;
    }
    reset();
    setThumbnailRemoved(false);
    try {
      await upload([files[0]]);
    } catch (error) {
      enqueueSnackbar(uploadFailureMessage(error, dictionary), {
        variant: 'error'
      });
    }
  };

  const handleThumbnailRemove = () => {
    reset();
    setThumbnailRemoved(true);
  };

  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!position) {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      return;
    }

    startTransition(async () => {
      try {
        const result = await save({
          name,
          description,
          latitude: position.lat,
          longitude: position.lng,
          private: visibilityEditable ? isPrivate : undefined,
          image_ids:
            uploadedImages.length > 0
              ? uploadedImages.map((image) => image.id)
              : thumbnailRemoved
                ? []
                : undefined
        });

        if (result.success) {
          enqueueSnackbar(successMessage, { variant: 'success' });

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

  const defaultCenter = map ? { lat: map.latitude, lng: map.longitude } : null;

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={title}
      fullScreenOnMobile
      dividers
      disableQuickDismiss
      onSubmit={handleSubmit}
      disableClose={isPending}
      confirmAction={{
        label: dictionary.save,
        type: 'submit',
        disabled,
        loading: isPending
      }}
    >
      <MapThumbnailField
        imageUrl={thumbnailUrl}
        uploading={isUploading}
        disabled={isPending}
        onChange={handleImagesChange}
        onRemove={handleThumbnailRemove}
      />

      <MapNameForm value={name} onChange={setName} />
      <MapDescriptionForm value={description} onChange={setDescription} />

      <Typography
        variant="subtitle1"
        gutterBottom
        sx={{
          color: 'text.secondary'
        }}
      >
        {dictionary['center of map']}
      </Typography>

      <PositionForm onChange={setPosition} defaultValue={defaultCenter} />

      {visibilityEditable && (
        <Box>
          <MapOptions isPrivate={isPrivate} onChange={setIsPrivate} />
        </Box>
      )}
    </AppDialog>
  );
}
