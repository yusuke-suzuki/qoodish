import type { AppMap } from '../../../types/index.ts';
import { createMap } from '../../actions/maps.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import MapFormDialog from './MapFormDialog.tsx';

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (map: AppMap) => void;
};

export default function CreateMapDialog({ open, onClose, onSaved }: Props) {
  const dictionary = useDictionary();

  const handleSaved = (map: AppMap | null) => {
    if (map) {
      onSaved(map);
    }
  };

  return (
    <MapFormDialog
      open={open}
      onClose={onClose}
      title={dictionary['create new map']}
      map={null}
      save={createMap}
      successMessage={dictionary['create map success']}
      onSaved={handleSaved}
    />
  );
}
