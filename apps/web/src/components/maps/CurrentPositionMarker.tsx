import { Add, MyLocation } from '@mui/icons-material';
import {
  Avatar,
  Badge,
  Button,
  CardActions,
  CardContent,
  CardHeader,
  Divider,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Popover,
  Tooltip,
  Typography
} from '@mui/material';
import { keyframes } from '@mui/material/styles';
import type { Profile } from '@qoodish/api-contract';
import { useEffect, useRef, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';
import ProfileAvatar from '../common/ProfileAvatar.tsx';
import { HOVERED_MARKER_Z_INDEX } from './constants.ts';
import MarkerView from './MarkerView.tsx';

const ripple = keyframes({
  '0%': {
    transform: 'scale(.8)',
    opacity: 1
  },
  '100%': {
    transform: 'scale(2.4)',
    opacity: 0
  }
});

type Props = {
  profile: Profile | null;
  onCreatePinClick: (position: google.maps.LatLngLiteral) => void;
  disableCreatePin: boolean;
  onOpen: () => void;
};

function CurrentPositionMarker({
  profile,
  onCreatePinClick,
  disableCreatePin,
  onOpen
}: Props) {
  const { loadLibrary, currentPosition } = useGoogleMap();

  const dictionary = useDictionary();

  const [position, setPosition] = useState<google.maps.LatLng | null>(null);
  const [open, setOpen] = useState(false);

  const ref = useRef<HTMLDivElement | null>(null);

  const [popoverAnchorEl, setPopoverAnchorEl] = useState<HTMLDivElement | null>(
    null
  );

  const handlePopoverOpen = () => {
    setPopoverAnchorEl(ref.current);
    onOpen();
  };

  const handlePopoverClose = () => {
    setPopoverAnchorEl(null);
  };

  const handleTooltipClose = () => {
    setOpen(false);
  };

  const handleTooltipOpen = () => {
    setOpen(true);
  };

  const handleCreatePinClick = () => {
    setPopoverAnchorEl(null);

    if (position) {
      onCreatePinClick(position.toJSON());
    }
  };

  const popoverOpen = Boolean(popoverAnchorEl);

  const popoverId = popoverOpen ? 'current-position' : undefined;

  useEffect(() => {
    if (!loadLibrary || !currentPosition) {
      return;
    }

    let cancelled = false;

    const initPosition = async () => {
      const coreLibrary = await loadLibrary('core');

      if (!coreLibrary) {
        return;
      }

      const { LatLng } = coreLibrary;

      if (cancelled) {
        return;
      }

      setPosition(
        new LatLng(
          currentPosition.coords.latitude,
          currentPosition.coords.longitude
        )
      );
    };

    initPosition();

    return () => {
      cancelled = true;
    };
  }, [loadLibrary, currentPosition]);

  if (!position) {
    return null;
  }

  return (
    <>
      <MarkerView
        position={position}
        zIndex={open ? HOVERED_MARKER_Z_INDEX : undefined}
        onClick={handlePopoverOpen}
        onMouseEnter={handleTooltipOpen}
        onMouseLeave={handleTooltipClose}
      >
        <Tooltip
          title={
            <Typography noWrap variant="subtitle2">
              {dictionary['current position']}
            </Typography>
          }
          open={open}
          arrow
          slotProps={{
            popper: {
              disablePortal: true
            }
          }}
        >
          <Avatar
            role="img"
            sx={{
              bgcolor: 'secondary.light',
              boxShadow: 6,
              overflow: 'visible'
            }}
            ref={ref}
            aria-label={dictionary['current position']}
          >
            <Badge
              overlap="circular"
              anchorOrigin={{
                vertical: 'bottom',
                horizontal: 'right'
              }}
              variant="dot"
              slotProps={{
                badge: {
                  sx: {
                    bgcolor: '#44b700',
                    color: '#44b700',
                    boxShadow: (theme) =>
                      `0 0 0 2px ${(theme.vars ?? theme).palette.background.paper}`,
                    '&::after': {
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: '100%',
                      borderRadius: '50%',
                      animation: `${ripple} 1.2s infinite ease-in-out`,
                      border: '1px solid currentColor',
                      content: '""'
                    }
                  }
                }
              }}
            >
              <ProfileAvatar profile={profile} size={32} />
            </Badge>
          </Avatar>
        </Tooltip>
      </MarkerView>
      <Popover
        id={popoverId}
        open={popoverOpen}
        anchorEl={popoverAnchorEl}
        onClose={handlePopoverClose}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'left'
        }}
        slotProps={{
          paper: {
            sx: {
              width: {
                xs: 240,
                sm: 320
              }
            }
          }
        }}
        disableScrollLock
      >
        <CardHeader
          avatar={
            <ProfileAvatar profile={profile} size={64} variant="rounded" />
          }
          title={profile?.name}
          subheader={profile?.biography}
          slotProps={{
            title: {
              sx: { fontWeight: 600 }
            }
          }}
        />
        <Divider />
        <CardContent>
          <List disablePadding>
            <ListItem disablePadding>
              <ListItemIcon>
                <MyLocation />
              </ListItemIcon>
              <ListItemText
                secondary={`${position.lat()}, ${position.lng()}`}
              />
            </ListItem>
          </List>
        </CardContent>
        <CardActions>
          <Button
            variant="contained"
            color="secondary"
            fullWidth
            size="small"
            disabled={disableCreatePin}
            onClick={handleCreatePinClick}
            startIcon={<Add />}
          >
            {dictionary['add to map']}
          </Button>
        </CardActions>
      </Popover>
    </>
  );
}

export default CurrentPositionMarker;
