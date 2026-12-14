import {
  DialogContentText,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText
} from '@mui/material';
import { useState } from 'react';
import type { Pin } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import AppDialog from '../common/AppDialog.tsx';
import AuthorAvatar from '../common/AuthorAvatar.tsx';

type Props = {
  pin: Pin | null;
  open: boolean;
  onClose: () => void;
  onConfirm: (pin: Pin) => Promise<boolean>;
};

export default function DeletePinDialog({
  pin,
  open,
  onClose,
  onConfirm
}: Props) {
  const dictionary = useDictionary();

  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    if (!pin) {
      return;
    }

    setLoading(true);

    try {
      if (await onConfirm(pin)) {
        onClose();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={dictionary['sure to delete pin']}
      disableClose={loading}
      confirmAction={{
        label: dictionary.delete,
        color: 'error',
        loading,
        onClick: handleConfirm
      }}
    >
      <DialogContentText>{dictionary['delete pin detail']}</DialogContentText>
      <List dense>
        {pin?.notes.map((note) => (
          <ListItem key={note.id} disableGutters>
            <ListItemAvatar>
              <AuthorAvatar author={note.author} />
            </ListItemAvatar>
            <ListItemText
              primary={note.author.name}
              secondary={note.body}
              slotProps={{ secondary: { noWrap: true } }}
            />
          </ListItem>
        ))}
      </List>
    </AppDialog>
  );
}
