'use client';

import { Reviews } from '@mui/icons-material';
import { Box, Button, Stack } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState, useTransition } from 'react';
import type { PostItem } from '../../../types/index.ts';
import { fetchMoreTimelinePosts } from '../../actions/posts.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLoadMoreOnVisible from '../../hooks/useLoadMoreOnVisible.ts';
import CreateMapButton from '../common/CreateMapButton.tsx';
import DiscoverButton from '../common/DiscoverButton.tsx';
import LoadingStatus from '../common/LoadingStatus.tsx';
import NoContents from '../common/NoContents.tsx';
import PostCard from '../common/PostCard.tsx';
import TimelinePinCardSkeleton from './TimelinePinCardSkeleton.tsx';

type Props = {
  initialPosts: PostItem[];
  nextCursor: string | null;
};

const skeletonKeys = ['skeleton-1', 'skeleton-2'];

export default function Timeline({ initialPosts, nextCursor }: Props) {
  const dictionary = useDictionary();

  const [posts, setPosts] = useState(initialPosts);
  const [cursor, setCursor] = useState(nextCursor);
  const [isPending, startTransition] = useTransition();

  const loadMore = () => {
    if (!cursor || isPending) return;

    startTransition(async () => {
      try {
        const page = await fetchMoreTimelinePosts(cursor);
        setPosts((prev) => [...prev, ...page.items]);
        setCursor(page.nextCursor);
      } catch {
        enqueueSnackbar(dictionary['load more failed'], { variant: 'error' });
      }
    });
  };

  const canLoadMore = !isPending && !!cursor;
  const loadMoreRef = useLoadMoreOnVisible<HTMLButtonElement>(
    loadMore,
    canLoadMore,
    cursor
  );

  const replacePost = (edited: PostItem) => {
    setPosts((prev) =>
      prev.map((post) => (post.id === edited.id ? edited : post))
    );
  };

  const removePost = (removed: PostItem) => {
    setPosts((prev) => prev.filter((post) => post.id !== removed.id));
  };

  const removePostsByAuthor = (authorId: number) => {
    setPosts((prev) => prev.filter((post) => post.author.id !== authorId));
  };

  return (
    <>
      {posts.length < 1 && !isPending && !cursor && (
        <NoContents
          message={dictionary['empty timeline']}
          icon={Reviews}
          action={
            <>
              <DiscoverButton />
              <CreateMapButton />
            </>
          }
        />
      )}

      <LoadingStatus loading={isPending} />

      <Box sx={{ display: 'grid', gap: 3 }} aria-busy={isPending}>
        {posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onEdited={replacePost}
            onDeleted={removePost}
            onMuted={removePostsByAuthor}
            onBlocked={removePostsByAuthor}
          />
        ))}

        {isPending &&
          skeletonKeys.map((key) => <TimelinePinCardSkeleton key={key} />)}
      </Box>

      <Stack alignItems="center" sx={{ mt: 2 }}>
        {canLoadMore && (
          <Button ref={loadMoreRef} onClick={loadMore} color="secondary">
            {dictionary['load more']}
          </Button>
        )}
      </Stack>
    </>
  );
}
