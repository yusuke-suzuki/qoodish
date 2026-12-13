import { enqueueSnackbar } from 'notistack';
import type { CommentItem, ContentRef } from '../../../types/index.ts';
import { deleteComment } from '../../actions/comments.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import ConfirmDialog from './ConfirmDialog.tsx';

type Props = {
  subject: ContentRef;
  comment: CommentItem | null;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
};

const DeleteCommentDialog = ({
  subject,
  comment,
  open,
  onClose,
  onDeleted
}: Props) => {
  const dictionary = useDictionary();

  const handleConfirm = async () => {
    if (!comment) {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      return;
    }

    try {
      const result = await deleteComment(subject, comment.id);

      if (result.success) {
        enqueueSnackbar(dictionary['delete comment success'], {
          variant: 'success'
        });

        onClose();
        onDeleted();
        return;
      }

      enqueueSnackbar(result.error ?? dictionary['delete comment failed'], {
        variant: 'error'
      });
    } catch (_error) {
      enqueueSnackbar(dictionary['delete comment failed'], {
        variant: 'error'
      });
    }
  };

  return (
    <ConfirmDialog
      open={open}
      title={dictionary['delete comment']}
      description={dictionary['sure to delete comment']}
      confirmLabel={dictionary.delete}
      confirmColor="error"
      onClose={onClose}
      onConfirm={handleConfirm}
    />
  );
};

export default DeleteCommentDialog;
