import {
  ArrowForward,
  Delete,
  Edit,
  MoreVert,
  ReportProblem
} from '@mui/icons-material';
import {
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useContext, useRef, useState } from 'react';
import type { PostItem } from '../../../types/index.ts';
import AuthContext from '../../context/AuthContext.ts';
import useBlock from '../../hooks/useBlock.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import useMute from '../../hooks/useMute.ts';
import BlockMenuItem from '../common/BlockMenuItem.tsx';
import BlockUserDialog from '../common/BlockUserDialog.tsx';
import MuteMenuItem from '../common/MuteMenuItem.tsx';

type Props = {
  post: PostItem;
  onEditClick: () => void;
  onDeleteClick: () => void;
  onReportClick: () => void;
  onMuted?: (authorId: number) => void;
  onBlocked?: (authorId: number) => void;
  hideDetail?: boolean;
};

export default function PostMenuButton({
  post,
  onEditClick,
  onDeleteClick,
  onReportClick,
  onMuted,
  onBlocked,
  hideDetail
}: Props) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);

  const { push } = useRouter();
  const localePath = useLocalePath();
  const dictionary = useDictionary();
  const { authenticated } = useContext(AuthContext);
  const { pending: blockPending, block, unblock } = useBlock();
  const { pending: mutePending, mute, unmute } = useMute();

  const { author } = post;
  const isAuthor = Boolean(post.editable);
  const isOtherUser = authenticated && !isAuthor;

  const select = (action: () => void) => () => {
    setAnchorEl(null);
    action();
  };

  const handleMuteClick = async () => {
    setAnchorEl(null);

    if (author.muting) {
      unmute(author.id);
      return;
    }

    if (await mute(author.id)) {
      onMuted?.(author.id);
    }
  };

  const handleBlockClick = () => {
    setAnchorEl(null);

    if (author.blocking) {
      unblock(author.id);
    } else {
      setBlockDialogOpen(true);
    }
  };

  const handleBlockConfirm = async () => {
    if (!(await block(author.id))) {
      return;
    }

    setBlockDialogOpen(false);
    onBlocked?.(author.id);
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
        {hideDetail ? null : (
          <MenuItem
            onClick={select(() => push(localePath(`/posts/${post.id}`)))}
          >
            <ListItemIcon>
              <ArrowForward fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary.detail} />
          </MenuItem>
        )}
        {isOtherUser && (
          <MuteMenuItem
            muting={Boolean(author.muting)}
            onClick={handleMuteClick}
          />
        )}
        {isOtherUser && (
          <BlockMenuItem
            blocking={Boolean(author.blocking)}
            onClick={handleBlockClick}
          />
        )}
        {!isAuthor && (
          <MenuItem onClick={select(onReportClick)}>
            <ListItemIcon>
              <ReportProblem fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary['report content']} />
          </MenuItem>
        )}
        {isAuthor && <Divider />}
        {isAuthor && (
          <MenuItem onClick={select(onEditClick)}>
            <ListItemIcon>
              <Edit fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary.edit} />
          </MenuItem>
        )}
        {isAuthor && (
          <MenuItem onClick={select(onDeleteClick)}>
            <ListItemIcon>
              <Delete color="error" fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary={dictionary.delete}
              slotProps={{
                primary: {
                  color: 'error'
                }
              }}
            />
          </MenuItem>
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
