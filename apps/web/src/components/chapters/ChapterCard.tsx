'use client';

import { HistoryEdu } from '@mui/icons-material';
import {
  Box,
  CardActionArea,
  CardMedia,
  Chip,
  Stack,
  Typography
} from '@mui/material';
import type { Chapter } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime from '../../hooks/useLocalDateTime.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import Link from '../common/Link.tsx';

type Props = {
  chapter: Chapter;
  showAuthor?: boolean;
};

const THUMBNAIL_SIZE = { xs: 80, sm: 100 };

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric'
};

export default function ChapterCard({ chapter, showAuthor = true }: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const formatDateTime = useLocalDateTime();

  const source = chapter.map?.name ?? chapter.journal?.title;

  return (
    <CardActionArea
      component={Link}
      href={localePath(`/chapters/${chapter.id}`)}
      sx={{ p: 2, display: 'flex', gap: 2, alignItems: 'flex-start' }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="h6"
          component="h3"
          sx={{
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden'
          }}
        >
          {chapter.title || dictionary['untitled chapter']}
        </Typography>

        {source && (
          <Typography
            variant="body2"
            noWrap
            sx={{
              color: 'text.secondary',
              mt: 0.5
            }}
          >
            {source}
          </Typography>
        )}

        <Stack
          direction="row"
          spacing={1}
          sx={{ mt: 1.5, alignItems: 'center', minWidth: 0 }}
        >
          {showAuthor && (
            <Typography
              variant="caption"
              noWrap
              sx={{
                color: 'text.secondary'
              }}
            >
              {chapter.author.name}
            </Typography>
          )}
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              flexShrink: 0
            }}
          >
            {formatDateTime(chapter.created_at, DATE_OPTIONS)}
          </Typography>
          {chapter.status === 'draft' && (
            <Chip label={dictionary.draft} size="small" />
          )}
        </Stack>
      </Box>

      {chapter.image ? (
        <CardMedia
          component="img"
          image={chapter.image.card}
          alt=""
          loading="lazy"
          sx={{
            width: THUMBNAIL_SIZE,
            height: THUMBNAIL_SIZE,
            flexShrink: 0,
            borderRadius: 1,
            objectFit: 'cover'
          }}
        />
      ) : (
        <Box
          sx={{
            width: THUMBNAIL_SIZE,
            height: THUMBNAIL_SIZE,
            flexShrink: 0,
            borderRadius: 1,
            bgcolor: 'action.hover',
            display: 'grid',
            placeItems: 'center'
          }}
        >
          <HistoryEdu color="disabled" />
        </Box>
      )}
    </CardActionArea>
  );
}
