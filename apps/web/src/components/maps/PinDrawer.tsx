import { Flag, OutlinedFlag } from '@mui/icons-material';
import { Box, CardContent, CardHeader, Divider, Stack } from '@mui/material';
import { useState } from 'react';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import ActionButton from '../common/ActionButton.tsx';
import BottomSheet from '../common/BottomSheet.tsx';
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
  const dictionary = useDictionary();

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

  const pin = currentPin;

  return (
    <>
      <BottomSheet
        open={open}
        onOpen={onOpen}
        onClose={onClose}
        invisibleBackdrop
        sx={{
          zIndex: (theme) => theme.zIndex.appBar - 1
        }}
      >
        <CardHeader
          sx={{ pt: 0 }}
          title={pin?.name}
          slotProps={{ title: { variant: 'h6', component: 'h2' } }}
          action={
            <ProfileBoundary>
              {(profile) => (
                <PinMenuButton
                  key={selectedPinId}
                  pin={pin}
                  currentProfile={profile}
                  onReportClick={() => setReportDialogOpen(true)}
                  onEditClick={() => setEditDialogOpen(true)}
                  onDeleteClick={() => setDeleteDialogOpen(true)}
                  hideDetail
                />
              )}
            </ProfileBoundary>
          }
        />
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
                <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
                  <CreateNoteButton
                    key={pin.id}
                    pin={pin}
                    onCreated={onSaved}
                  />
                  <ShareButton
                    title={pin.name}
                    path={`/maps/${pin.map.id}/pins/${pin.id}`}
                    labeled
                  />
                  {milestoneAction && (
                    <ActionButton
                      icon={
                        milestoneAction.selected ? <Flag /> : <OutlinedFlag />
                      }
                      label={
                        milestoneAction.selected
                          ? dictionary['milestone added']
                          : dictionary['add milestone']
                      }
                      active={milestoneAction.selected}
                      disabled={milestoneAction.selected}
                      loading={milestoneLoading}
                      onClick={handleAddMilestone}
                    />
                  )}
                </Stack>
              </CardContent>
              <Divider />
              <PinNotes key={pin.id} pin={pin} onChanged={onSaved} />
            </>
          )}
        </Box>
      </BottomSheet>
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
        onDeleted={onDeleted}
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

export default PinDrawer;
