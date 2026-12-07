import { Comment } from '@mui/icons-material';
import {
  Box,
  CardActions,
  CardContent,
  IconButton,
  Typography
} from '@mui/material';
import { useState } from 'react';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import type { PopupAlign } from '../../utils/popupFit.ts';
import ContentCardHeader from '../common/ContentCardHeader.tsx';
import Link from '../common/Link.tsx';
import ProfileBoundary from '../common/ProfileBoundary.tsx';
import ReportDialog from '../common/ReportDialog.tsx';
import ShareButton from '../common/ShareButton.tsx';
import DeletePinDialog from '../pins/DeletePinDialog.tsx';
import EditPinDialog from '../pins/EditPinDialog.tsx';
import LikePinButton from '../pins/LikePinButton.tsx';
import PinImageCarousel from '../pins/PinImageCarousel.tsx';
import PinMenuButton from '../pins/PinMenuButton.tsx';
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
  const dictionary = useDictionary();
  const localePath = useLocalePath();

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
            <ContentCardHeader
              author={pin?.author}
              map={pin?.map}
              createdAt={pin?.created_at}
              hideMapLink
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
                      />
                    )}
                  </ProfileBoundary>
                  {closeButton}
                </Box>
              }
            />
            {/* Only the details scroll, so the close button and the actions
                stay in view however long the comment is. */}
            <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto' }}>
              {pin && <PinImageCarousel key={pin.id} pin={pin} />}
              <CardContent
                sx={{ pt: (pin?.images.length ?? 0) > 0 ? 2 : 0, pb: 2 }}
              >
                <Typography variant="h6" gutterBottom>
                  {pin?.name}
                </Typography>
                <Typography
                  variant="body2"
                  component="p"
                  sx={{ whiteSpace: 'pre-wrap' }}
                >
                  {pin?.comment}
                </Typography>
                {pin && (
                  <PinTags
                    key={pin.id}
                    pin={pin}
                    map={map}
                    pinProperties={pinProperties}
                    onSaved={onSaved}
                  />
                )}
              </CardContent>
            </Box>
            <CardActions
              sx={{
                flexShrink: 0,
                borderTop: '1px solid',
                borderColor: 'divider'
              }}
            >
              {pin && <LikePinButton pin={pin} onSaved={onSaved} />}

              <IconButton
                LinkComponent={Link}
                href={localePath(`/pins/${pin?.id}`)}
                disabled={!pin}
                title={dictionary.comment}
                aria-label={dictionary.comment}
              >
                <Comment />
              </IconButton>

              {pin && <ShareButton title={pin.name} path={`/pins/${pin.id}`} />}
            </CardActions>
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
