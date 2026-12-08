import { enqueueSnackbar } from 'notistack';
import type { Pin } from '../../../types/index.ts';
import { deletePin } from '../../actions/pins.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import ConfirmDeleteDialog from '../common/ConfirmDeleteDialog.tsx';

type Props = {
  pin: Pin | null;
  open: boolean;
  onClose: () => void;
  onDeleted: (pin: Pin) => void;
};

export default function DeletePinDialog({
  pin,
  open,
  onClose,
  onDeleted
}: Props) {
  const dictionary = useDictionary();

  const handleConfirm = async () => {
    if (!pin) {
      return;
    }

    try {
      const result = await deletePin(
        pin.id,
        pin.map.id,
        pin.notes.map((note) => note.author.id)
      );

      if (result.success) {
        enqueueSnackbar(dictionary['delete pin success'], {
          variant: 'success'
        });

        onClose();
        onDeleted(pin);
        return;
      }

      enqueueSnackbar(result.error ?? dictionary['delete pin failed'], {
        variant: 'error'
      });
      onClose();
    } catch (_error) {
      enqueueSnackbar(dictionary['delete pin failed'], { variant: 'error' });
    }
  };

  return (
    <ConfirmDeleteDialog
      open={open}
      title={dictionary['sure to delete pin']}
      description={dictionary['delete pin detail']}
      onClose={onClose}
      onConfirm={handleConfirm}
    />
  );
}
