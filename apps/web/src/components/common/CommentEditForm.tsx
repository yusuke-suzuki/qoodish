import { Box, Button, TextField } from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState, useTransition } from 'react';
import { updateComment } from '../../actions/comments.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import type { CommentItem, ContentRef } from '../../lib/contentRefs.ts';

type Props = {
  subject: ContentRef;
  comment: CommentItem;
  onCancel: () => void;
  onSaved: () => void;
};

export default function CommentEditForm({
  subject,
  comment,
  onCancel,
  onSaved
}: Props) {
  const dictionary = useDictionary();
  const [body, setBody] = useState(comment.body);
  const [isPending, startTransition] = useTransition();

  const changed = body.trim() !== '' && body !== comment.body;

  const handleSave = () => {
    startTransition(async () => {
      const result = await updateComment(subject, comment.id, body).catch(
        () => null
      );

      if (!result?.success) {
        enqueueSnackbar(result?.error ?? dictionary['an error occurred'], {
          variant: 'error'
        });
        return;
      }

      enqueueSnackbar(dictionary['edit comment success'], {
        variant: 'success'
      });
      onSaved();
    });
  };

  return (
    <Box sx={{ mt: 0.5 }}>
      <TextField
        fullWidth
        multiline
        autoFocus
        size="small"
        value={body}
        disabled={isPending}
        onChange={(event) => setBody(event.target.value)}
        slotProps={{ htmlInput: { 'aria-label': dictionary.edit } }}
      />
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 1 }}>
        <Button onClick={onCancel} disabled={isPending} color="inherit">
          {dictionary.cancel}
        </Button>
        <Button
          onClick={handleSave}
          disabled={!changed}
          loading={isPending}
          color="secondary"
          variant="contained"
        >
          {dictionary.save}
        </Button>
      </Box>
    </Box>
  );
}
