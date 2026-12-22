import { Box, Button, Stack, TextField } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import {
  type ReactNode,
  useContext,
  useState,
  useSyncExternalStore,
  useTransition
} from 'react';
import { createComment } from '../../actions/comments.ts';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import type { ContentRef } from '../../lib/contentRefs.ts';
import PosterAvatar from './PosterAvatar.tsx';

export const COMMENT_FORM_ID = 'comment';

const subscribeToHash = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

const linkedToForm = () => window.location.hash === `#${COMMENT_FORM_ID}`;

type Props = {
  subject: ContentRef;
  onCommentAdded: () => void;
  collapsedAction?: ReactNode;
};

const CommentForm = ({ subject, onCommentAdded, collapsedAction }: Props) => {
  const { authenticated, setSignInRequired } = useContext(AuthContext);

  const linked = useSyncExternalStore(
    subscribeToHash,
    linkedToForm,
    () => false
  );
  const [toggled, setActive] = useState<boolean | null>(null);
  const active = toggled ?? linked;
  const [comment, setComment] = useState('');
  const [isPending, startTransition] = useTransition();

  const dictionary = useDictionary();

  const handleSendClick = () => {
    if (!authenticated) {
      setSignInRequired(true);
      return;
    }

    startTransition(async () => {
      try {
        const result = await createComment(subject, comment);

        if (result.success) {
          enqueueSnackbar(dictionary['added comment'], { variant: 'success' });

          setActive(false);
          setComment('');
          onCommentAdded();
        } else {
          enqueueSnackbar(result.error, { variant: 'error' });
        }
      } catch (_error) {
        enqueueSnackbar(dictionary['comment failed'], { variant: 'error' });
      }
    });
  };

  return (
    <Stack
      id={COMMENT_FORM_ID}
      spacing={1}
      sx={{
        width: '100%'
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          gap: active ? 0 : 1
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            width: '100%',
            gap: 2
          }}
        >
          <PosterAvatar />

          <TextField
            fullWidth
            value={comment}
            placeholder={dictionary['add comment']}
            onFocus={() => setActive(true)}
            autoFocus={active}
            multiline={active}
            onChange={(e) => setComment(e.target.value)}
            slotProps={{
              input: {
                disableUnderline: true
              }
            }}
          />
        </Box>

        {collapsedAction && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center'
            }}
          >
            {!active && collapsedAction}
          </Box>
        )}
      </Box>

      {active && (
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'flex-end',
            width: '100%',
            gap: 1
          }}
        >
          <Button
            onClick={() => {
              setActive(false);
              setComment('');
            }}
            disabled={isPending}
            color="inherit"
          >
            {dictionary.cancel}
          </Button>

          <Button
            onClick={handleSendClick}
            color="secondary"
            disabled={!comment}
            loading={isPending}
            variant="contained"
          >
            {dictionary.post}
          </Button>
        </Box>
      )}
    </Stack>
  );
};

export default CommentForm;
