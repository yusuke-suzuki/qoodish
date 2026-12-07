'use client';

import { KeyboardArrowLeft } from '@mui/icons-material';
import { Box, Button } from '@mui/material';
import { useRouter } from 'next/navigation';
import type { PostItem } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import Link from '../common/Link.tsx';
import PostCard from '../common/PostCard.tsx';

type Props = {
  post: PostItem;
};

export default function PostDetail({ post }: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();

  const pinPath = localePath(`/maps/${post.pin.map.id}/pins/${post.pin.id}`);

  return (
    <>
      <PostCard
        post={post}
        detail
        onEdited={router.refresh}
        onDeleted={() => router.replace(pinPath)}
      />

      <Box sx={{ mt: 2 }}>
        <Button
          color="secondary"
          startIcon={<KeyboardArrowLeft />}
          LinkComponent={Link}
          href={pinPath}
        >
          {dictionary['back to map']}
        </Button>
      </Box>
    </>
  );
}
