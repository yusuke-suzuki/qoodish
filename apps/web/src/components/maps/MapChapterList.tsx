import { HistoryEdu } from '@mui/icons-material';
import {
  Avatar,
  Box,
  List,
  ListItem,
  ListItemAvatar,
  ListItemButton,
  ListItemText
} from '@mui/material';
import { useParams } from 'next/navigation';
import type { Chapter } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime from '../../hooks/useLocalDateTime.ts';
import AuthorAvatar from '../common/AuthorAvatar.tsx';
import Link from '../common/Link.tsx';
import NoContents from '../common/NoContents.tsx';

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric'
};

type Props = {
  chapters: Chapter[];
};

function MapChapterList({ chapters }: Props) {
  const dictionary = useDictionary();
  const { lang } = useParams<{ lang: string }>();
  const formatDateTime = useLocalDateTime();

  // The rows carry their own padding, so the panel around this list has none
  // to give the empty state.
  if (chapters.length < 1) {
    return (
      <Box sx={{ py: 4 }}>
        <NoContents icon={HistoryEdu} message={dictionary['no chapters yet']} />
      </Box>
    );
  }

  return (
    <List disablePadding>
      {chapters.map((chapter) => (
        <ListItem
          key={chapter.id}
          divider
          disablePadding
          disableGutters
          secondaryAction={
            <AuthorAvatar
              author={chapter.author}
              sx={{
                width: 24,
                height: 24
              }}
            />
          }
        >
          <ListItemButton
            disableGutters
            href={`/${lang}/chapters/${chapter.id}`}
            LinkComponent={Link}
          >
            <ListItemAvatar>
              <Avatar
                alt={chapter.title}
                variant="rounded"
                src={chapter.image?.avatar}
              >
                <HistoryEdu />
              </Avatar>
            </ListItemAvatar>
            <ListItemText
              primary={chapter.title || dictionary['untitled chapter']}
              secondary={formatDateTime(chapter.created_at, DATE_OPTIONS)}
              slotProps={{
                primary: {
                  noWrap: true
                },
                secondary: {
                  noWrap: true
                }
              }}
            />
          </ListItemButton>
        </ListItem>
      ))}
    </List>
  );
}

export default MapChapterList;
