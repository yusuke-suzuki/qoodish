import { ChevronRight, Place } from '@mui/icons-material';
import { Avatar, Box, Stack, TextField, Typography } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type FormEvent, useState, useTransition } from 'react';
import type { Image, Pin, PinRef } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import usePhotoUploads from '../../hooks/usePhotoUploads.ts';
import { uploadFailureMessage } from '../../utils/uploadImage.ts';
import AddPhotoButton from './AddPhotoButton.tsx';
import AppDialog from './AppDialog.tsx';
import PhotoPreviewList from './PhotoPreviewList.tsx';
import ProfileBoundary from './ProfileBoundary.tsx';

type NoteParams = {
  body: string;
  image_ids: number[];
};

const BODY_MAX_LENGTH = 500;

type SubmitResult = {
  success: boolean;
  data?: Pin | null;
  error?: string;
};

type Props = {
  open: boolean;
  title: string;
  pin: Pick<PinRef, 'name' | 'map'>;
  successMessage: string;
  defaultBody?: string;
  defaultImages?: Image[];
  onClose: () => void;
  onSubmit: (params: NoteParams) => Promise<SubmitResult>;
  onSaved: (pin: Pin) => void;
};

export default function NoteFormDialog({
  open,
  title,
  pin,
  successMessage,
  defaultBody,
  defaultImages,
  onClose,
  onSubmit,
  onSaved
}: Props) {
  const dictionary = useDictionary();

  const [body, setBody] = useState(defaultBody ?? '');
  const { items, isUploading, uploadedImages, upload, removeAt, reset } =
    usePhotoUploads();

  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    startTransition(async () => {
      try {
        const result = await onSubmit({
          body,
          image_ids: uploadedImages.map((image) => image.id)
        });

        if (result.success && result.data) {
          enqueueSnackbar(successMessage, { variant: 'success' });

          onClose();
          onSaved(result.data);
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
      title={title}
      fullScreenOnMobile
      dividers
      disableQuickDismiss
      onSubmit={handleSubmit}
      onEnter={() => {
        setBody(defaultBody ?? '');
        reset(defaultImages);
      }}
      onExited={() => reset()}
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
        disabled: !body || isUploading,
        loading: isPending
      }}
    >
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <ProfileBoundary>
          {(profile) => (
            <>
              <Avatar src={profile?.image?.avatar} alt={profile?.name} />
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" sx={{ alignItems: 'center' }}>
                  <Typography
                    variant="subtitle2"
                    noWrap
                    sx={{ flexShrink: 0, maxWidth: '50%' }}
                  >
                    {profile?.name}
                  </Typography>
                  <ChevronRight
                    fontSize="small"
                    color="action"
                    aria-hidden
                    sx={{ flexShrink: 0 }}
                  />
                  <Typography variant="subtitle2" noWrap>
                    {pin.map.name}
                  </Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={0.5}
                  sx={{ alignItems: 'center', color: 'text.secondary' }}
                >
                  <Place fontSize="small" />
                  <Typography variant="body2" noWrap>
                    {pin.name}
                  </Typography>
                </Stack>
              </Box>
            </>
          )}
        </ProfileBoundary>
      </Stack>

      <TextField
        fullWidth
        multiline
        minRows={4}
        variant="standard"
        margin="normal"
        autoFocus
        value={body}
        placeholder={dictionary['note placeholder']}
        onChange={(event) => setBody(event.target.value)}
        slotProps={{
          input: { disableUnderline: true },
          htmlInput: {
            'aria-label': dictionary['note placeholder'],
            maxLength: BODY_MAX_LENGTH
          }
        }}
      />

      <PhotoPreviewList items={items} onDelete={removeAt} />
    </AppDialog>
  );
}
