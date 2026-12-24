'use client';

import {
  Check,
  CheckCircle,
  DirectionsWalk,
  MoreVert,
  Pause,
  Place,
  PlayArrow
} from '@mui/icons-material';
import {
  Avatar,
  Badge,
  Box,
  Button,
  IconButton,
  LinearProgress,
  Menu,
  Stack,
  Typography
} from '@mui/material';
import type {
  Image,
  Journey,
  JourneyCheckin,
  Milestone,
  Pin,
  Spot
} from '@qoodish/api-contract';
import { useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime from '../../hooks/useLocalDateTime.ts';
import { pinPhotos } from '../../utils/pinPhotos.ts';
import BottomSheet from '../common/BottomSheet.tsx';
import DeleteMenuItem from '../common/DeleteMenuItem.tsx';
import CheckinImageStrip from './CheckinImageStrip.tsx';
import CheckinNoteField from './CheckinNoteField.tsx';

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit'
};

type TimelineItem = {
  key: string;
  spot: Spot;
  image: string | undefined;
  checkin: JourneyCheckin | undefined;
  pinId: number | null;
  milestone: Milestone | undefined;
};

type RowProps = {
  item: TimelineItem;
  timeLabel: string | null;
  onRemove: () => void;
  onAttachImage: (checkin: JourneyCheckin, image: Image) => Promise<void>;
  onRemoveImage: (checkin: JourneyCheckin, imageId: number) => Promise<boolean>;
  onSaveNote: (
    checkin: JourneyCheckin,
    note: string | null
  ) => Promise<boolean>;
};

function TimelineRow({
  item,
  timeLabel,
  onRemove,
  onAttachImage,
  onRemoveImage,
  onSaveNote
}: RowProps) {
  const dictionary = useDictionary();
  const visited = Boolean(item.checkin);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  const closeMenu = () => setMenuAnchor(null);

  return (
    <Box sx={{ display: 'flex', gap: 1.5 }}>
      <Box
        sx={{
          width: 40,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          flexShrink: 0
        }}
      >
        <Badge
          overlap="circular"
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          badgeContent={
            visited ? (
              <CheckCircle
                color="success"
                sx={{
                  fontSize: 16,
                  bgcolor: 'background.paper',
                  borderRadius: '50%'
                }}
              />
            ) : null
          }
        >
          <Avatar
            variant="rounded"
            src={item.image}
            alt={item.spot.name}
            sx={{ width: 36, height: 36 }}
          >
            <Place fontSize="small" />
          </Avatar>
        </Badge>
        <Box
          sx={{
            width: 2,
            flex: 1,
            bgcolor: 'divider',
            mt: 0.5,
            minHeight: 16
          }}
        />
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, pb: 2 }}>
        <Box
          sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 36 }}
        >
          <Typography
            variant="subtitle1"
            component="h4"
            noWrap
            sx={{
              fontWeight: 700,
              flex: 1,
              minWidth: 0
            }}
          >
            {item.spot.name}
          </Typography>
          {timeLabel && (
            <Typography
              variant="caption"
              noWrap
              sx={{
                color: 'text.secondary'
              }}
            >
              {timeLabel}
            </Typography>
          )}
          <IconButton
            size="small"
            aria-label={dictionary.more}
            onClick={(event) => setMenuAnchor(event.currentTarget)}
          >
            <MoreVert fontSize="small" />
          </IconButton>
        </Box>

        {item.checkin && (
          <>
            <Box sx={{ mb: 1 }}>
              <CheckinNoteField
                key={item.checkin.id}
                checkin={item.checkin}
                onSave={onSaveNote}
              />
            </Box>

            <Box sx={{ mt: 1, mb: 0.5 }}>
              <CheckinImageStrip
                checkin={item.checkin}
                onAttach={onAttachImage}
                onRemove={onRemoveImage}
              />
            </Box>
          </>
        )}
      </Box>

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={closeMenu}
      >
        <DeleteMenuItem
          onClick={() => {
            onRemove();
            closeMenu();
          }}
        />
      </Menu>
    </Box>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
  journey: Journey | null;
  pins: Pin[];
  paused: boolean;
  onRemoveItem: (item: {
    milestone: Milestone | undefined;
    checkin: JourneyCheckin | undefined;
  }) => void;
  onAttachImage: (checkin: JourneyCheckin, image: Image) => Promise<void>;
  onRemoveImage: (checkin: JourneyCheckin, imageId: number) => Promise<boolean>;
  onSaveNote: (
    checkin: JourneyCheckin,
    note: string | null
  ) => Promise<boolean>;
  onStartClick: () => void;
  onPauseClick: () => void;
  onResumeClick: () => void | Promise<void>;
  onEndClick: () => void;
};

function JourneyProgressSheet({
  open,
  onClose,
  onOpen,
  journey,
  pins,
  paused,
  onRemoveItem,
  onAttachImage,
  onRemoveImage,
  onSaveNote,
  onStartClick,
  onPauseClick,
  onResumeClick,
  onEndClick
}: Props) {
  const dictionary = useDictionary();
  const formatLocal = useLocalDateTime();

  const imagesByPin = new Map<number | null, string | undefined>(
    pins.map((pin) => [pin.id, pinPhotos(pin)[0]?.avatar])
  );

  const checkinsByPin = new Map<number | null, JourneyCheckin>();

  for (const checkin of (journey?.checkins ?? []).toSorted((a, b) =>
    a.checked_in_at.localeCompare(b.checked_in_at)
  )) {
    if (checkin.pin_id !== null && !checkinsByPin.has(checkin.pin_id)) {
      checkinsByPin.set(checkin.pin_id, checkin);
    }
  }

  const plannedItems: TimelineItem[] = (journey?.milestones ?? []).map(
    (milestone: Milestone) => ({
      key: `milestone-${milestone.id}`,
      spot: {
        name: milestone.name,
        latitude: milestone.latitude,
        longitude: milestone.longitude
      },
      image: imagesByPin.get(milestone.pin_id),
      checkin:
        milestone.pin_id === null
          ? undefined
          : checkinsByPin.get(milestone.pin_id),
      pinId: milestone.pin_id,
      milestone
    })
  );

  const plannedCheckinIds = new Set(
    plannedItems.map((item) => item.checkin?.id)
  );

  const extraItems: TimelineItem[] = (journey?.checkins ?? [])
    .filter((checkin) => !plannedCheckinIds.has(checkin.id))
    .map((checkin) => ({
      key: `checkin-${checkin.id}`,
      spot: checkin.spot,
      image: imagesByPin.get(checkin.pin_id),
      checkin,
      pinId: checkin.pin_id,
      milestone: undefined
    }));

  const items = [...plannedItems, ...extraItems];

  const visitedCount = plannedItems.filter((item) => item.checkin).length;
  const progress =
    plannedItems.length > 0 ? (visitedCount / plannedItems.length) * 100 : 0;

  const [resuming, setResuming] = useState(false);

  const handleRecordingToggle = async () => {
    if (!paused) {
      onPauseClick();
      return;
    }

    setResuming(true);

    try {
      await onResumeClick();
    } finally {
      setResuming(false);
    }
  };

  const formatTime = (value: string) => formatLocal(value, TIME_OPTIONS);

  return (
    <BottomSheet open={open} onClose={onClose} onOpen={onOpen}>
      <Box sx={{ flexShrink: 0, px: 2, pb: 2.5 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between'
          }}
        >
          <Typography
            variant="subtitle1"
            component="h2"
            noWrap
            sx={{
              fontWeight: 600
            }}
          >
            {dictionary.milestones}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              ml: 1
            }}
          >
            {visitedCount} / {plannedItems.length}
          </Typography>
        </Box>

        {plannedItems.length > 0 && (
          <LinearProgress
            variant="determinate"
            value={progress}
            color="success"
            sx={{ mt: 1, height: 8, borderRadius: 4 }}
          />
        )}
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2 }}>
        {items.map((item) => (
          <TimelineRow
            key={item.key}
            item={item}
            timeLabel={
              item.checkin ? formatTime(item.checkin.checked_in_at) : null
            }
            onRemove={() => onRemoveItem(item)}
            onAttachImage={onAttachImage}
            onRemoveImage={onRemoveImage}
            onSaveNote={onSaveNote}
          />
        ))}
      </Box>

      <Box
        sx={{
          flexShrink: 0,
          px: 2,
          pt: 1.5,
          pb: 2,
          borderTop: '1px solid',
          borderColor: 'divider'
        }}
      >
        {journey?.started_at ? (
          <Stack spacing={1}>
            <Button
              fullWidth
              variant="outlined"
              color="inherit"
              loading={resuming}
              startIcon={paused ? <PlayArrow /> : <Pause />}
              onClick={handleRecordingToggle}
            >
              {paused
                ? dictionary['resume journey recording']
                : dictionary['pause journey recording']}
            </Button>
            <Button
              fullWidth
              disableElevation
              variant="contained"
              color="success"
              startIcon={<Check />}
              onClick={onEndClick}
            >
              {dictionary['end journey']}
            </Button>
          </Stack>
        ) : (
          <Button
            fullWidth
            disableElevation
            variant="contained"
            color="secondary"
            startIcon={<DirectionsWalk />}
            onClick={onStartClick}
          >
            {dictionary['start journey']}
          </Button>
        )}
      </Box>
    </BottomSheet>
  );
}

export default JourneyProgressSheet;
