import { Comment, Flag, OutlinedFlag } from '@mui/icons-material';
import {
  Box,
  CardActions,
  CardContent,
  CardMedia,
  Chip,
  CircularProgress,
  IconButton,
  Typography
} from '@mui/material';
import { useState } from 'react';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { responsiveImage } from '../../utils/responsiveImage.ts';
import BottomSheet from '../common/BottomSheet.tsx';
import ContentCardHeader from '../common/ContentCardHeader.tsx';
import Link from '../common/Link.tsx';
import ProfileBoundary from '../common/ProfileBoundary.tsx';
import ReportDialog from '../common/ReportDialog.tsx';
import ShareButton from '../common/ShareButton.tsx';
import DeletePinDialog from '../pins/DeletePinDialog.tsx';
import EditPinDialog from '../pins/EditPinDialog.tsx';
import LikePinButton from '../pins/LikePinButton.tsx';
import PinMenuButton from '../pins/PinMenuButton.tsx';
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
  const localePath = useLocalePath();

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
        <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto' }}>
          <CardContent sx={{ pt: 0, pb: 1 }}>
            <Typography variant="h6">{pin?.name}</Typography>
          </CardContent>

          <ContentCardHeader
            sx={{ pt: 0 }}
            author={pin?.author}
            map={pin?.map}
            createdAt={pin?.created_at}
            hideMapLink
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
                  />
                )}
              </ProfileBoundary>
            }
          />

          <CardContent sx={{ pt: 0 }}>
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

          <CardContent
            sx={{
              display: 'flex',
              gap: 2,
              width: '100%',
              overflowX: 'auto',
              py: 0
            }}
          >
            {pin?.images.map((image) => (
              <Box
                key={image.id}
                sx={{
                  flexShrink: 0,
                  width: 200,
                  height: 200,
                  borderRadius: 1,
                  overflow: 'hidden'
                }}
              >
                <CardMedia
                  component="img"
                  alt={pin.name}
                  {...responsiveImage(image, '200px')}
                  sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </Box>
            ))}
          </CardContent>
        </Box>

        <CardActions
          sx={{
            flexShrink: 0,
            justifyContent: 'space-between',
            borderTop: '1px solid',
            borderColor: 'divider'
          }}
        >
          {pin && milestoneAction && (
            <Chip
              clickable
              color="default"
              disabled={milestoneAction.selected || milestoneLoading}
              onClick={handleAddMilestone}
              icon={
                milestoneLoading ? (
                  <CircularProgress size={16} color="inherit" />
                ) : milestoneAction.selected ? (
                  <Flag />
                ) : (
                  <OutlinedFlag />
                )
              }
              label={
                milestoneAction.selected
                  ? dictionary['milestone added']
                  : dictionary['add milestone']
              }
            />
          )}

          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            {pin && <LikePinButton pin={pin} />}

            {pin && (
              <IconButton
                LinkComponent={Link}
                href={localePath(`/pins/${pin?.id}`)}
                disabled={!pin}
                title={dictionary.comment}
                aria-label={dictionary.comment}
              >
                <Comment />
              </IconButton>
            )}

            {pin && <ShareButton title={pin.name} path={`/pins/${pin.id}`} />}
          </Box>
        </CardActions>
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
