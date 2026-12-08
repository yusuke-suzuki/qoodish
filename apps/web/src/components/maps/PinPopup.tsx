import { Box, CardContent, CardHeader, Divider } from '@mui/material';
import { useState } from 'react';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import type { PopupAlign } from '../../utils/popupFit.ts';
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
import { MARKER_SIZE } from './constants.ts';
import MapPopup from './MapPopup.tsx';

type Props = {
  currentPin: Pin | null;
  // Where the pin's marker is drawn when it is spread: moved by `offset`
  // screen pixels from its group's `origin`.
  markerPlacement?: {
    origin: google.maps.LatLngLiteral;
    offset: { x: number; y: number };
  };
  map: AppMap | null;
  pinProperties: PinProperty[];
  open: boolean;
  align: PopupAlign;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: (pin: Pin) => void;
};

function PinPopup({
  currentPin,
  markerPlacement,
  map,
  pinProperties,
  open,
  align,
  onClose,
  onSaved,
  onDeleted
}: Props) {
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);

  const selectedPinId = open ? currentPin?.id : undefined;
  const [dialogsPinId, setDialogsPinId] = useState(selectedPinId);

  if (selectedPinId !== dialogsPinId) {
    setDialogsPinId(selectedPinId);
    setReportDialogOpen(false);
    setEditDialogOpen(false);
    setDeleteDialogOpen(false);
  }

  const pin = currentPin;

  return (
    <>
      <MapPopup
        label={pin?.name ?? ''}
        position={
          markerPlacement?.origin ??
          (pin ? { lat: pin.latitude, lng: pin.longitude } : null)
        }
        offset={{
          x: markerPlacement?.offset.x ?? 0,
          y: (markerPlacement?.offset.y ?? 0) - MARKER_SIZE
        }}
        align={align}
        open={open}
        onClose={onClose}
      >
        {(closeButton) => (
          <Box
            sx={{
              width: 360,
              maxHeight: '60dvh',
              display: 'flex',
              flexDirection: 'column'
            }}
          >
            <CardHeader
              title={pin?.name}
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
                        onDeleteClick={() => setDeleteDialogOpen(true)}
                        hideDetail
                      />
                    )}
                  </ProfileBoundary>
                  {closeButton}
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
                        title={pin.name}
                        path={`/maps/${pin.map.id}/pins/${pin.id}`}
                        labeled
                      />
                    </ActionButtonGroup>
                  </CardContent>
                  <Divider />
                  <PinNotes key={pin.id} pin={pin} onChanged={onSaved} />
                </>
              )}
            </Box>
          </Box>
        )}
      </MapPopup>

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

export default PinPopup;
