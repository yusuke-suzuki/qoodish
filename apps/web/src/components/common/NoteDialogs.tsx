import type { Pin } from '@qoodish/api-contract';
import { updateNote } from '../../actions/notes.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import type { NoteItem } from '../../lib/notes.ts';
import NoteFormDialog from './NoteFormDialog.tsx';
import ReportDialog from './ReportDialog.tsx';

export type NoteDialog = 'edit' | 'report' | null;

type Props = {
  note: NoteItem;
  dialog: NoteDialog;
  onClose: () => void;
  onEdited: (note: NoteItem) => void;
};

export default function NoteDialogs({
  note,
  dialog,
  onClose,
  onEdited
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
        etag={note.etag}
        onClose={onClose}
        onSubmit={(params, etag) =>
          updateNote(note.pin.id, note.id, params, etag)
        }
        onSaved={handleSaved}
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
