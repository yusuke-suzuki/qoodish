import { Comment } from '@mui/icons-material';
import {
  Box,
  ButtonBase,
  CardActions,
  CardContent,
  CardHeader,
  IconButton,
  Link as MuiLink,
  Stack
} from '@mui/material';
import { useState } from 'react';
import type { PostItem } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import useRelativeTime from '../../hooks/useRelativeTime.ts';
import { responsiveImage } from '../../utils/responsiveImage.ts';
import AuthorAvatar from '../common/AuthorAvatar.tsx';
import ExpandableText from '../common/ExpandableText.tsx';
import Link from '../common/Link.tsx';
import PostDialogs, { type PostDialog } from '../common/PostDialogs.tsx';
import ShareButton from '../common/ShareButton.tsx';
import LikePostButton from '../posts/LikePostButton.tsx';
import PostMenuButton from '../posts/PostMenuButton.tsx';

const THUMBNAIL_SIZE = 96;

type Props = {
  post: PostItem;
  onChanged: () => void;
  onDeleted: () => void;
};

export default function PinPostItem({ post, onChanged, onDeleted }: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const formatRelativeTime = useRelativeTime();

  const [dialog, setDialog] = useState<PostDialog>(null);
  const [liked, setLiked] = useState(post.liked ?? false);

  const { author, pin } = post;
  const postPath = `/posts/${post.id}`;

  return (
    <Box component="article">
      <CardHeader
        avatar={<AuthorAvatar author={author} />}
        title={
          <MuiLink
            component={Link}
            href={localePath(`/users/${author.id}`)}
            color="inherit"
            underline="hover"
            sx={{ overflowWrap: 'anywhere' }}
          >
            {author.name}
          </MuiLink>
        }
        subheader={
          <time dateTime={post.created_at}>
            {formatRelativeTime(post.created_at)}
          </time>
        }
        action={
          <PostMenuButton
            post={post}
            onEditClick={() => setDialog('edit')}
            onDeleteClick={() => setDialog('delete')}
            onReportClick={() => setDialog('report')}
            onMuted={onChanged}
            onBlocked={onChanged}
          />
        }
      />

      <CardContent sx={{ pt: 0 }}>
        <ExpandableText variant="body2" lines={4}>
          {post.body}
        </ExpandableText>

        {post.images.length > 0 && (
          <Stack direction="row" spacing={1} sx={{ mt: 1, overflowX: 'auto' }}>
            {post.images.map((image, index) => (
              <ButtonBase
                key={image.id}
                component="a"
                href={image.url}
                target="_blank"
                rel="noreferrer"
                sx={{
                  flexShrink: 0,
                  width: THUMBNAIL_SIZE,
                  height: THUMBNAIL_SIZE,
                  borderRadius: 1,
                  overflow: 'hidden'
                }}
              >
                <Box
                  component="img"
                  {...responsiveImage(image, `${THUMBNAIL_SIZE}px`)}
                  alt={
                    post.images.length > 1
                      ? `${pin.name} (${index + 1}/${post.images.length})`
                      : pin.name
                  }
                  loading="lazy"
                  sx={{
                    display: 'block',
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover'
                  }}
                />
              </ButtonBase>
            ))}
          </Stack>
        )}
      </CardContent>

      <CardActions>
        <LikePostButton post={post} liked={liked} onLikedChange={setLiked} />
        <IconButton
          LinkComponent={Link}
          href={localePath(postPath)}
          title={dictionary.comment}
          aria-label={dictionary.comment}
        >
          <Comment />
        </IconButton>
        <ShareButton title={pin.name} path={postPath} />
      </CardActions>

      <PostDialogs
        post={post}
        dialog={dialog}
        onClose={() => setDialog(null)}
        onEdited={onChanged}
        onDeleted={onDeleted}
      />
    </Box>
  );
}
