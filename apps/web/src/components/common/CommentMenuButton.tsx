import { Edit, MoreVert, ReportProblem } from '@mui/icons-material';
import {
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem
} from '@mui/material';
import type { Profile } from '@qoodish/api-contract';
import { useRef, useState } from 'react';
import useBlock from '../../hooks/useBlock.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useMute from '../../hooks/useMute.ts';
import type { CommentItem } from '../../lib/contentRefs.ts';
import BlockMenuItem from './BlockMenuItem.tsx';
import BlockUserDialog from './BlockUserDialog.tsx';
import DeleteMenuItem from './DeleteMenuItem.tsx';
import MuteMenuItem from './MuteMenuItem.tsx';

type Props = {
  comment: CommentItem;
  onReportClick: (comment: CommentItem) => void;
  currentProfile?: Profile | null;
  onDeleteClick?: (comment: CommentItem) => void;
  onEditClick?: (comment: CommentItem) => void;
};

export default function CommentMenuButton({
  comment,
  onReportClick,
  currentProfile,
  onDeleteClick,
  onEditClick
}: Props) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);

  const dictionary = useDictionary();
  const { pending: blockPending, block } = useBlock();
  const { pending: mutePending, mute } = useMute();

  const isAuthor = currentProfile?.id === comment.author.id;

  const handleReportClick = () => {
    setAnchorEl(null);

    onReportClick(comment);
  };

  const handleEditClick = () => {
    setAnchorEl(null);

    onEditClick?.(comment);
  };

  const handleDeleteClick = () => {
    setAnchorEl(null);

    onDeleteClick?.(comment);
  };

  const handleMuteClick = () => {
    setAnchorEl(null);

    mute(comment.author.id);
  };

  const handleBlockClick = () => {
    setAnchorEl(null);

    setBlockDialogOpen(true);
  };

  const handleBlockConfirm = async () => {
    const blocked = await block(comment.author.id);

    if (!blocked) {
      return;
    }

    setBlockDialogOpen(false);
  };

  return (
    <>
      <IconButton
        ref={buttonRef}
        onClick={() => setAnchorEl(buttonRef.current)}
        disabled={blockPending || mutePending}
        title={dictionary.more}
        aria-label={dictionary.more}
      >
        <MoreVert />
      </IconButton>
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
      >
        {currentProfile && !isAuthor && (
          <MuteMenuItem muting={false} onClick={handleMuteClick} />
        )}
        {currentProfile && !isAuthor && (
          <BlockMenuItem blocking={false} onClick={handleBlockClick} />
        )}
        {!isAuthor && (
          <MenuItem onClick={handleReportClick}>
            <ListItemIcon>
              <ReportProblem fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary['report content']} />
          </MenuItem>
        )}
        {onEditClick && isAuthor && (
          <MenuItem onClick={handleEditClick}>
            <ListItemIcon>
              <Edit fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary.edit} />
          </MenuItem>
        )}
        {onDeleteClick && comment.deletable && (
          <DeleteMenuItem onClick={handleDeleteClick} />
        )}
      </Menu>

      <BlockUserDialog
        open={blockDialogOpen}
        loading={blockPending}
        onClose={() => setBlockDialogOpen(false)}
        onConfirm={handleBlockConfirm}
      />
    </>
  );
}
