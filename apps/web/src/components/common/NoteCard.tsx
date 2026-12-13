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
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ContentRef, NoteItem } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import useSyncedState from '../../hooks/useSyncedState.ts';
import { noteTitle } from '../../utils/noteTitle.ts';
import LikeNoteButton from '../notes/LikeNoteButton.tsx';
import NoteMenuButton from '../notes/NoteMenuButton.tsx';
import CommentForm, { COMMENT_FORM_ID } from './CommentForm.tsx';
import CommentList from './CommentList.tsx';
import ContentCardHeader from './ContentCardHeader.tsx';
import ExpandableText from './ExpandableText.tsx';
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
  detail?: boolean;
};

export default function NoteCard({
  note,
  onEdited,
  onDeleted,
  onMuted,
  onBlocked,
  detail
}: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();

  const [dialog, setDialog] = useState<NoteDialog>(null);
  const [liked, setLiked] = useSyncedState(note.liked ?? false);

  const { pin } = note;
  const notePath = `/notes/${note.id}`;

  const subject: ContentRef = { type: 'note', id: note.id, pinId: pin.id };

  const closeDialog = () => setDialog(null);

  const likeAndShare = (
    <>
      <LikeNoteButton note={note} liked={liked} onLikedChange={setLiked} />
      <ShareButton
        title={noteTitle(dictionary, pin.name, note.author.name)}
        path={notePath}
      />
    </>
  );

  return (
    <Card>
      <ContentCardHeader
        author={note.author}
        map={pin.map}
        createdAt={note.created_at}
        href={detail ? undefined : localePath(notePath)}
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

        <ExpandableText lines={detail ? undefined : 6} sx={{ mb: 1 }}>
          {note.body}
        </ExpandableText>

        {note.images.length > 0 && (
          <PhotoGrid images={note.images} title={pin.name} />
        )}
      </CardContent>
      {detail ? (
        <CardActions sx={{ p: 2 }}>
          <CommentForm
            subject={subject}
            onCommentAdded={router.refresh}
            collapsedAction={likeAndShare}
          />
        </CardActions>
      ) : (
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

          <ShareButton
            title={noteTitle(dictionary, pin.name, note.author.name)}
            path={notePath}
          />
        </CardActions>
      )}

      {detail && note.comments.length > 0 && (
        <CardContent>
          <CommentList
            subject={subject}
            comments={note.comments}
            onDeleted={router.refresh}
            onLiked={router.refresh}
          />
        </CardContent>
      )}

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
