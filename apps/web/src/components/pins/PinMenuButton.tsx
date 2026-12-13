import { Delete, Edit, MoreVert, ReportProblem } from '@mui/icons-material';
import {
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem
} from '@mui/material';
import { useRef, useState } from 'react';
import type { Pin, Profile } from '../../../types/index.ts';
import useBlock from '../../hooks/useBlock.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useMute from '../../hooks/useMute.ts';
import BlockMenuItem from '../common/BlockMenuItem.tsx';
import BlockUserDialog from '../common/BlockUserDialog.tsx';
import MuteMenuItem from '../common/MuteMenuItem.tsx';

type Props = {
  pin: Pin | null;
  currentProfile?: Profile | null;
  onEditClick?: (pin: Pin) => void;
  onDeleteClick?: (pin: Pin) => void;
  onReportClick: (pin: Pin) => void;
  onMuted?: (authorId: number) => void;
  onBlocked?: (authorId: number) => void;
};

export default function PinMenuButton({
  pin,
  currentProfile,
  onEditClick,
  onDeleteClick,
  onReportClick,
  onMuted,
  onBlocked
}: Props) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);

  const dictionary = useDictionary();
  const { pending: blockPending, block, unblock } = useBlock();
  const { pending: mutePending, mute, unmute } = useMute();

  const isAuthor = currentProfile?.id === pin?.author.id;

  const handleReportClick = () => {
    setAnchorEl(null);

    if (pin) {
      onReportClick(pin);
    }
  };

  const handleEditClick = () => {
    setAnchorEl(null);

    if (pin) {
      onEditClick?.(pin);
    }
  };

  const handleDeleteClick = () => {
    setAnchorEl(null);

    if (pin) {
      onDeleteClick?.(pin);
    }
  };

  const handleMuteClick = async () => {
    setAnchorEl(null);

    if (!pin) {
      return;
    }

    if (pin.author.muting) {
      unmute(pin.author.id);
      return;
    }

    const muted = await mute(pin.author.id);

    if (!muted) {
      return;
    }

    onMuted?.(pin.author.id);
  };

  const handleBlockClick = () => {
    setAnchorEl(null);

    if (!pin) {
      return;
    }

    if (pin.author.blocking) {
      unblock(pin.author.id);
    } else {
      setBlockDialogOpen(true);
    }
  };

  const handleBlockConfirm = async () => {
    if (!pin) {
      return;
    }

    const blocked = await block(pin.author.id);

    if (!blocked) {
      return;
    }

    setBlockDialogOpen(false);
    onBlocked?.(pin.author.id);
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
        {currentProfile && pin && !isAuthor && (
          <MuteMenuItem
            muting={Boolean(pin.author.muting)}
            onClick={handleMuteClick}
          />
        )}
        {currentProfile && pin && !isAuthor && (
          <BlockMenuItem
            blocking={Boolean(pin.author.blocking)}
            onClick={handleBlockClick}
          />
        )}
        {!isAuthor && (
          <MenuItem onClick={handleReportClick}>
            <ListItemIcon>
              <ReportProblem fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary['report content']} />
          </MenuItem>
        )}
        {((onEditClick && pin?.editable) ||
          (onDeleteClick && pin?.deletable)) && <Divider />}
        {onEditClick && pin?.editable && (
          <MenuItem onClick={handleEditClick}>
            <ListItemIcon>
              <Edit fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary.edit} />
          </MenuItem>
        )}
        {onDeleteClick && pin?.deletable && (
          <MenuItem onClick={handleDeleteClick}>
            <ListItemIcon>
              <Delete color="error" fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary={dictionary.delete}
              slotProps={{ primary: { color: 'error' } }}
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
