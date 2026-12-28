import type { Image, Pin, PinRef } from '@qoodish/api-contract';
import { enqueueSnackbar } from 'notistack';
import { type FormEvent, useState, useTransition } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import usePhotoUploads from '../../hooks/usePhotoUploads.ts';
import { uploadFailureMessage } from '../../utils/uploadImage.ts';
import AddPhotoButton from './AddPhotoButton.tsx';
import AppDialog from './AppDialog.tsx';
import NoteComposer from './NoteComposer.tsx';

type NoteParams = {
  body: string;
  image_ids: number[];
};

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
  etag?: string;
  onClose: () => void;
  onSubmit: (params: NoteParams, etag?: string) => Promise<SubmitResult>;
  onSaved: (pin: Pin) => void;
};

export default function NoteFormDialog({
  open,
  title,
  pin,
  successMessage,
  defaultBody,
  defaultImages,
  etag,
  onClose,
  onSubmit,
  onSaved
}: Props) {
  const dictionary = useDictionary();

  const [body, setBody] = useState(defaultBody ?? '');
  const [editedEtag, setEditedEtag] = useState(etag);
  const { items, isUploading, uploadedImages, upload, removeAt, reset } =
    usePhotoUploads();

  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    startTransition(async () => {
      try {
        const result = await onSubmit(
          {
            body,
            image_ids: uploadedImages.map((image) => image.id)
          },
          editedEtag
        );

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
        setEditedEtag(etag);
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
      <NoteComposer
        mapName={pin.map.name}
        placeName={pin.name}
        value={body}
        onChange={setBody}
        photos={items}
        onPhotoDelete={removeAt}
        autoFocus
      />
    </AppDialog>
  );
}
