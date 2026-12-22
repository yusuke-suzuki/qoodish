import {
  Box,
  List,
  ListItem,
  ListItemAvatar,
  ListItemSecondaryAction,
  ListItemText,
  Link as MuiLink,
  Typography
} from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { useState } from 'react';
import { deleteComment, restoreComment } from '../../actions/comments.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import useRelativeTime from '../../hooks/useRelativeTime.ts';
import useUndoSnackbar from '../../hooks/useUndoSnackbar.tsx';
import type { CommentItem, ContentRef } from '../../lib/contentRefs.ts';
import { COMMENT_RESTORABLE_FOR_MS } from '../../utils/restorablePeriods.ts';
import AuthorAvatar from './AuthorAvatar.tsx';
import CommentEditForm from './CommentEditForm.tsx';
import CommentMenuButton from './CommentMenuButton.tsx';
import LikeCommentButton from './LikeCommentButton.tsx';
import Link from './Link.tsx';
import ProfileBoundary from './ProfileBoundary.tsx';
import ReportDialog from './ReportDialog.tsx';

type Props = {
  subject: ContentRef;
  comments: CommentItem[];
  onChanged: () => void;
  onLiked: () => void;
};

const CommentList = ({ subject, comments, onChanged, onLiked }: Props) => {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const formatRelativeTime = useRelativeTime();
  const showUndo = useUndoSnackbar();

  const [currentComment, setCurrentComment] = useState<CommentItem | null>(
    null
  );
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const handleEdited = (commentId: number) => {
    setEditingId((current) => (current === commentId ? null : current));
    onChanged();
  };

  const handleDeleteClick = async (comment: CommentItem) => {
    const result = await deleteComment(subject, comment.id).catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete comment failed'], {
        variant: 'error'
      });
      return;
    }

    setEditingId((current) => (current === comment.id ? null : current));
    onChanged();
    showUndo(
      dictionary['delete comment success'],
      () => restoreComment(subject, comment.id),
      onChanged,
      { restorableForMs: COMMENT_RESTORABLE_FOR_MS }
    );
  };

  const handleReportClick = (comment: CommentItem) => {
    setCurrentComment(comment);
    setReportDialogOpen(true);
  };

  return (
    <>
      <List disablePadding>
        {comments.map((comment) => (
          <ListItem key={comment.id} disableGutters disablePadding dense>
            <ListItemAvatar>
              <AuthorAvatar author={comment.author} />
            </ListItemAvatar>
            <ListItemText
              primary={
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}
                >
                  <MuiLink
                    underline="hover"
                    color="inherit"
                    component={Link}
                    href={localePath(`/users/${comment.author.id}`)}
                    title={comment.author.name}
                    sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
                  >
                    {comment.author.name}
                  </MuiLink>

                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                      flexShrink: 0
                    }}
                  >
                    {formatRelativeTime(comment.created_at)}
                    {comment.updated_at !== comment.created_at &&
                      ` · ${dictionary.edited}`}
                  </Typography>
                </Box>
              }
              secondary={
                <>
                  {editingId === comment.id ? (
                    <CommentEditForm
                      subject={subject}
                      comment={comment}
                      onCancel={() => setEditingId(null)}
                      onSaved={() => handleEdited(comment.id)}
                    />
                  ) : (
                    <Box component="span" sx={{ whiteSpace: 'pre-wrap' }}>
                      {comment.body}
                    </Box>
                  )}
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <LikeCommentButton
                      subject={subject}
                      comment={comment}
                      onSaved={onLiked}
                    />
                    {comment.likes_count ? comment.likes_count : null}
                  </Box>
                </>
              }
              slotProps={{ secondary: { component: 'div' } }}
            />
            <ListItemSecondaryAction>
              <ProfileBoundary>
                {(profile) => (
                  <CommentMenuButton
                    comment={comment}
                    onReportClick={handleReportClick}
                    onDeleteClick={handleDeleteClick}
                    onEditClick={
                      editingId === null
                        ? (target) => setEditingId(target.id)
                        : undefined
                    }
                    currentProfile={profile}
                  />
                )}
              </ProfileBoundary>
            </ListItemSecondaryAction>
          </ListItem>
        ))}
      </List>

      <ReportDialog
        open={reportDialogOpen}
        onClose={() => setReportDialogOpen(false)}
        moderatableType="Comment"
        moderatableId={currentComment ? currentComment.id : null}
      />
    </>
  );
};

export default CommentList;
