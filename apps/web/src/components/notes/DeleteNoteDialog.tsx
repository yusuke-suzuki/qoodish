import { enqueueSnackbar } from 'notistack';
import type { NoteItem } from '../../../types/index.ts';
import { deleteNote } from '../../actions/notes.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import ConfirmDeleteDialog from '../common/ConfirmDeleteDialog.tsx';

type Props = {
  note: NoteItem;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
};

export default function DeleteNoteDialog({
  note,
  open,
  onClose,
  onDeleted
}: Props) {
  const dictionary = useDictionary();

  const handleConfirm = async () => {
    try {
      const result = await deleteNote(
        note.pin.id,
        note.id,
        note.pin.map.id,
        note.author.id
      );

      if (result.success) {
        enqueueSnackbar(dictionary['delete note success'], {
          variant: 'success'
        });

        onClose();
        onDeleted();
        return;
      }

      enqueueSnackbar(result.error ?? dictionary['delete note failed'], {
        variant: 'error'
      });
    } catch (_error) {
      enqueueSnackbar(dictionary['delete note failed'], { variant: 'error' });
    }
  };

  return (
    <ConfirmDeleteDialog
      open={open}
      title={dictionary['sure to delete note']}
      onClose={onClose}
      onConfirm={handleConfirm}
    />
  );
}
