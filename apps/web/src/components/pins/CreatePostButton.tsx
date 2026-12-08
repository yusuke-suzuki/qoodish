import { AddComment } from '@mui/icons-material';
import { useState } from 'react';
import type { Pin } from '../../../types/index.ts';
import { createPost } from '../../actions/posts.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import ActionButton from '../common/ActionButton.tsx';
import PostFormDialog from '../common/PostFormDialog.tsx';

type Props = {
  pin: Pin;
  onCreated: () => void;
};

export default function CreatePostButton({ pin, onCreated }: Props) {
  const dictionary = useDictionary();

  const [dialogOpen, setDialogOpen] = useState(false);

  if (!pin.editable || pin.posts.some((post) => post.editable)) {
    return null;
  }

  return (
    <>
      <ActionButton
        icon={<AddComment />}
        label={dictionary['create post']}
        onClick={() => setDialogOpen(true)}
      />

      <PostFormDialog
        open={dialogOpen}
        title={dictionary['create post']}
        pin={pin}
        successMessage={dictionary['create post success']}
        onClose={() => setDialogOpen(false)}
        onSubmit={(params) => createPost(pin.id, params)}
        onSaved={onCreated}
      />
    </>
  );
}
