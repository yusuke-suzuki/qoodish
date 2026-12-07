import { enqueueSnackbar } from 'notistack';
import { type FormEvent, useState, useTransition } from 'react';
import type { Image, Pin } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import usePhotoUploads from '../../hooks/usePhotoUploads.ts';
import { uploadFailureMessage } from '../../utils/uploadImage.ts';
import AddPhotoButton from './AddPhotoButton.tsx';
import AppDialog from './AppDialog.tsx';
import DescriptionField from './DescriptionField.tsx';
import PhotoPreviewList from './PhotoPreviewList.tsx';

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
  successMessage,
  defaultBody,
  defaultImages,
  onClose,
  onSubmit,
  onSaved
}: Props) {
  const dictionary = useDictionary();

  const [body, setBody] = useState('');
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
      onEnter={() => reset(defaultImages)}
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
      <DescriptionField defaultValue={defaultBody} onChange={setBody} />

      <PhotoPreviewList items={items} onDelete={removeAt} />
    </AppDialog>
  );
}
