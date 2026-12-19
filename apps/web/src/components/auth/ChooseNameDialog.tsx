import { DialogContentText } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type FormEvent, useState, useTransition } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import AppDialog from '../common/AppDialog.tsx';
import ProfileNameForm, {
  PROFILE_NAME_MAX_LENGTH
} from '../profiles/ProfileNameForm.tsx';

type Props = {
  open: boolean;
  onSubmit: (name: string) => Promise<string | undefined>;
  onSignOut: () => void;
};

export default function ChooseNameDialog({ open, onSubmit, onSignOut }: Props) {
  const dictionary = useDictionary();
  const [name, setName] = useState<string | undefined>(undefined);
  const [isPending, startTransition] = useTransition();

  const trimmed = name?.trim() ?? '';
  const disabled =
    trimmed === '' || [...trimmed].length > PROFILE_NAME_MAX_LENGTH;

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (disabled) {
      return;
    }

    startTransition(async () => {
      let refusal: string | undefined;

      try {
        refusal = await onSubmit(trimmed);
      } catch (error) {
        console.error(error);
        refusal = '';
      }

      if (refusal !== undefined) {
        enqueueSnackbar(refusal || dictionary['an error occurred'], {
          variant: 'error'
        });
      }
    });
  };

  return (
    <AppDialog
      open={open}
      onClose={onSignOut}
      title={dictionary['choose your name']}
      disableQuickDismiss
      concealPage
      disableClose={isPending}
      cancelLabel={dictionary.logout}
      onSubmit={handleSubmit}
      confirmAction={{
        label: dictionary.save,
        type: 'submit',
        disabled,
        loading: isPending
      }}
    >
      <DialogContentText>
        {dictionary['choose your name description']}
      </DialogContentText>
      <ProfileNameForm onChange={setName} />
    </AppDialog>
  );
}
