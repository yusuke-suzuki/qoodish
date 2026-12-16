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
  href?: string;
  action: ReactNode;
  sx?: SxProps;
};

function ContentCardHeader({
  author,
  map,
  createdAt,
  href,
  action,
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

          {createdAt && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary'
              }}
            >
              {href ? (
                <MuiLink
                  underline="hover"
                  color="inherit"
                  component={Link}
                  href={href}
                >
                  <time dateTime={createdAt}>
                    {formatRelativeTime(createdAt)}
                  </time>
                </MuiLink>
              ) : (
                <time dateTime={createdAt}>
                  {formatRelativeTime(createdAt)}
                </time>
              )}
            </Typography>
          )}
        </Box>
      }
      subheader={
        <MuiLink
          underline="hover"
          component={Link}
          href={localePath(`/maps/${map?.id}`)}
          title={map?.name}
        >
          {map?.name}
        </MuiLink>
      }
    />
  );
}

export default ContentCardHeader;
