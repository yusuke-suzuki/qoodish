import BottomSheet from '../common/BottomSheet.tsx';
import { PinDetailsSlot } from './PinDetails.tsx';

type Props = {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  details: HTMLElement | null;
};

function PinDrawer({ open, onOpen, onClose, details }: Props) {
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
      {details && <PinDetailsSlot container={details} />}
    </BottomSheet>
  );
}

export default PinDrawer;
