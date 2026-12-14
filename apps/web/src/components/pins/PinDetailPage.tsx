'use client';

import { Map as MapIcon } from '@mui/icons-material';
import {
  Box,
  ButtonBase,
  Card,
  CardContent,
  CardHeader,
  Chip,
  Divider,
  Link as MuiLink
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { AppMap, Pin, PinProperty } from '../../../types/index.ts';
import useDeletePin from '../../hooks/useDeletePin.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { pinTitle } from '../../utils/pinTitle.ts';
import ActionButtonGroup from '../common/ActionButtonGroup.tsx';
import Link from '../common/Link.tsx';
import ProfileBoundary from '../common/ProfileBoundary.tsx';
import ReportDialog from '../common/ReportDialog.tsx';
import ShareButton from '../common/ShareButton.tsx';
import { StaticMapImage } from '../maps/StaticMap.tsx';
import CreateNoteButton from './CreateNoteButton.tsx';
import DeletePinDialog from './DeletePinDialog.tsx';
import EditPinDialog from './EditPinDialog.tsx';
import PinMenuButton from './PinMenuButton.tsx';
import PinNotes from './PinNotes.tsx';
import PinTags from './PinTags.tsx';
import { PIN_CARD_HEIGHT } from './pinCardHeight.ts';

const STATIC_MAP_SIZE = 640;

type Props = {
  pin: Pin;
  map: AppMap | null;
  pinProperties: PinProperty[];
};

export default function PinDetailPage({ pin, map, pinProperties }: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();
  const deletePin = useDeletePin();

  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const mapPath = localePath(`/maps/${pin.map.id}`);
  const onMapPath = `${mapPath}?pin=${pin.id}`;

  const leaveForMap = () => router.replace(mapPath);

  return (
    <Card
      sx={{
        display: { md: 'flex' },
        height: { md: PIN_CARD_HEIGHT },
        overflow: 'clip'
      }}
    >
      <ButtonBase
        LinkComponent={Link}
        href={onMapPath}
        sx={{
          display: 'block',
          position: 'relative',
          flex: { md: '1 1 0' },
          minWidth: 0,
          height: { xs: 240, sm: 320, md: '100%' }
        }}
      >
        <StaticMapImage
          position={{ lat: pin.latitude, lng: pin.longitude }}
          width={STATIC_MAP_SIZE}
          height={STATIC_MAP_SIZE}
        />
        <Chip
          component="span"
          icon={<MapIcon />}
          label={dictionary['view on map']}
          sx={{
            position: 'absolute',
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            bgcolor: 'background.paper',
            boxShadow: 2,
            pointerEvents: 'none'
          }}
        />
      </ButtonBase>

      <Box
        sx={{ width: { md: 400 }, flexShrink: 0, overflowY: { md: 'auto' } }}
      >
        <CardHeader
          title={pin.name}
          subheader={
            <MuiLink component={Link} href={mapPath} underline="hover">
              {pin.map.name}
            </MuiLink>
          }
          slotProps={{ title: { variant: 'h5', component: 'h1' } }}
          action={
            <ProfileBoundary>
              {(profile) => (
                <PinMenuButton
                  pin={pin}
                  currentProfile={profile}
                  onReportClick={() => setReportDialogOpen(true)}
                  onEditClick={() => setEditDialogOpen(true)}
                  onDeleteClick={() =>
                    pin.has_notes
                      ? setDeleteDialogOpen(true)
                      : deletePin(pin, leaveForMap)
                  }
                  onMuted={router.refresh}
                  onBlocked={router.refresh}
                />
              )}
            </ProfileBoundary>
          }
        />

        <CardContent sx={{ pt: 0 }}>
          <PinTags
            pin={pin}
            map={map}
            pinProperties={pinProperties}
            onSaved={router.refresh}
          />
          <ActionButtonGroup sx={{ mt: 2 }}>
            <CreateNoteButton pin={pin} onCreated={router.refresh} />
            <ShareButton
              title={pinTitle(pin)}
              path={`/maps/${pin.map.id}/pins/${pin.id}`}
              labeled
            />
          </ActionButtonGroup>
        </CardContent>

        <Divider />

        <PinNotes pin={pin} onChanged={router.refresh} />
      </Box>

      <EditPinDialog
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        currentPin={pin}
        map={map}
        pinProperties={pinProperties}
        onSaved={router.refresh}
      />
      <DeletePinDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        pin={pin}
        onConfirm={(target) => deletePin(target, leaveForMap)}
      />
      <ReportDialog
        open={reportDialogOpen}
        onClose={() => setReportDialogOpen(false)}
        moderatableType="Pin"
        moderatableId={pin.id}
      />
    </Card>
  );
}
