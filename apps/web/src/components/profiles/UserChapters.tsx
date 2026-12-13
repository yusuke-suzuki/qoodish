'use client';

import { Edit, HistoryEdu, MoreVert } from '@mui/icons-material';
import {
  Box,
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Paper
} from '@mui/material';
import { useParams, useRouter } from 'next/navigation';
import { type MouseEvent, useState } from 'react';
import type { Chapter } from '../../../types/index.ts';
import useDeleteChapter from '../../hooks/useDeleteChapter.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useSyncedState from '../../hooks/useSyncedState.ts';
import ChapterCard from '../chapters/ChapterCard.tsx';
import DeleteMenuItem from '../common/DeleteMenuItem.tsx';
import Link from '../common/Link.tsx';
import NoContents from '../common/NoContents.tsx';

function UserChapters({
  chapters: initialChapters,
  isOwnProfile
}: {
  chapters: Chapter[];
  isOwnProfile: boolean;
}) {
  const dictionary = useDictionary();
  const { lang } = useParams<{ lang: string }>();
  const router = useRouter();
  const deleteChapter = useDeleteChapter();

  const [chapters, setChapters] = useSyncedState(initialChapters);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuChapter, setMenuChapter] = useState<Chapter | null>(null);

  const openMenu = (event: MouseEvent<HTMLElement>, chapter: Chapter) => {
    setMenuAnchor(event.currentTarget);
    setMenuChapter(chapter);
  };

  const closeMenu = () => setMenuAnchor(null);

  const handleDeleteClick = () => {
    closeMenu();

    if (!menuChapter) {
      return;
    }

    const target = menuChapter;

    deleteChapter(target, () => {
      setChapters((current) =>
        current.filter((chapter) => chapter.id !== target.id)
      );
      // The profile renders a server-fetched chapter count alongside this list.
      router.refresh();
    });
  };

  if (chapters.length < 1) {
    return (
      <NoContents
        icon={HistoryEdu}
        message={
          isOwnProfile
            ? dictionary['chapters will see here']
            : dictionary['no chapters yet']
        }
      />
    );
  }

  return (
    <>
      <Paper variant="outlined">
        {chapters.map((chapter, index) => (
          <Box key={chapter.id}>
            <ChapterCard chapter={chapter} showAuthor={false} />

            {chapter.editable && (
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  px: 1,
                  pb: 1
                }}
              >
                <IconButton
                  aria-label={dictionary.more}
                  onClick={(event) => openMenu(event, chapter)}
                >
                  <MoreVert />
                </IconButton>
              </Box>
            )}

            {index < chapters.length - 1 && <Divider />}
          </Box>
        ))}
      </Paper>

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={closeMenu}
      >
        {menuChapter && (
          <MenuItem
            component={Link}
            href={`/${lang}/chapters/${menuChapter.id}/edit`}
            onClick={closeMenu}
          >
            <ListItemIcon>
              <Edit fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary.edit} />
          </MenuItem>
        )}
        <DeleteMenuItem onClick={handleDeleteClick} />
      </Menu>
    </>
  );
}

export default UserChapters;
