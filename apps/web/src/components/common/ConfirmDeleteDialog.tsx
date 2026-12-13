'use client';

import { Checkbox, DialogContentText, FormControlLabel } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import AppDialog from './AppDialog.tsx';

type Props = {
  open: boolean;
  title: string;
  description?: string;
  items?: string[];
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

function ConfirmDeleteDialog({
  open,
  title,
  description,
  items,
  confirmLabel,
  onClose,
  onConfirm
}: Props) {
  const dictionary = useDictionary();

  const [check, setCheck] = useState(false);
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

  const handleExited = () => {
    setCheck(false);
    setLoading(false);
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={title}
      disableClose={loading}
      onExited={handleExited}
      confirmAction={{
        label: confirmLabel ?? dictionary.delete,
        color: 'error',
        disabled: !check,
        loading,
        onClick: handleConfirm
      }}
    >
      <DialogContentText gutterBottom>
        {description ?? dictionary['this cannot be undone']}
      </DialogContentText>
      {items && (
        <DialogContentText component="ul">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </DialogContentText>
      )}

      <FormControlLabel
        control={
          <Checkbox
            checked={check}
            onChange={() => setCheck((prev) => !prev)}
            color="success"
          />
        }
        label={dictionary['understand this cannot be undone']}
      />
    </AppDialog>
  );
}

export default ConfirmDeleteDialog;
