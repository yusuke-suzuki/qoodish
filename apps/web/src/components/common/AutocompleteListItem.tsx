import {
  ListItem,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  Typography
} from '@mui/material';
import type { MouseEvent, ReactNode } from 'react';
import type { AutocompleteOption } from '../../../types/index.ts';
import { highlightMatches } from '../../utils/highlightMatches.ts';
import Link from './Link.tsx';

type Props = {
  option: AutocompleteOption;
  inputValue: string;
  href: string;
  onClick: (event: MouseEvent<HTMLElement>) => void;
  avatar: ReactNode;
  secondary?: string | null;
};

export default function AutocompleteListItem({
  option,
  inputValue,
  href,
  onClick,
  avatar,
  secondary
}: Props) {
  const parts = highlightMatches(option.label, inputValue);

  return (
    <ListItem key={option.value} disableGutters dense>
      <ListItemButton href={href} LinkComponent={Link} onClick={onClick}>
        <ListItemAvatar>{avatar}</ListItemAvatar>
        <ListItemText
          disableTypography
          secondary={
            secondary && (
              <Typography
                variant="body2"
                noWrap
                sx={{
                  color: 'text.secondary'
                }}
              >
                {secondary}
              </Typography>
            )
          }
          primary={parts.map((part) => (
            <Typography
              key={part.start}
              variant="subtitle1"
              component="span"
              sx={{
                fontWeight: part.highlight ? 700 : 400
              }}
            >
              {part.text}
            </Typography>
          ))}
        />
      </ListItemButton>
    </ListItem>
  );
}
