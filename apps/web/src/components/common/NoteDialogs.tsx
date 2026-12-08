import type { NoteItem, Pin } from '../../../types/index.ts';
import { updateNote } from '../../actions/notes.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import DeleteNoteDialog from '../notes/DeleteNoteDialog.tsx';
import NoteFormDialog from './NoteFormDialog.tsx';
import ReportDialog from './ReportDialog.tsx';

export type NoteDialog = 'edit' | 'delete' | 'report' | null;

type Props = {
  note: NoteItem;
  dialog: NoteDialog;
  onClose: () => void;
  onEdited: (note: NoteItem) => void;
  onDeleted: (note: NoteItem) => void;
};

export default function NoteDialogs({
  note,
  dialog,
  onClose,
  onEdited,
  onDeleted
}: Props) {
  const dictionary = useDictionary();

  const handleSaved = (saved: Pin) => {
    const edited = saved.notes.find(({ id }) => id === note.id);

    if (edited) {
      onEdited({ ...note, ...edited });
    }
  };

  return (
    <>
      <NoteFormDialog
        open={dialog === 'edit'}
        title={dictionary['edit a note']}
        pin={note.pin}
        successMessage={dictionary['edit note success']}
        defaultBody={note.body}
        defaultImages={note.images}
        onClose={onClose}
        onSubmit={(params) => updateNote(note.pin.id, note.id, params)}
        onSaved={handleSaved}
      />
      <DeleteNoteDialog
        note={note}
        open={dialog === 'delete'}
        onClose={onClose}
        onDeleted={() => onDeleted(note)}
      />
      <ReportDialog
        open={dialog === 'report'}
        onClose={onClose}
        moderatableType="Note"
        moderatableId={note.id}
      />
    </>
  );
}
