import { AddComment } from '@mui/icons-material';
import { useState } from 'react';
import type { Pin } from '../../../types/index.ts';
import { createNote } from '../../actions/notes.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import ActionButton from '../common/ActionButton.tsx';
import NoteFormDialog from '../common/NoteFormDialog.tsx';

type Props = {
  pin: Pin;
  onCreated: () => void;
};

export default function CreateNoteButton({ pin, onCreated }: Props) {
  const dictionary = useDictionary();

  const [dialogOpen, setDialogOpen] = useState(false);

  if (!pin.editable || pin.notes.some((note) => note.editable)) {
    return null;
  }

  return (
    <>
      <ActionButton
        icon={<AddComment />}
        label={dictionary['create note']}
        onClick={() => setDialogOpen(true)}
      />

      <NoteFormDialog
        open={dialogOpen}
        title={dictionary['create note']}
        pin={pin}
        successMessage={dictionary['create note success']}
        onClose={() => setDialogOpen(false)}
        onSubmit={(params) => createNote(pin.id, params)}
        onSaved={onCreated}
      />
    </>
  );
}
