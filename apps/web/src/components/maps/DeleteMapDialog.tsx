import { useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import type { AppMap } from '../../../types/index.ts';
import { deleteMap, restoreMap } from '../../actions/maps.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import useUndoSnackbar from '../../hooks/useUndoSnackbar.tsx';
import { MAP_RESTORABLE_FOR_MS } from '../../utils/restorablePeriods.ts';
import ConfirmDialog from '../common/ConfirmDialog.tsx';

type Props = {
  map: AppMap | null;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
};

const DeleteMapDialog = ({ map, open, onClose, onDeleted }: Props) => {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();
  const showUndo = useUndoSnackbar();

  const handleConfirm = async () => {
    if (!map) {
      enqueueSnackbar(dictionary['delete map failed'], { variant: 'error' });
      return;
    }

    const target = [map.id, map.author.id] as const;
    const result = await deleteMap(...target).catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete map failed'], {
        variant: 'error'
      });
      return;
    }

    onClose();
    onDeleted();
    showUndo(
      dictionary['delete map success'],
      () => restoreMap(...target),
      () => router.push(localePath(`/maps/${map.id}`)),
      { restorableForMs: MAP_RESTORABLE_FOR_MS }
    );
  };

  return (
    <ConfirmDialog
      open={open}
      title={dictionary['sure to delete map']}
      description={dictionary['delete map detail']}
      items={[
        dictionary.pins,
        dictionary.notes,
        dictionary.comments,
        dictionary.tags
      ]}
      confirmLabel={dictionary.delete}
      confirmColor="error"
      onClose={onClose}
      onConfirm={handleConfirm}
    />
  );
};

export default DeleteMapDialog;
