'use client';

import { Alert, Button, Stack } from '@mui/material';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import ConfirmDialog from '../common/ConfirmDialog.tsx';

type Props = {
  onRestore: () => void;
  onDiscard: () => void;
};

export default function KeptEditsNotice({ onRestore, onDiscard }: Props) {
  const dictionary = useDictionary();

  const [discardOpen, setDiscardOpen] = useState(false);

  return (
    <Alert severity="warning" sx={{ mb: 2 }}>
      {dictionary['unsaved changes']}
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button size="small" color="inherit" onClick={onRestore}>
          {dictionary['restore changes']}
        </Button>
        <Button
          size="small"
          color="inherit"
          onClick={() => setDiscardOpen(true)}
        >
          {dictionary['discard changes']}
        </Button>
      </Stack>
      <ConfirmDialog
        open={discardOpen}
        title={dictionary['discard changes']}
        description={dictionary['this cannot be undone']}
        confirmLabel={dictionary['discard changes']}
        confirmColor="error"
        onClose={() => setDiscardOpen(false)}
        onConfirm={onDiscard}
      />
    </Alert>
  );
}
