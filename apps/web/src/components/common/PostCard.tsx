'use client';

import { Comment } from '@mui/icons-material';
import {
  Card,
  CardActions,
  CardContent,
  IconButton,
  Link as MuiLink,
  Typography
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ContentRef, PostItem } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import LikePostButton from '../posts/LikePostButton.tsx';
import PostMenuButton from '../posts/PostMenuButton.tsx';
import CommentForm from './CommentForm.tsx';
import CommentList from './CommentList.tsx';
import ContentCardHeader from './ContentCardHeader.tsx';
import ExpandableText from './ExpandableText.tsx';
import Link from './Link.tsx';
import PhotoGrid from './PhotoGrid.tsx';
import PostDialogs, { type PostDialog } from './PostDialogs.tsx';
import ShareButton from './ShareButton.tsx';

type Props = {
  post: PostItem;
  onEdited: (post: PostItem) => void;
  onDeleted: (post: PostItem) => void;
  onMuted?: (authorId: number) => void;
  onBlocked?: (authorId: number) => void;
  detail?: boolean;
};

export default function PostCard({
  post,
  onEdited,
  onDeleted,
  onMuted,
  onBlocked,
  detail
}: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();

  const [dialog, setDialog] = useState<PostDialog>(null);
  const [liked, setLiked] = useState(post.liked ?? false);

  const { pin } = post;
  const postPath = `/posts/${post.id}`;

  const subject: ContentRef = { type: 'post', id: post.id, pinId: pin.id };

  const closeDialog = () => setDialog(null);

  const likeAndShare = (
    <>
      <LikePostButton post={post} liked={liked} onLikedChange={setLiked} />
      <ShareButton title={pin.name} path={postPath} />
    </>
  );

  return (
    <Card>
      <ContentCardHeader
        author={post.author}
        map={pin.map}
        createdAt={post.created_at}
        action={
          <PostMenuButton
            post={post}
            onEditClick={() => setDialog('edit')}
            onDeleteClick={() => setDialog('delete')}
            onReportClick={() => setDialog('report')}
            onMuted={onMuted}
            onBlocked={onBlocked}
            hideDetail={detail}
          />
        }
      />
      <CardContent sx={{ pt: 0 }}>
        <Typography variant="h5" component="h2" gutterBottom>
          <MuiLink
            underline="hover"
            color="inherit"
            component={Link}
            href={localePath(`/maps/${pin.map.id}/pins/${pin.id}`)}
          >
            {pin.name}
          </MuiLink>
        </Typography>

        <ExpandableText lines={detail ? undefined : 6} sx={{ mb: 1 }}>
          {post.body}
        </ExpandableText>

        {post.images.length > 0 && (
          <PhotoGrid images={post.images} title={pin.name} />
        )}
      </CardContent>
      {detail ? (
        <CardActions sx={{ p: 2 }}>
          <CommentForm
            subject={subject}
            onCommentAdded={router.refresh}
            collapsedAction={likeAndShare}
          />
        </CardActions>
      ) : (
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
      )}

      {detail && post.comments.length > 0 && (
        <CardContent>
          <CommentList
            subject={subject}
            comments={post.comments}
            onDeleted={router.refresh}
            onLiked={router.refresh}
          />
        </CardContent>
      )}

      <PostDialogs
        post={post}
        dialog={dialog}
        onClose={closeDialog}
        onEdited={onEdited}
        onDeleted={onDeleted}
      />
    </Card>
  );
}
