import { Check, Flag, Place } from '@mui/icons-material';
import { Avatar, AvatarGroup, Badge, Tooltip, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import type { Pin } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import { useGoogleMap } from '../../hooks/useGoogleMap.ts';
import { pinPhotos } from '../../utils/pinPhotos.ts';
import { spreadFrom } from '../../utils/spreadTransition.ts';
import { HOVERED_MARKER_Z_INDEX, MARKER_SIZE } from './constants.ts';
import MarkerView from './MarkerView.tsx';

// AvatarGroup draws a 2px border around each avatar, outside its size.
const AVATAR_SIZE = MARKER_SIZE - 4;
// How far the avatar behind peeks out from the one in front.
const STACK_PEEK = 12;

type Props = {
  pins: Pin[];
  milestone?: 'planned' | 'visited';
  // The point a spread marker is moved from, which is the group's rather than
  // its own pin's, so that every marker of the group moves from the same one.
  origin?: google.maps.LatLngLiteral;
  offset?: { x: number; y: number };
  collapsed?: boolean;
  zIndex?: number;
  autoFocus?: boolean;
  onClick: () => void;
};

function PinMarker({
  pins,
  milestone,
  origin,
  offset,
  collapsed = false,
  zIndex,
  autoFocus,
  onClick
}: Props) {
  const { loadLibrary } = useGoogleMap();
  const dictionary = useDictionary();

  const [pin] = pins;

  const [position, setPosition] = useState<google.maps.LatLng | null>(null);

  const lat = origin?.lat ?? pin.latitude;
  const lng = origin?.lng ?? pin.longitude;

  const [open, setOpen] = useState(false);

  const handleTooltipClose = () => {
    setOpen(false);
  };

  const handleTooltipOpen = () => {
    setOpen(true);
  };

  useEffect(() => {
    if (!loadLibrary) {
      return;
    }

    let cancelled = false;

    const updatePosition = async () => {
      const coreLibrary = await loadLibrary('core');

      if (!coreLibrary) {
        return;
      }

      const { LatLng } = coreLibrary;

      if (cancelled) {
        return;
      }

      setPosition(new LatLng(lat, lng));
    };

    updatePosition();

    return () => {
      cancelled = true;
    };
  }, [loadLibrary, lat, lng]);

  if (!position) {
    return null;
  }

  const label =
    pins.length > 1
      ? dictionary['pin group label']
          .replace('{name}', pin.name)
          .replace('{count}', String(pins.length - 1))
      : pin.name;

  // Only the first two pins are drawn, so a group never grows wider than one
  // peek and never shows a surplus count.
  const stack = pins.slice(0, 2);

  const avatars = (
    <AvatarGroup
      spacing={MARKER_SIZE - STACK_PEEK}
      // Center the front avatar, rather than the whole stack, on the pin.
      sx={{ ml: `${(stack.length - 1) * STACK_PEEK}px` }}
    >
      {stack.map((stackedPin) => (
        <Avatar
          key={stackedPin.id}
          src={pinPhotos(stackedPin)[0]?.avatar}
          sx={{
            width: AVATAR_SIZE,
            height: AVATAR_SIZE,
            bgcolor: 'background.paper',
            boxShadow: 6
          }}
          slotProps={{
            img: {
              alt: stackedPin.name,
              loading: 'lazy'
            }
          }}
        >
          <Place color="primary" fontSize="small" />
        </Avatar>
      ))}
    </AvatarGroup>
  );

  return (
    <MarkerView
      position={position}
      offset={offset}
      zIndex={open ? HOVERED_MARKER_Z_INDEX : zIndex}
      autoFocus={autoFocus}
      onMouseEnter={handleTooltipOpen}
      onMouseLeave={handleTooltipClose}
      onClick={onClick}
    >
      <Tooltip
        title={
          <Typography noWrap variant="subtitle2">
            {label}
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
        <Badge
          role="img"
          aria-label={
            milestone
              ? `${label} — ${dictionary[`${milestone} milestone`]}`
              : label
          }
          invisible={milestone === undefined}
          badgeContent={
            milestone === 'visited' ? (
              <Check sx={{ fontSize: 12 }} />
            ) : (
              <Flag sx={{ fontSize: 12 }} />
            )
          }
          color={milestone === 'visited' ? 'success' : 'primary'}
          overlap="circular"
          slotProps={{
            badge: {
              sx: {
                border: '2px solid',
                borderColor: 'background.paper'
              }
            }
          }}
          sx={offset ? spreadFrom(offset, { collapsed }) : undefined}
        >
          {avatars}
        </Badge>
      </Tooltip>
    </MarkerView>
  );
}

export default PinMarker;
