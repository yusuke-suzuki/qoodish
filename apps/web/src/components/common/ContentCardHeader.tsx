import {
  Box,
  CardHeader,
  Link as MuiLink,
  type SxProps,
  Typography
} from '@mui/material';
import type { ReactNode } from 'react';
import type { MapRef, UserSummary } from '../../../types/index.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import useRelativeTime from '../../hooks/useRelativeTime.ts';
import AuthorAvatar from './AuthorAvatar.tsx';
import Link from './Link.tsx';

type Props = {
  author: UserSummary | undefined;
  map: MapRef | undefined;
  createdAt: string | undefined;
  action: ReactNode;
  hideMapLink?: boolean;
  sx?: SxProps;
};

function ContentCardHeader({
  author,
  map,
  createdAt,
  action,
  hideMapLink,
  sx
}: Props) {
  const localePath = useLocalePath();
  const formatRelativeTime = useRelativeTime();

  return (
    <CardHeader
      sx={sx}
      avatar={author && <AuthorAvatar author={author} />}
      action={action}
      title={
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <MuiLink
            underline="hover"
            color="inherit"
            component={Link}
            href={localePath(`/users/${author?.id}`)}
            title={author?.name}
            sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
          >
            {author?.name}
          </MuiLink>

          {hideMapLink ? null : (
            <Typography variant="body2" color="text.secondary">
              {createdAt && formatRelativeTime(createdAt)}
            </Typography>
          )}
        </Box>
      }
      subheader={
        hideMapLink ? (
          <Typography variant="body2" color="text.secondary">
            {createdAt && formatRelativeTime(createdAt)}
          </Typography>
        ) : (
          <MuiLink
            underline="hover"
            component={Link}
            href={localePath(`/maps/${map?.id}`)}
            title={map?.name}
          >
            {map?.name}
          </MuiLink>
        )
      }
    />
  );
}

export default ContentCardHeader;
