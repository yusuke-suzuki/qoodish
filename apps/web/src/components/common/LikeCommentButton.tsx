import { Favorite, FavoriteBorder } from '@mui/icons-material';
import { Checkbox, Tooltip } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type ChangeEvent, useContext, useState, useTransition } from 'react';
import { likeComment, unlikeComment } from '../../actions/commentLikes.ts';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import type { CommentItem, ContentRef } from '../../lib/contentRefs.ts';

type Props = {
  subject: ContentRef;
  comment: CommentItem;
  onSaved?: () => void;
};

export default function LikeCommentButton({
  subject,
  comment,
  onSaved
}: Props) {
  const { authenticated, setSignInRequired } = useContext(AuthContext);
  const dictionary = useDictionary();

  const [checked, setChecked] = useState(comment.liked ?? false);
  const [isPending, startTransition] = useTransition();

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!authenticated) {
      setSignInRequired(true);
      return;
    }

    const next = event.target.checked;
    setChecked(next);

    startTransition(async () => {
      try {
        const result = next
          ? await likeComment(subject, comment.id)
          : await unlikeComment(subject, comment.id);

        if (result.success) {
          if (onSaved) {
            onSaved();
          }
        } else {
          setChecked(!next);
          enqueueSnackbar(result.error, { variant: 'error' });
        }
      } catch (_error) {
        setChecked(!next);
        enqueueSnackbar(dictionary['an error occurred'], {
          variant: 'error'
        });
      }
    });
  };

  return (
    <Tooltip
      title={checked ? dictionary['button unlike'] : dictionary['button like']}
    >
      <Checkbox
        size="small"
        icon={<FavoriteBorder fontSize="small" />}
        checkedIcon={<Favorite fontSize="small" />}
        checked={checked}
        disabled={isPending}
        onChange={handleChange}
      />
    </Tooltip>
  );
}
