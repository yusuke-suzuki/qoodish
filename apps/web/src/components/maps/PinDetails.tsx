import { Close, Flag, OutlinedFlag } from '@mui/icons-material';
import {
  Box,
  CardContent,
  CardHeader,
  Divider,
  IconButton,
  Link as MuiLink
} from '@mui/material';
import { type KeyboardEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import useDeletePin from '../../hooks/useDeletePin.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { pinTitle } from '../../utils/pinTitle.ts';
import ActionButton from '../common/ActionButton.tsx';
import ActionButtonGroup from '../common/ActionButtonGroup.tsx';
import ProfileBoundary from '../common/ProfileBoundary.tsx';
import ReportDialog from '../common/ReportDialog.tsx';
import ShareButton from '../common/ShareButton.tsx';
import CreateNoteButton from '../pins/CreateNoteButton.tsx';
import DeletePinDialog from '../pins/DeletePinDialog.tsx';
import EditPinDialog from '../pins/EditPinDialog.tsx';
import PinMenuButton from '../pins/PinMenuButton.tsx';
import PinNotes from '../pins/PinNotes.tsx';
import PinTags from '../pins/PinTags.tsx';

type MilestoneAction = {
  selected: boolean;
  onAdd: () => void | Promise<void>;
};

type Props = {
  container: HTMLElement;
  layout: 'popup' | 'sheet';
  currentPin: Pin | null;
  open: boolean;
  map: AppMap | null;
  pinProperties: PinProperty[];
  milestoneAction?: MilestoneAction | null;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: (pin: Pin) => void;
};

export function createPinDetailsContainer() {
  const container = document.createElement('div');
  container.style.display = 'contents';

  return container;
}

export function PinDetailsSlot({ container }: { container: HTMLElement }) {
  return (
    <Box
      ref={(slot: HTMLDivElement | null) => {
        if (!slot) {
          return;
        }

        slot.appendChild(container);

        return () => {
          if (container.parentNode === slot) {
            slot.removeChild(container);
          }
        };
      }}
      sx={{
        flex: '1 1 auto',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column'
      }}
    />
  );
}

export default function PinDetails({
  container,
  layout,
  currentPin,
  open,
  map,
  pinProperties,
  milestoneAction,
  onClose,
  onSaved,
  onDeleted
}: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const deletePin = useDeletePin();

  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [milestoneLoading, setMilestoneLoading] = useState(false);

  const selectedPinId = open ? currentPin?.id : undefined;
  const [dialogsPinId, setDialogsPinId] = useState(selectedPinId);

  if (selectedPinId !== dialogsPinId) {
    setDialogsPinId(selectedPinId);
    setReportDialogOpen(false);
    setEditDialogOpen(false);
    setDeleteDialogOpen(false);
  }

  const handleAddMilestone = async () => {
    if (!milestoneAction) {
      return;
    }

    setMilestoneLoading(true);

    try {
      await milestoneAction.onAdd();
    } finally {
      setMilestoneLoading(false);
    }
  };

  // Rendered through a portal, the details are not React children of the
  // popup or the sheet, so their Escape handlers never see a key pressed here.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key === 'Escape' &&
      event.target instanceof Node &&
      event.currentTarget.contains(event.target)
    ) {
      onClose();
    }
  };

  const pin = currentPin;

  return (
    <>
      {createPortal(
        <Box
          onKeyDown={handleKeyDown}
          sx={{
            flex: '1 1 auto',
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <CardHeader
            sx={layout === 'sheet' ? { pt: 0 } : undefined}
            title={
              pin && (
                // A plain link, as a client navigation to the pin's URL
                // is intercepted and keeps this popup on the map.
                <MuiLink
                  underline="hover"
                  color="inherit"
                  href={localePath(`/maps/${pin.map.id}/pins/${pin.id}`)}
                >
                  {pin.name}
                </MuiLink>
              )
            }
            slotProps={{ title: { variant: 'h6', component: 'h2' } }}
            action={
              <Box sx={{ display: 'flex' }}>
                <ProfileBoundary>
                  {(profile) => (
                    <PinMenuButton
                      key={selectedPinId}
                      pin={pin}
                      currentProfile={profile}
                      onReportClick={() => setReportDialogOpen(true)}
                      onEditClick={() => setEditDialogOpen(true)}
                      onDeleteClick={() =>
                        pin && !pin.has_notes
                          ? deletePin(pin, onDeleted)
                          : setDeleteDialogOpen(true)
                      }
                      onMuted={onSaved}
                      onBlocked={onSaved}
                    />
                  )}
                </ProfileBoundary>
                {layout === 'popup' && (
                  <IconButton aria-label={dictionary.close} onClick={onClose}>
                    <Close />
                  </IconButton>
                )}
              </Box>
            }
          />
          {/* Only the content below the header scrolls, so the close
              button stays in view however many notes there are. */}
          <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto' }}>
            {pin && (
              <>
                <CardContent sx={{ pt: 0 }}>
                  <PinTags
                    key={pin.id}
                    pin={pin}
                    map={map}
                    pinProperties={pinProperties}
                    onSaved={onSaved}
                  />
                  <ActionButtonGroup sx={{ mt: 2 }}>
                    <CreateNoteButton
                      key={pin.id}
                      pin={pin}
                      onCreated={onSaved}
                    />
                    <ShareButton
                      title={pinTitle(pin)}
                      path={`/maps/${pin.map.id}/pins/${pin.id}`}
                      labeled
                    />
                    {milestoneAction && (
                      <ActionButton
                        icon={
                          milestoneAction.selected ? <Flag /> : <OutlinedFlag />
                        }
                        label={dictionary.milestone}
                        active={milestoneAction.selected}
                        disabled={milestoneAction.selected}
                        loading={milestoneLoading}
                        onClick={handleAddMilestone}
                      />
                    )}
                  </ActionButtonGroup>
                </CardContent>
                <Divider />
                <PinNotes key={pin.id} pin={pin} onChanged={onSaved} />
              </>
            )}
          </Box>
        </Box>,
        container
      )}

      <EditPinDialog
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        currentPin={pin}
        map={map}
        pinProperties={pinProperties}
        onSaved={onSaved}
      />
      <DeletePinDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        pin={pin}
        onConfirm={(target) => deletePin(target, onDeleted)}
      />
      <ReportDialog
        open={reportDialogOpen}
        onClose={() => setReportDialogOpen(false)}
        moderatableType="Pin"
        moderatableId={pin ? pin.id : null}
      />
    </>
  );
}
