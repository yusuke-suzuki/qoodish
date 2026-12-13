import type { AppMap } from '../../../types/index.ts';
import { type MapParams, updateMap } from '../../actions/maps.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import { mapPermits } from '../../utils/mapPermits.ts';
import MapFormDialog from './MapFormDialog.tsx';

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  currentMap: AppMap;
};

export default function EditMapDialog({
  open,
  onClose,
  onSaved,
  currentMap
}: Props) {
  const dictionary = useDictionary();

  return (
    <MapFormDialog
      open={open}
      onClose={onClose}
      title={dictionary['edit map']}
      map={currentMap}
      save={(params: MapParams) => updateMap(currentMap.id, params)}
      successMessage={dictionary['edit map success']}
      onSaved={onSaved}
      visibilityEditable={mapPermits(currentMap, 'change_visibility')}
    />
  );
}
