import { Edit, MoreVert, ReportProblem } from '@mui/icons-material';
import {
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem
} from '@mui/material';
import { useRef, useState } from 'react';
import type { Pin } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import DeleteMenuItem from '../common/DeleteMenuItem.tsx';

type Props = {
  pin: Pin | null;
  onEditClick?: (pin: Pin) => void;
  onDeleteClick?: (pin: Pin) => void;
  onReportClick: (pin: Pin) => void;
};

export default function PinMenuButton({
  pin,
  onEditClick,
  onDeleteClick,
  onReportClick
}: Props) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);

  const dictionary = useDictionary();

  const reportable = Boolean(pin && pin.reportable !== false);
  const editable = Boolean(onEditClick && pin?.editable);
  const deletable = Boolean(onDeleteClick && pin?.deletable);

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

  if (!reportable && !editable && !deletable) {
    return null;
  }

  return (
    <>
      <IconButton
        ref={buttonRef}
        onClick={() => setAnchorEl(buttonRef.current)}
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
        {reportable && (
          <MenuItem onClick={handleReportClick}>
            <ListItemIcon>
              <ReportProblem fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary['report content']} />
          </MenuItem>
        )}
        {reportable && (editable || deletable) && <Divider />}
        {editable && (
          <MenuItem onClick={handleEditClick}>
            <ListItemIcon>
              <Edit fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary.edit} />
          </MenuItem>
        )}
        {deletable && <DeleteMenuItem onClick={handleDeleteClick} />}
      </Menu>
    </>
  );
}
