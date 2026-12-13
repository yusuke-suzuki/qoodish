import { Delete } from '@mui/icons-material';
import {
  ListItemIcon,
  ListItemText,
  MenuItem,
  type MenuItemProps
} from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';

type Props = Omit<MenuItemProps, 'children'>;

export default function DeleteMenuItem(menuItemProps: Props) {
  const dictionary = useDictionary();

  return (
    <MenuItem {...menuItemProps}>
      <ListItemIcon>
        <Delete color="error" fontSize="small" />
      </ListItemIcon>
      <ListItemText
        primary={dictionary.delete}
        slotProps={{ primary: { color: 'error' } }}
      />
    </MenuItem>
  );
}
