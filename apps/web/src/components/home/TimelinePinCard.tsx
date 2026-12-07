'use client';

import { Comment } from '@mui/icons-material';
import {
  Card,
  CardActions,
  CardContent,
  IconButton,
  Typography
} from '@mui/material';
import type { Pin } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import ContentCardHeader from '../common/ContentCardHeader.tsx';
import Link from '../common/Link.tsx';
import PhotoGrid from '../common/PhotoGrid.tsx';
import ProfileBoundary from '../common/ProfileBoundary.tsx';
import ShareButton from '../common/ShareButton.tsx';
import LikePinButton from '../pins/LikePinButton.tsx';
import PinMenuButton from '../pins/PinMenuButton.tsx';

type Props = {
  pin: Pin;
  onReportClick: (pin: Pin) => void;
  onMuted: (authorId: number) => void;
  onBlocked: (authorId: number) => void;
};

export default function TimelinePinCard({
  pin,
  onReportClick,
  onMuted,
  onBlocked
}: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();

  return (
    <Card>
      <ContentCardHeader
        author={pin.author}
        map={pin.map}
        createdAt={pin.created_at}
        action={
          <ProfileBoundary>
            {(profile) => (
              <PinMenuButton
                pin={pin}
                currentProfile={profile}
                onReportClick={onReportClick}
                onMuted={onMuted}
                onBlocked={onBlocked}
              />
            )}
          </ProfileBoundary>
        }
      />
      <CardContent sx={{ pt: 0 }}>
        <Typography variant="h5" component="h2" gutterBottom>
          {pin.name}
        </Typography>

        <Typography component="p" gutterBottom sx={{ whiteSpace: 'pre-wrap' }}>
          {pin.comment}
        </Typography>

        {pin.images.length > 0 && (
          <PhotoGrid images={pin.images} title={pin.name} />
        )}
      </CardContent>
      <CardActions>
        <LikePinButton pin={pin} />

        <IconButton
          LinkComponent={Link}
          href={localePath(`/pins/${pin.id}`)}
          title={dictionary.comment}
          aria-label={dictionary.comment}
        >
          <Comment />
        </IconButton>

        <ShareButton title={pin.name} path={`/pins/${pin.id}`} />
      </CardActions>
    </Card>
  );
}
