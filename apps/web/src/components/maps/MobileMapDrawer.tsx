import {
  Box,
  ButtonBase,
  CardActions,
  CardContent,
  Divider,
  Skeleton,
  SwipeableDrawer,
  type Theme,
  Typography
} from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import type { AppMap, Coauthor, Pin, Profile } from '@qoodish/api-contract';
import { type KeyboardEvent, type PointerEvent, useId, useRef } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import type { Chapter } from '../../lib/chapters.ts';
import { mapPermits } from '../../utils/mapPermits.ts';
import { mapTitle } from '../../utils/mapTitle.ts';
import ActionButtonGroup from '../common/ActionButtonGroup.tsx';
import DrawerPuller from '../common/DrawerPuller.tsx';
import ShareButton from '../common/ShareButton.tsx';
import BookmarkButton from './BookmarkButton.tsx';
import Coauthors from './Coauthors.tsx';
import { drawerBleeding } from './constants.ts';
import MapCardHeader from './MapCardHeader.tsx';
import MapDetailTabs from './MapDetailTabs.tsx';
import MapMenuButton from './MapMenuButton.tsx';
import MobileMiniMapHeader from './MobileMiniMapHeader.tsx';
import PrivateMapChip from './PrivateMapChip.tsx';
import RemoveBookmarkButton from './RemoveBookmarkButton.tsx';

const TAP_SLOP = 10;

type Props = {
  map: AppMap | null;
  pins: Pin[];
  coauthors: Coauthor[];
  chapters: Chapter[];
  currentProfile: Profile | null;
  onEditClick: () => void;
  onDeleteClick: () => void;
  onReportClick: () => void;
  onPinPropertiesClick: () => void;
  onSaved: () => void;
  onPinClick: (pin: Pin) => void;
  pinDrawerOpen: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function MobileMapDrawer({
  map,
  pins,
  coauthors,
  chapters,
  currentProfile,
  onEditClick,
  onDeleteClick,
  onReportClick,
  onPinPropertiesClick,
  onSaved,
  onPinClick,
  pinDrawerOpen,
  open,
  onOpenChange
}: Props) {
  const dictionary = useDictionary();
  const sheetId = useId();
  const sheetOpen = pinDrawerOpen ? false : open;
  const tapStart = useRef<{ x: number; y: number } | null>(null);

  const handlePinClick = (pin: Pin) => {
    onPinClick(pin);
  };

  const handleSwipeAreaPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    tapStart.current = { x: event.clientX, y: event.clientY };
  };

  // A touch makes MUI show the drawer under the finger while it waits to see
  // whether a swipe follows, so the tap's click lands on the drawer instead.
  // The swipe area keeps the touch pointer captured and still sees it leave.
  // Opening waits until MUI has put the drawer back on its touchend, or the
  // drawer stays at its closed offset with no transition to move it.
  const handleSwipeAreaPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = tapStart.current;
    tapStart.current = null;

    if (
      event.pointerType !== 'mouse' &&
      start &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < TAP_SLOP
    ) {
      setTimeout(() => onOpenChange(true));
    }
  };

  const handleSwipeAreaKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpenChange(true);
    }
  };

  return (
    <>
      {map && (
        <Typography
          variant="h6"
          component="h1"
          sx={{ ...visuallyHidden, display: { md: 'none' } }}
        >
          {map.name}
        </Typography>
      )}
      <SwipeableDrawer
        anchor="bottom"
        variant="temporary"
        hideBackdrop
        disableSwipeToOpen={false}
        open={sheetOpen}
        onOpen={() => onOpenChange(true)}
        onClose={() => onOpenChange(false)}
        swipeAreaWidth={drawerBleeding}
        sx={{
          zIndex: (theme) => theme.zIndex.appBar - 1,
          display: { xs: 'block', md: 'none' }
        }}
        slotProps={{
          root: {
            keepMounted: true
          },
          swipeArea: {
            role: 'button',
            tabIndex: 0,
            'aria-label': dictionary['show map details'],
            'aria-expanded': sheetOpen,
            'aria-controls': sheetId,
            onClick: () => onOpenChange(true),
            onPointerDown: handleSwipeAreaPointerDown,
            onPointerUp: handleSwipeAreaPointerUp,
            onKeyDown: handleSwipeAreaKeyDown,
            sx: {
              zIndex: (theme: Theme) => theme.zIndex.appBar - 2,
              display: { xs: 'block', md: 'none' },
              '&:focus-visible': {
                outline: (theme: Theme) =>
                  `2px solid ${theme.palette.primary.main}`,
                outlineOffset: -2
              }
            }
          },
          paper: {
            id: sheetId,
            sx: {
              height: `calc(100% - ${drawerBleeding}px)`,
              overflow: 'visible',
              display: 'flex',
              flexDirection: 'column',
              // The bleeding header below forms the sheet's visual top edge
              // and carries the rounded corners instead.
              borderTopLeftRadius: 0,
              borderTopRightRadius: 0
            }
          }
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            top: -drawerBleeding,
            visibility: 'visible',
            right: 0,
            left: 0,
            bgcolor: 'background.paper',
            height: drawerBleeding,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16
          }}
        >
          <ButtonBase
            disabled={!sheetOpen}
            aria-label={dictionary['hide map details']}
            aria-expanded={sheetOpen}
            aria-controls={sheetId}
            onClick={() => onOpenChange(false)}
            sx={{ width: '100%', minHeight: 24 }}
          >
            <DrawerPuller />
          </ButtonBase>
          <MobileMiniMapHeader
            map={map}
            pins={pins}
            onAddThumbnail={
              currentProfile && mapPermits(map, 'edit_map')
                ? onEditClick
                : undefined
            }
          />
        </Box>
        <Divider />
        <Box sx={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {map?.private && (
            <Box sx={{ px: 2, pt: 2 }}>
              <PrivateMapChip />
            </Box>
          )}
          <MapCardHeader
            map={map}
            action={
              <MapMenuButton
                map={map}
                currentProfile={currentProfile}
                onReportClick={onReportClick}
                onEditClick={onEditClick}
                onDeleteClick={onDeleteClick}
                onPinPropertiesClick={onPinPropertiesClick}
              />
            }
          />

          <CardContent sx={{ pt: 0, pb: 0 }}>
            {map ? (
              <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap' }}>
                {map.description}
              </Typography>
            ) : (
              <>
                <Skeleton />
                <Skeleton />
              </>
            )}
          </CardContent>
          <CardActions sx={{ p: 2 }}>
            <ActionButtonGroup>
              {map?.editable ? null : map?.bookmarking ? (
                <RemoveBookmarkButton
                  map={map}
                  currentProfile={currentProfile}
                  onSaved={onSaved}
                />
              ) : (
                <BookmarkButton map={map} onSaved={onSaved} />
              )}
              {map && (
                <ShareButton
                  title={mapTitle(map)}
                  path={`/maps/${map.id}`}
                  labeled
                />
              )}
            </ActionButtonGroup>
          </CardActions>
          <Divider />
          <CardContent>
            <Coauthors
              coauthors={coauthors}
              map={map}
              currentProfile={currentProfile}
              headingVariant="subtitle2"
            />
          </CardContent>
          <Divider />
          <MapDetailTabs
            pins={pins}
            editable={Boolean(map?.editable)}
            chapters={chapters}
            onPinClick={handlePinClick}
          />
        </Box>
      </SwipeableDrawer>
    </>
  );
}

export default MobileMapDrawer;
