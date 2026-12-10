import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import BottomSheet from '../common/BottomSheet.tsx';
import PinDetails from './PinDetails.tsx';

type MilestoneAction = {
  selected: boolean;
  onAdd: () => void | Promise<void>;
};

type Props = {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  currentPin: Pin | null;
  map: AppMap | null;
  pinProperties: PinProperty[];
  milestoneAction?: MilestoneAction | null;
  onSaved: () => void;
  onDeleted: (pin: Pin) => void;
};

function PinDrawer({
  open,
  onOpen,
  onClose,
  currentPin,
  map,
  pinProperties,
  milestoneAction,
  onSaved,
  onDeleted
}: Props) {
  return (
    <BottomSheet
      open={open}
      onOpen={onOpen}
      onClose={onClose}
      invisibleBackdrop
      sx={{
        zIndex: (theme) => theme.zIndex.appBar - 1
      }}
    >
      <PinDetails
        layout="sheet"
        currentPin={currentPin}
        open={open}
        map={map}
        pinProperties={pinProperties}
        milestoneAction={milestoneAction}
        onClose={onClose}
        onSaved={onSaved}
        onDeleted={onDeleted}
      />
    </BottomSheet>
  );
}

export default PinDrawer;
