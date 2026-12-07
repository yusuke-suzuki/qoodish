import { Favorite, FavoriteBorder } from '@mui/icons-material';
import { Checkbox, Tooltip } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type ChangeEvent, useContext, useTransition } from 'react';
import type { NoteItem } from '../../../types/index.ts';
import { likeNote, unlikeNote } from '../../actions/notes.ts';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useSyncedState from '../../hooks/useSyncedState.ts';

type Props = {
  note: NoteItem;
};

export default function LikeNoteButton({ note }: Props) {
  const { authenticated, setSignInRequired } = useContext(AuthContext);
  const dictionary = useDictionary();

  const [checked, setChecked] = useSyncedState(note.liked ?? false);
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
          ? await likeNote(note.pin.id, note.id)
          : await unlikeNote(note.pin.id, note.id);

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
