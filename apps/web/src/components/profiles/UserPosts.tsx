import { Reviews } from '@mui/icons-material';
import { Button, Stack } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState, useTransition } from 'react';
import type { PostItem } from '../../../types/index.ts';
import { fetchMoreMyPosts, fetchMoreUserPosts } from '../../actions/posts.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLoadMoreOnVisible from '../../hooks/useLoadMoreOnVisible.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import LoadingStatus from '../common/LoadingStatus.tsx';
import NoContents from '../common/NoContents.tsx';
import PlaceTile from '../common/PlaceTile.tsx';
import TileGrid from '../common/TileGrid.tsx';

type Props = {
  userId: number;
  initialPosts: PostItem[];
  nextCursor: string | null;
  isOwnProfile: boolean;
};

export default function UserPosts({
  userId,
  initialPosts,
  nextCursor,
  isOwnProfile
}: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();

  const [posts, setPosts] = useState(initialPosts);
  const [cursor, setCursor] = useState(nextCursor);
  const [isPending, startTransition] = useTransition();

  const loadMore = () => {
    if (!cursor || isPending) return;

    startTransition(async () => {
      try {
        const page = isOwnProfile
          ? await fetchMoreMyPosts(cursor)
          : await fetchMoreUserPosts(userId, cursor);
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

  return (
    <>
      {posts.length < 1 && !isPending && !cursor && (
        <NoContents message={dictionary['pins will see here']} icon={Reviews} />
      )}

      <LoadingStatus loading={isPending} />

      <TileGrid
        items={posts}
        itemKey={(post) => post.id}
        loading={isPending}
        renderItem={(post) => (
          <PlaceTile
            href={localePath(`/posts/${post.id}`)}
            images={post.images}
            name={post.pin.name}
            mapName={post.pin.map.name}
          />
        )}
      />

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
