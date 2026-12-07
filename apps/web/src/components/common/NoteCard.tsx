'use client';

import { Comment } from '@mui/icons-material';
import {
  Card,
  CardActions,
  CardContent,
  IconButton,
  Link as MuiLink,
  Typography
} from '@mui/material';
import { useState } from 'react';
import type { NoteItem } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import LikeNoteButton from '../notes/LikeNoteButton.tsx';
import NoteMenuButton from '../notes/NoteMenuButton.tsx';
import ContentCardHeader from './ContentCardHeader.tsx';
import Link from './Link.tsx';
import NoteDialogs, { type NoteDialog } from './NoteDialogs.tsx';
import PhotoGrid from './PhotoGrid.tsx';
import ShareButton from './ShareButton.tsx';

type Props = {
  note: NoteItem;
  onEdited: (note: NoteItem) => void;
  onDeleted: (note: NoteItem) => void;
  onMuted?: (authorId: number) => void;
  onBlocked?: (authorId: number) => void;
};

export default function NoteCard({
  note,
  onEdited,
  onDeleted,
  onMuted,
  onBlocked
}: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();

  const [dialog, setDialog] = useState<NoteDialog>(null);

  const { pin } = note;
  const notePath = `/notes/${note.id}`;

  const closeDialog = () => setDialog(null);

  return (
    <Card>
      <ContentCardHeader
        author={note.author}
        map={pin.map}
        createdAt={note.created_at}
        action={
          <NoteMenuButton
            note={note}
            onEditClick={() => setDialog('edit')}
            onDeleteClick={() => setDialog('delete')}
            onReportClick={() => setDialog('report')}
            onMuted={onMuted}
            onBlocked={onBlocked}
          />
        }
      />
      <CardContent sx={{ pt: 0 }}>
        <Typography variant="h5" component="h2" gutterBottom>
          <MuiLink
            underline="hover"
            color="inherit"
            component={Link}
            href={localePath(`/maps/${pin.map.id}/pins/${pin.id}`)}
          >
            {pin.name}
          </MuiLink>
        </Typography>

        <Typography component="p" gutterBottom sx={{ whiteSpace: 'pre-wrap' }}>
          {note.body}
        </Typography>

        {note.images.length > 0 && (
          <PhotoGrid images={note.images} title={pin.name} />
        )}
      </CardContent>
      <CardActions>
        <LikeNoteButton note={note} />

        <IconButton
          LinkComponent={Link}
          href={localePath(notePath)}
          title={dictionary.comment}
          aria-label={dictionary.comment}
        >
          <Comment />
        </IconButton>

        <ShareButton title={pin.name} path={notePath} />
      </CardActions>

      <NoteDialogs
        note={note}
        dialog={dialog}
        onClose={closeDialog}
        onEdited={onEdited}
        onDeleted={onDeleted}
      />
    </Card>
  );
}
