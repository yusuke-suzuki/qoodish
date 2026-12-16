import { AddPhotoAlternate, Lock } from '@mui/icons-material';
import {
  Avatar,
  ButtonBase,
  CardHeader,
  Skeleton,
  type SxProps
} from '@mui/material';
import type { ReactNode } from 'react';
import type { AppMap, Pin } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import DrawerPuller from '../common/DrawerPuller.tsx';
import MapAvatar from '../common/MapAvatar.tsx';

type Props = {
  map: AppMap | null;
  pins: Pin[];
  draggable?: boolean;
  action?: ReactNode;
  onAddThumbnail?: () => void;
  sx?: SxProps;
};

function MobileMiniMapHeader({
  map,
  pins,
  draggable,
  action,
  onAddThumbnail,
  sx
}: Props) {
  const dictionary = useDictionary();

  return (
    <>
      {draggable && <DrawerPuller />}
      <CardHeader
        sx={sx}
        avatar={
          map && !map.image && onAddThumbnail ? (
            <ButtonBase
              focusRipple
              onClick={onAddThumbnail}
              title={dictionary['add thumbnail']}
              aria-label={dictionary['add thumbnail']}
              sx={{ borderRadius: 1 }}
            >
              <Avatar
                variant="rounded"
                sx={{
                  width: 64,
                  height: 64,
                  bgcolor: 'action.hover',
                  color: 'text.secondary'
                }}
              >
                <AddPhotoAlternate fontSize="large" />
              </Avatar>
            </ButtonBase>
          ) : map ? (
            <MapAvatar
              alt={map.name}
              src={map.image?.card}
              variant="rounded"
              sx={{ width: 64, height: 64 }}
            />
          ) : (
            <Skeleton variant="rounded" width={64} height={64} />
          )
        }
        title={map ? map.name : <Skeleton width="100%" />}
        subheader={
          map ? (
            `${pins.length} ${dictionary['pins count']}`
          ) : (
            <Skeleton width="50%" />
          )
        }
        action={
          action ??
          (map?.private ? (
            <Lock
              fontSize="small"
              color="action"
              titleAccess={dictionary.private}
            />
          ) : null)
        }
        slotProps={{
          root: {
            sx: { pt: 0 }
          },
          content: {
            sx: { minWidth: 0 }
          },
          title: {
            variant: 'subtitle1',
            component: 'h1',
            noWrap: true,
            sx: { fontWeight: 600 }
          },
          subheader: {
            variant: 'body2',
            component: 'div',
            noWrap: true,
            color: 'textSecondary'
          }
        }}
      />
    </>
  );
}

export default MobileMiniMapHeader;
