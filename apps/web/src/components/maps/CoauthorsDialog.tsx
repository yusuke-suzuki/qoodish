'use client';

import { MoreVert, PersonAdd } from '@mui/icons-material';
import {
  Avatar,
  Box,
  Chip,
  IconButton,
  List,
  ListItem,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  Menu,
  MenuItem,
  TextField
} from '@mui/material';
import { useParams, useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useState } from 'react';
import type { AppMap, Coauthor, Profile } from '../../../types/index.ts';
import { removeCoauthor } from '../../actions/coauthors.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime from '../../hooks/useLocalDateTime.ts';
import { mapPermits } from '../../utils/mapPermits.ts';
import AppDialog from '../common/AppDialog.tsx';
import ConfirmDialog from '../common/ConfirmDialog.tsx';
import Link from '../common/Link.tsx';
import CoauthorInviteDialog from './CoauthorInviteDialog.tsx';

const SEARCHABLE_COUNT = 10;

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric'
};

type Removal = { coauthor: Coauthor; leaving: boolean };

type Props = {
  open: boolean;
  onClose: () => void;
  map: AppMap | null;
  coauthors: Coauthor[];
  currentProfile: Profile | null;
};

function CoauthorsDialog({
  open,
  onClose,
  map,
  coauthors,
  currentProfile
}: Props) {
  const dictionary = useDictionary();
  const router = useRouter();
  const { lang } = useParams<{ lang: string }>();
  const formatDateTime = useLocalDateTime();

  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<Removal | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);

  const canRemove =
    currentProfile !== null && mapPermits(map, 'remove_coauthors');

  const removalOf = (coauthor: Coauthor): Removal | null => {
    if (coauthor.author) {
      return null;
    }

    if (coauthor.id === currentProfile?.id) {
      return { coauthor, leaving: true };
    }

    return canRemove ? { coauthor, leaving: false } : null;
  };

  const keyword = query.trim().toLocaleLowerCase();
  const listed = keyword
    ? coauthors.filter((coauthor) =>
        coauthor.name.toLocaleLowerCase().includes(keyword)
      )
    : coauthors;

  const handleInviteClick = () => {
    onClose();
    setInviteDialogOpen(true);
  };

  const handleMenuItemClick = () => {
    setMenuAnchor(null);
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    if (!map || !target) {
      return;
    }

    const result = await removeCoauthor(map.id, target.coauthor.id);

    if (result.success) {
      enqueueSnackbar(
        dictionary[
          target.leaving ? 'leave map success' : 'remove coauthor success'
        ],
        { variant: 'success' }
      );
      setConfirmOpen(false);

      if (target.leaving) {
        onClose();
      }

      router.refresh();
      return;
    }

    enqueueSnackbar(result.error ?? dictionary['an error occurred'], {
      variant: 'error'
    });
  };

  return (
    <>
      <AppDialog
        open={open}
        onClose={onClose}
        title={dictionary['coauthors count'].replace(
          '{count}',
          String(coauthors.length)
        )}
        disableContentPadding
        dividers
        fullScreenOnMobile
        cancelLabel={dictionary.close}
        onExited={() => setQuery('')}
      >
        {(coauthors.length > SEARCHABLE_COUNT || query !== '') && (
          <Box sx={{ px: 2, pt: 2 }}>
            <TextField
              type="search"
              size="small"
              fullWidth
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              label={dictionary['search coauthors']}
            />
          </Box>
        )}
        <List>
          {currentProfile && mapPermits(map, 'invite_coauthors') && (
            <ListItemButton onClick={handleInviteClick}>
              <ListItemAvatar>
                <Avatar>
                  <PersonAdd />
                </Avatar>
              </ListItemAvatar>
              <ListItemText primary={dictionary['button invite']} />
            </ListItemButton>
          )}
          {listed.map((coauthor) => {
            const removal = removalOf(coauthor);

            return (
              <ListItem
                key={coauthor.id}
                disablePadding
                secondaryAction={
                  removal ? (
                    <IconButton
                      edge="end"
                      aria-label={dictionary.more}
                      onClick={(event) => {
                        setTarget(removal);
                        setMenuAnchor(event.currentTarget);
                      }}
                    >
                      <MoreVert />
                    </IconButton>
                  ) : (
                    coauthor.author && (
                      <Chip label={dictionary.owner} size="small" />
                    )
                  )
                }
              >
                <ListItemButton
                  component={Link}
                  href={`/${lang}/users/${coauthor.id}`}
                  onClick={onClose}
                >
                  <ListItemAvatar>
                    <Avatar src={coauthor.image?.avatar} alt={coauthor.name} />
                  </ListItemAvatar>
                  <ListItemText
                    primary={coauthor.name}
                    secondary={dictionary['joined on'].replace(
                      '{date}',
                      formatDateTime(coauthor.joined_at, DATE_OPTIONS)
                    )}
                  />
                </ListItemButton>
              </ListItem>
            );
          })}
        </List>
      </AppDialog>

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={() => setMenuAnchor(null)}
      >
        <MenuItem onClick={handleMenuItemClick} sx={{ color: 'error.main' }}>
          {dictionary[target?.leaving ? 'leave map' : 'remove coauthor']}
        </MenuItem>
      </Menu>

      <ConfirmDialog
        open={confirmOpen}
        title={
          dictionary[
            target?.leaving ? 'sure to leave map' : 'sure to remove coauthor'
          ]
        }
        description={
          dictionary[
            target?.leaving ? 'leave map detail' : 'remove coauthor detail'
          ]
        }
        confirmLabel={
          dictionary[target?.leaving ? 'leave map' : 'remove coauthor']
        }
        confirmColor="error"
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirm}
      />

      <CoauthorInviteDialog
        open={inviteDialogOpen}
        onClose={() => setInviteDialogOpen(false)}
        map={map}
      />
    </>
  );
}

export default CoauthorsDialog;
