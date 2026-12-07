import { enqueueSnackbar } from 'notistack';
import type { PostItem } from '../../../types/index.ts';
import { deletePost } from '../../actions/posts.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import ConfirmDeleteDialog from '../common/ConfirmDeleteDialog.tsx';

type Props = {
  post: PostItem;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
};

export default function DeletePostDialog({
  post,
  open,
  onClose,
  onDeleted
}: Props) {
  const dictionary = useDictionary();

  const handleConfirm = async () => {
    try {
      const result = await deletePost(
        post.pin.id,
        post.id,
        post.pin.map.id,
        post.author.id
      );

      if (result.success) {
        enqueueSnackbar(dictionary['delete post success'], {
          variant: 'success'
        });

        onClose();
        onDeleted();
        return;
      }

      enqueueSnackbar(result.error ?? dictionary['delete post failed'], {
        variant: 'error'
      });
    } catch (_error) {
      enqueueSnackbar(dictionary['delete post failed'], { variant: 'error' });
    }
  };

  return (
    <ConfirmDeleteDialog
      open={open}
      title={dictionary['sure to delete post']}
      description={dictionary['delete post detail']}
      onClose={onClose}
      onConfirm={handleConfirm}
    />
  );
}
