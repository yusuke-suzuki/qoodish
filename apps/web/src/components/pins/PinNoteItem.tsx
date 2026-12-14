import { Comment } from '@mui/icons-material';
import {
  Box,
  ButtonBase,
  CardActions,
  CardContent,
  CardHeader,
  IconButton,
  Link as MuiLink,
  Stack
} from '@mui/material';
import { useState } from 'react';
import type { NoteItem } from '../../../types/index.ts';
import useDeleteNote from '../../hooks/useDeleteNote.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import useRelativeTime from '../../hooks/useRelativeTime.ts';
import useSyncedState from '../../hooks/useSyncedState.ts';
import { notePageTitle } from '../../utils/noteTitle.ts';
import { responsiveImage } from '../../utils/responsiveImage.ts';
import AuthorAvatar from '../common/AuthorAvatar.tsx';
import { COMMENT_FORM_ID } from '../common/CommentForm.tsx';
import ExpandableText from '../common/ExpandableText.tsx';
import Link from '../common/Link.tsx';
import NoteDialogs, { type NoteDialog } from '../common/NoteDialogs.tsx';
import ShareButton from '../common/ShareButton.tsx';
import LikeNoteButton from '../notes/LikeNoteButton.tsx';
import NoteMenuButton from '../notes/NoteMenuButton.tsx';

const THUMBNAIL_SIZE = 96;

type Props = {
  note: NoteItem;
  onChanged: () => void;
};

export default function PinNoteItem({ note, onChanged }: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const formatRelativeTime = useRelativeTime();
  const deleteNote = useDeleteNote();

  const [dialog, setDialog] = useState<NoteDialog>(null);
  const [liked, setLiked] = useSyncedState(note.liked ?? false);

  const { author, pin } = note;
  const notePath = `/notes/${note.id}`;

  return (
    <Box component="article">
      <CardHeader
        avatar={<AuthorAvatar author={author} />}
        title={
          <MuiLink
            component={Link}
            href={localePath(`/users/${author.id}`)}
            color="inherit"
            underline="hover"
            sx={{ overflowWrap: 'anywhere' }}
          >
            {author.name}
          </MuiLink>
        }
        subheader={
          <MuiLink
            component={Link}
            href={localePath(notePath)}
            color="inherit"
            underline="hover"
          >
            <time dateTime={note.created_at}>
              {formatRelativeTime(note.created_at)}
            </time>
          </MuiLink>
        }
        action={
          <NoteMenuButton
            note={note}
            onEditClick={() => setDialog('edit')}
            onDeleteClick={() => deleteNote(note, onChanged, onChanged)}
            onReportClick={() => setDialog('report')}
            onMuted={onChanged}
            onBlocked={onChanged}
          />
        }
      />

      <CardContent sx={{ pt: 0 }}>
        <ExpandableText variant="body2" lines={4}>
          {note.body}
        </ExpandableText>

        {note.images.length > 0 && (
          <Stack direction="row" spacing={1} sx={{ mt: 1, overflowX: 'auto' }}>
            {note.images.map((image, index) => (
              <ButtonBase
                key={image.id}
                component="a"
                href={image.url}
                target="_blank"
                rel="noreferrer"
                sx={{
                  flexShrink: 0,
                  width: THUMBNAIL_SIZE,
                  height: THUMBNAIL_SIZE,
                  borderRadius: 1,
                  overflow: 'hidden'
                }}
              >
                <Box
                  component="img"
                  {...responsiveImage(image, `${THUMBNAIL_SIZE}px`)}
                  alt={
                    note.images.length > 1
                      ? `${pin.name} (${index + 1}/${note.images.length})`
                      : pin.name
                  }
                  loading="lazy"
                  sx={{
                    display: 'block',
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover'
                  }}
                />
              </ButtonBase>
            ))}
          </Stack>
        )}
      </CardContent>

      <CardActions>
        <LikeNoteButton note={note} liked={liked} onLikedChange={setLiked} />
        <IconButton
          LinkComponent={Link}
          href={localePath(`${notePath}#${COMMENT_FORM_ID}`)}
          title={dictionary.comment}
          aria-label={dictionary.comment}
        >
          <Comment />
        </IconButton>
        <ShareButton title={notePageTitle(dictionary, note)} path={notePath} />
      </CardActions>

      <NoteDialogs
        note={note}
        dialog={dialog}
        onClose={() => setDialog(null)}
        onEdited={onChanged}
      />
    </Box>
  );
}
