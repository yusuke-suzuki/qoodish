import { AddPhotoAlternate, Map as MapIcon } from '@mui/icons-material';
import {
  ButtonBase,
  Card,
  CardActions,
  CardContent,
  CardMedia,
  Divider,
  Skeleton,
  Typography
} from '@mui/material';
import type { AppMap, Coauthor, Pin, Profile } from '@qoodish/api-contract';
import useDictionary from '../../hooks/useDictionary.ts';
import type { Chapter } from '../../lib/chapters.ts';
import { mapPermits } from '../../utils/mapPermits.ts';
import { mapTitle } from '../../utils/mapTitle.ts';
import { responsiveImage } from '../../utils/responsiveImage.ts';
import ActionButtonGroup from '../common/ActionButtonGroup.tsx';
import MediaPlaceholder from '../common/MediaPlaceholder.tsx';
import ShareButton from '../common/ShareButton.tsx';
import BookmarkButton from './BookmarkButton.tsx';
import Coauthors from './Coauthors.tsx';
import MapCardHeader from './MapCardHeader.tsx';
import MapDetailTabs from './MapDetailTabs.tsx';
import MapMenuButton from './MapMenuButton.tsx';
import PrivateMapChip from './PrivateMapChip.tsx';
import RemoveBookmarkButton from './RemoveBookmarkButton.tsx';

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
};

export default function MapSummaryCard({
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
  onPinClick
}: Props) {
  const dictionary = useDictionary();

  return (
    // Docked against the bar and the edge of the screen rather than laid on
    // the page, so the theme's corners have nothing to round off.
    <Card
      square
      sx={{
        height: '100%',
        width: '100%',
        overflowY: 'auto'
      }}
    >
      {map?.image ? (
        <CardMedia
          component="img"
          alt={map.name}
          {...responsiveImage(map.image, '360px')}
          width={1200}
          height={630}
          sx={{
            height: 180
          }}
        />
      ) : currentProfile && mapPermits(map, 'edit_map') ? (
        <ButtonBase
          focusRipple
          onClick={onEditClick}
          sx={{
            width: '100%',
            height: 180,
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
            bgcolor: 'action.hover',
            color: 'text.secondary',
            transition: (theme) => theme.transitions.create('background-color'),
            '&:hover': {
              bgcolor: 'action.selected'
            }
          }}
        >
          <AddPhotoAlternate fontSize="large" />
          <Typography variant="body2">{dictionary['add thumbnail']}</Typography>
        </ButtonBase>
      ) : (
        <MediaPlaceholder
          icon={MapIcon}
          sx={{ aspectRatio: 'auto', width: '100%', height: 180 }}
        />
      )}
      <CardContent sx={{ pb: 0 }}>
        {map ? (
          <Typography
            variant="h5"
            component="h1"
            gutterBottom={map?.private}
            sx={{
              fontWeight: 600
            }}
          >
            {map.name}
          </Typography>
        ) : (
          <Skeleton height={70} />
        )}

        {map?.private && <PrivateMapChip />}
      </CardContent>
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
          headingVariant="subtitle1"
        />
      </CardContent>
      <Divider />
      <MapDetailTabs
        pins={pins}
        editable={Boolean(map?.editable)}
        chapters={chapters}
        onPinClick={onPinClick}
      />
    </Card>
  );
}
