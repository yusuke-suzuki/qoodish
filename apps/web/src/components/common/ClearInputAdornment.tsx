import { Close } from '@mui/icons-material';
import {
  IconButton,
  type IconButtonProps,
  InputAdornment
} from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';

type Props = Pick<IconButtonProps, 'edge' | 'tabIndex'> & {
  onClear: () => void;
};

export default function ClearInputAdornment({
  edge,
  tabIndex,
  onClear
}: Props) {
  const dictionary = useDictionary();

  return (
    <InputAdornment position="end">
      <IconButton
        edge={edge}
        tabIndex={tabIndex}
        onClick={onClear}
        aria-label={dictionary['clear search']}
      >
        <Close />
      </IconButton>
    </InputAdornment>
  );
}
