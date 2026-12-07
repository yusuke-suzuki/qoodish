import { Favorite, FavoriteBorder } from '@mui/icons-material';
import { Checkbox, Tooltip } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type ChangeEvent, useContext, useTransition } from 'react';
import type { PostItem } from '../../../types/index.ts';
import { likePost, unlikePost } from '../../actions/posts.ts';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';

type Props = {
  post: PostItem;
  liked: boolean;
  onLikedChange: (liked: boolean) => void;
};

export default function LikePostButton({
  post,
  liked: checked,
  onLikedChange: setChecked
}: Props) {
  const { authenticated, setSignInRequired } = useContext(AuthContext);
  const dictionary = useDictionary();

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
          ? await likePost(post.pin.id, post.id)
          : await unlikePost(post.pin.id, post.id);

        if (result.success) {
          const message = next ? 'liked!' : 'unliked';
          enqueueSnackbar(dictionary[message], { variant: 'info' });
          return;
        }

        setChecked(!next);
        enqueueSnackbar(result.error, { variant: 'error' });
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
        icon={<FavoriteBorder />}
        checkedIcon={<Favorite />}
        checked={checked}
        disabled={isPending}
        onChange={handleChange}
      />
    </Tooltip>
  );
}
