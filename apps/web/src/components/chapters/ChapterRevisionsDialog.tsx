'use client';

import { Place } from '@mui/icons-material';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Typography,
  useMediaQuery,
  useTheme
} from '@mui/material';
import type { ChapterRevision } from '@qoodish/api-contract';
import { enqueueSnackbar } from 'notistack';
import { useEffect, useEffectEvent, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime from '../../hooks/useLocalDateTime.ts';
import type { ChapterDraft } from '../../lib/chapters.ts';
import { sameVersion } from '../../utils/chapterDraftStorage.ts';
import {
  type ChapterRevisionDetail,
  fetchChapterRevision,
  fetchChapterRevisions
} from '../../utils/chapterRevisions.ts';
import { featureSpots } from '../../utils/mapFeatures.ts';
import AppDialog from '../common/AppDialog.tsx';
import ChapterContent from './ChapterContent.tsx';
import ChapterCover from './ChapterCover.tsx';

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
};

type Props = {
  open: boolean;
  onClose: () => void;
  chapter: ChapterDraft;
  onRestore: (revision: ChapterRevisionDetail) => Promise<void>;
};

export default function ChapterRevisionsDialog({
  open,
  onClose,
  chapter,
  onRestore
}: Props) {
  const dictionary = useDictionary();
  const formatDateTime = useLocalDateTime();
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('sm'));

  const [revisions, setRevisions] = useState<ChapterRevision[]>([]);
  const [chosenId, setChosenId] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<ChapterRevisionDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const { id: chapterId, status } = chapter;
  const shownId = chosenId ?? (compact ? undefined : revisions[0]?.id);
  const shown = loaded?.id === shownId ? loaded : null;
  const inEditor =
    shown !== null &&
    shown.id === revisions[0]?.id &&
    sameVersion(shown, chapter);
  const spots = shown ? featureSpots(shown.map_features) : [];
  const publishedId =
    status === 'published'
      ? revisions.find(({ published }) => published)?.id
      : undefined;
  const listShown = !compact || chosenId === null;
  const versionShown = !compact || chosenId !== null || revisions.length === 0;

  const handleListError = useEffectEvent(({ aborted }: AbortSignal) => {
    if (!aborted) {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      onClose();
    }
  });

  const handleVersionError = useEffectEvent(({ aborted }: AbortSignal) => {
    if (!aborted) {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      setFailed(true);

      if (compact) {
        setChosenId(null);
      }
    }
  });

  useEffect(() => {
    if (!open) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;

    fetchChapterRevisions(chapterId, signal)
      .then(setRevisions)
      .catch(() => handleListError(signal));

    return () => controller.abort();
  }, [open, chapterId]);

  useEffect(() => {
    if (!open || shownId === undefined || failed) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;

    fetchChapterRevision(chapterId, shownId, signal)
      .then(setLoaded)
      .catch(() => handleVersionError(signal));

    return () => controller.abort();
  }, [open, chapterId, shownId, failed]);

  const handleExited = () => {
    setRevisions([]);
    setChosenId(null);
    setLoaded(null);
    setFailed(false);
  };

  const handleChoose = (id: number) => {
    setChosenId(id);
    setFailed(false);
  };

  const handleRestore = async () => {
    if (!shown) {
      return;
    }

    setRestoring(true);

    try {
      await onRestore(shown);
    } catch {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      onExited={handleExited}
      title={dictionary['revision history']}
      fullScreenOnMobile
      maxWidth="md"
      dividers
      disableContentPadding
      disableClose={restoring}
      cancelLabel={dictionary.close}
      confirmAction={{
        label: dictionary.restore,
        loading: restoring,
        disabled: !shown || inEditor,
        onClick: handleRestore
      }}
      secondaryActions={
        compact &&
        chosenId !== null && (
          <Button
            color="inherit"
            disabled={restoring}
            onClick={() => setChosenId(null)}
          >
            {dictionary.back}
          </Button>
        )
      }
    >
      <Box sx={{ display: 'flex', height: { xs: '100%', sm: '70vh' } }}>
        <Box
          key={shownId}
          sx={{
            display: versionShown ? 'block' : 'none',
            flex: 1,
            minWidth: 0,
            overflowY: 'auto'
          }}
        >
          {shown ? (
            <>
              <ChapterCover image={shown.image} editable={false} />

              <Box sx={{ px: { xs: 2.5, sm: 5 }, py: 4 }}>
                <Typography
                  variant="body2"
                  sx={{ color: 'text.secondary', mb: 1 }}
                >
                  {formatDateTime(shown.updated_at, DATE_OPTIONS)}
                </Typography>

                <Typography variant="h4" component="h2">
                  {shown.title || dictionary['untitled chapter']}
                </Typography>

                <Divider sx={{ my: 4 }} />

                <ChapterContent content={shown.content} />

                {spots.length > 0 && (
                  <Box
                    sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 4 }}
                  >
                    {spots.map(({ name, latitude, longitude }, index) => (
                      <Chip
                        // biome-ignore lint/suspicious/noArrayIndexKey: map_features arrives from the API, which does not guarantee that a name and its coordinates appear once
                        key={`${name}-${latitude}-${longitude}-${index}`}
                        icon={<Place />}
                        label={name}
                      />
                    ))}
                  </Box>
                )}
              </Box>
            </>
          ) : (
            !failed && (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                <CircularProgress aria-label={dictionary.loading} />
              </Box>
            )
          )}
        </Box>

        {revisions.length > 0 && (
          <List
            disablePadding
            sx={{
              display: listShown ? 'block' : 'none',
              width: { xs: '100%', sm: 280 },
              flexShrink: 0,
              overflowY: 'auto',
              borderLeft: { sm: 1 },
              borderColor: { sm: 'divider' }
            }}
          >
            {revisions.map(({ id, updated_at }) => (
              <ListItem key={id} disablePadding divider>
                <ListItemButton
                  selected={id === shownId}
                  aria-current={id === shownId}
                  disabled={restoring}
                  onClick={() => handleChoose(id)}
                >
                  <ListItemText
                    primary={formatDateTime(updated_at, DATE_OPTIONS)}
                  />
                  {id === publishedId && (
                    <Chip label={dictionary.published} size="small" />
                  )}
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        )}
      </Box>
    </AppDialog>
  );
}
