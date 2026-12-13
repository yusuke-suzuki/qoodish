'use client';

import { type ButtonProps, DialogContentText } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import AppDialog from './AppDialog.tsx';

type Props = {
  open: boolean;
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  confirmColor?: ButtonProps['color'];
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

function ConfirmDialog({
  open,
  title,
  description,
  items,
  confirmLabel,
  confirmColor = 'secondary',
  onClose,
  onConfirm
}: Props) {
  const dictionary = useDictionary();
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setLoading(true);

    try {
      await onConfirm();
    } catch {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={title}
      disableClose={loading}
      onExited={() => setLoading(false)}
      confirmAction={{
        label: confirmLabel,
        color: confirmColor,
        loading,
        onClick: handleConfirm
      }}
    >
      <DialogContentText>{description}</DialogContentText>
      {items && (
        <DialogContentText component="ul">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </DialogContentText>
      )}
    </AppDialog>
  );
}

export default ConfirmDialog;
