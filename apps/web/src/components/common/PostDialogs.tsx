import type { Pin, PostItem } from '../../../types/index.ts';
import { updatePost } from '../../actions/posts.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import DeletePostDialog from '../posts/DeletePostDialog.tsx';
import PostFormDialog from './PostFormDialog.tsx';
import ReportDialog from './ReportDialog.tsx';

export type PostDialog = 'edit' | 'delete' | 'report' | null;

type Props = {
  post: PostItem;
  dialog: PostDialog;
  onClose: () => void;
  onEdited: (post: PostItem) => void;
  onDeleted: (post: PostItem) => void;
};

export default function PostDialogs({
  post,
  dialog,
  onClose,
  onEdited,
  onDeleted
}: Props) {
  const dictionary = useDictionary();

  const handleSaved = (saved: Pin) => {
    const edited = saved.posts.find(({ id }) => id === post.id);

    if (edited) {
      onEdited({ ...post, ...edited });
    }
  };

  return (
    <>
      <PostFormDialog
        open={dialog === 'edit'}
        title={dictionary['edit a post']}
        pin={post.pin}
        successMessage={dictionary['edit post success']}
        defaultBody={post.body}
        defaultImages={post.images}
        onClose={onClose}
        onSubmit={(params) => updatePost(post.pin.id, post.id, params)}
        onSaved={handleSaved}
      />
      <DeletePostDialog
        post={post}
        open={dialog === 'delete'}
        onClose={onClose}
        onDeleted={() => onDeleted(post)}
      />
      <ReportDialog
        open={dialog === 'report'}
        onClose={onClose}
        moderatableType="Post"
        moderatableId={post.id}
      />
    </>
  );
}
