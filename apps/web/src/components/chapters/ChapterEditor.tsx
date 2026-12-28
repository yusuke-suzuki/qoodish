'use client';

import {
  AddLocationAlt,
  Autorenew,
  DirectionsWalk,
  History,
  MoreVert,
  Place,
  Unpublished,
  Visibility
} from '@mui/icons-material';
import {
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  TextField,
  Toolbar,
  Typography
} from '@mui/material';
import type { AppMap, Journal, Journey, Pin } from '@qoodish/api-contract';
import type { LexicalEditor } from 'lexical';
import { useParams, useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useEffect, useRef, useState } from 'react';
import { restoreChapter } from '../../actions/chapters.ts';
import useChapter from '../../hooks/useChapter.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalDateTime from '../../hooks/useLocalDateTime.ts';
import useUndoSnackbar from '../../hooks/useUndoSnackbar.tsx';
import type { ChapterDraft } from '../../lib/chapters.ts';
import { isContentEmpty } from '../../utils/chapterContent.ts';
import type { ChapterRevisionDetail } from '../../utils/chapterRevisions.ts';
import {
  createMapFeatures,
  featureSpots,
  spotFeature
} from '../../utils/mapFeatures.ts';
import { CHAPTER_RESTORABLE_FOR_MS } from '../../utils/restorablePeriods.ts';
import ConfirmDialog from '../common/ConfirmDialog.tsx';
import DeleteMenuItem from '../common/DeleteMenuItem.tsx';
import Link from '../common/Link.tsx';
import SaveStatusIcon, { type SaveStatus } from '../common/SaveStatusIcon.tsx';
import PinPickerDialog from '../journeys/PinPickerDialog.tsx';
import ChapterAuthorCard from './ChapterAuthorCard.tsx';
import ChapterAuthorHeader from './ChapterAuthorHeader.tsx';
import ChapterContentEditor from './ChapterContentEditor.tsx';
import ChapterCover from './ChapterCover.tsx';
import ChapterMapCard from './ChapterMapCard.tsx';
import ChapterRevisionsDialog from './ChapterRevisionsDialog.tsx';
import MapLinkChip from './MapLinkChip.tsx';
import { $replaceChapterContent } from './replaceChapterContent.ts';

const LONG_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'long',
  day: 'numeric'
};

type Props = {
  chapter: ChapterDraft;
  etag?: string;
  // Deleting a map nullifies the chapters on it, so the chapter outlives it.
  map: AppMap | null;
  journey: Journey | null;
  pins: Pin[];
  authorJournal: Journal | null;
  authorPageCount: number;
};

export default function ChapterEditor({
  chapter: initialChapter,
  etag,
  map,
  journey,
  pins,
  authorJournal,
  authorPageCount
}: Props) {
  const dictionary = useDictionary();
  const { lang } = useParams<{ lang: string }>();
  const formatDateTime = useLocalDateTime();
  const router = useRouter();
  const showUndo = useUndoSnackbar();

  const readPath = `/${lang}/chapters/${initialChapter.id}`;

  const editorRef = useRef<LexicalEditor | null>(null);

  const {
    chapter,
    unsaved,
    saveFailed,
    discarding,
    updateTitle,
    updateContent,
    updateMapFeatures,
    updateCover,
    restoreRevision,
    discardChapter,
    publishChapter,
    unpublishChapter
  } = useChapter(initialChapter, etag, (content) => {
    const editor = editorRef.current;

    editor?.setEditorState(editor.parseEditorState(JSON.stringify(content)));
  });

  const markerSpots = featureSpots(chapter.map_features);

  const mapCenter = map
    ? { latitude: map.latitude, longitude: map.longitude }
    : undefined;

  const [coverSaving, setCoverSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      setPublishing(false);
    };
  }, []);

  let saveStatus: SaveStatus = 'saved';

  if (saveFailed) {
    saveStatus = 'failed';
  } else if (unsaved || coverSaving) {
    saveStatus = 'saving';
  }

  const [markerPickerOpen, setMarkerPickerOpen] = useState(false);

  const usedPinIds = new Set(
    pins
      .filter((pin) =>
        markerSpots.some(
          (spot) =>
            spot.latitude === pin.latitude && spot.longitude === pin.longitude
        )
      )
      .map((pin) => pin.id)
  );

  const handleAddMarker = (pin: Pin) => {
    setMarkerPickerOpen(false);
    updateMapFeatures({
      type: 'FeatureCollection',
      features: [
        ...chapter.map_features.features,
        spotFeature({
          name: pin.name,
          latitude: pin.latitude,
          longitude: pin.longitude
        })
      ]
    });
  };

  // featureSpots keeps only the Point features, so a chip's position in the
  // list is not the feature's position once the collection carries anything
  // else.
  const markerFeatureIndexes = chapter.map_features.features.flatMap(
    (feature, index) => (feature.geometry?.type === 'Point' ? [index] : [])
  );

  const handleRemoveMarker = (markerIndex: number) => {
    const featureIndex = markerFeatureIndexes[markerIndex];

    updateMapFeatures({
      type: 'FeatureCollection',
      features: chapter.map_features.features.filter(
        (_, index) => index !== featureIndex
      )
    });
  };

  const [pageMenuAnchor, setPageMenuAnchor] = useState<HTMLElement | null>(
    null
  );
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const [regenerateDialogOpen, setRegenerateDialogOpen] = useState(false);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [unpublishDialogOpen, setUnpublishDialogOpen] = useState(false);

  const publish = async () => {
    setPublishing(true);

    const { success } = await publishChapter();

    if (!success) {
      setPublishing(false);
    } else if (mountedRef.current) {
      router.push(readPath);
    }

    return success;
  };

  const handlePublishConfirm = async () => {
    const success = await publish();
    setPublishDialogOpen(false);

    if (!success) {
      return;
    }

    enqueueSnackbar(dictionary['publish chapter success'], {
      variant: 'success'
    });
  };

  const handleUnpublishClick = () => {
    setPageMenuAnchor(null);
    setUnpublishDialogOpen(true);
  };

  const handleUnpublishConfirm = async () => {
    const { success } = await unpublishChapter();
    setUnpublishDialogOpen(false);

    if (!success) {
      return;
    }

    enqueueSnackbar(dictionary['revert to draft success'], {
      variant: 'success'
    });
  };

  const handleHistoryClick = () => {
    setPageMenuAnchor(null);
    setHistoryDialogOpen(true);
  };

  const handleRestoreRevision = async (revision: ChapterRevisionDetail) => {
    const { success, error } = await restoreRevision(revision);
    setHistoryDialogOpen(false);

    if (!success) {
      enqueueSnackbar(error ?? dictionary['revision restore failed'], {
        variant: 'error'
      });
    }
  };

  const handleRegenerateClick = () => {
    setPageMenuAnchor(null);
    setRegenerateDialogOpen(true);
  };

  const handleRegenerateConfirm = () => {
    if (!journey) {
      return;
    }

    // Replace the content through an editor update so the regenerate lands on
    // the history stack and can be undone; OnChangePlugin then autosaves it.
    editorRef.current?.update(() => {
      $replaceChapterContent(journey);
    });
    updateMapFeatures(createMapFeatures(journey));
    setRegenerateDialogOpen(false);
    enqueueSnackbar(dictionary['regenerate chapter success'], {
      variant: 'success'
    });
  };

  const handleDeleteClick = async () => {
    setPageMenuAnchor(null);

    const result = await discardChapter().catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete chapter failed'], {
        variant: 'error'
      });
      return;
    }

    showUndo(
      dictionary['delete chapter success'],
      () => restoreChapter(chapter.id, chapter.map_id, chapter.author.id),
      () => router.push(`/${lang}/chapters/${chapter.id}/edit`),
      { restorableForMs: CHAPTER_RESTORABLE_FOR_MS }
    );
    router.replace(
      journey
        ? `/${lang}/journeys/${journey.id}`
        : map
          ? `/${lang}/maps/${map.id}`
          : `/${lang}/users/${chapter.author.id}`
    );
  };

  return (
    <>
      <Paper variant="outlined" inert={publishing} sx={{ overflow: 'hidden' }}>
        <ChapterCover
          image={chapter.image}
          editable={!discarding}
          onChange={updateCover}
          onSavingChange={setCoverSaving}
        />

        <Box sx={{ px: { xs: 2.5, sm: 5 }, py: { xs: 4, sm: 6 } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <MapLinkChip
                map={map}
                mapDeleted={chapter.map_id === null}
                locale={lang}
              />
            </Box>

            <SaveStatusIcon status={saveStatus} />

            {chapter.status === 'draft' && !isContentEmpty(chapter.content) && (
              <Button
                size="small"
                variant="contained"
                color="secondary"
                disabled={unsaved || coverSaving || discarding}
                onClick={() => setPublishDialogOpen(true)}
              >
                {dictionary.publish}
              </Button>
            )}

            {chapter.status === 'published' && (
              <Button
                size="small"
                variant="contained"
                color="secondary"
                disabled={
                  !chapter.unpublished_changes ||
                  isContentEmpty(chapter.content) ||
                  unsaved ||
                  coverSaving ||
                  discarding
                }
                onClick={publish}
              >
                {dictionary.update}
              </Button>
            )}

            <IconButton
              size="small"
              aria-label={dictionary.more}
              disabled={discarding}
              onClick={(event) => setPageMenuAnchor(event.currentTarget)}
            >
              <MoreVert fontSize="small" />
            </IconButton>
          </Box>

          <TextField
            fullWidth
            variant="standard"
            value={chapter.title}
            disabled={discarding}
            placeholder={dictionary['chapter title placeholder']}
            onChange={(event) => updateTitle(event.target.value)}
            slotProps={{
              input: {
                disableUnderline: true,
                sx: { typography: 'h4' }
              },
              htmlInput: {
                'aria-label': dictionary['chapter title placeholder'],
                maxLength: 100,
                sx: { py: 0, height: 'auto' }
              }
            }}
            sx={{ mb: 1 }}
          />

          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 2
            }}
          >
            {formatDateTime(chapter.created_at, LONG_DATE_OPTIONS)}
          </Typography>

          <Box sx={{ mb: 3 }}>
            <ChapterAuthorHeader author={chapter.author} locale={lang} />
          </Box>

          <Divider sx={{ mb: 4 }} />

          <ChapterContentEditor
            initialContent={chapter.content}
            placeholder={dictionary['chapter block placeholder']}
            onChange={updateContent}
            editorRef={editorRef}
            readOnly={discarding}
          />

          <ChapterMapCard
            map={map}
            mapDeleted={chapter.map_id === null}
            spots={markerSpots}
            fallbackCenter={mapCenter}
            locale={lang}
          >
            <Box
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 1
              }}
            >
              {markerSpots.map((spot, index) => (
                <Chip
                  // biome-ignore lint/suspicious/noArrayIndexKey: map_features arrives from the API, which does not guarantee that a name and its coordinates appear once
                  key={`${spot.name}-${spot.latitude}-${spot.longitude}-${index}`}
                  icon={<Place />}
                  label={spot.name}
                  disabled={discarding}
                  onDelete={() => handleRemoveMarker(index)}
                />
              ))}
              {map && (
                <Chip
                  icon={<AddLocationAlt />}
                  label={dictionary['select pin']}
                  variant="outlined"
                  clickable
                  disabled={discarding}
                  onClick={() => setMarkerPickerOpen(true)}
                />
              )}
            </Box>
          </ChapterMapCard>

          <ChapterAuthorCard
            author={chapter.author}
            journal={authorJournal}
            locale={lang}
            pageCount={authorPageCount}
          />
        </Box>
      </Paper>

      <Toolbar />

      <Menu
        anchorEl={pageMenuAnchor}
        open={Boolean(pageMenuAnchor)}
        onClose={() => setPageMenuAnchor(null)}
      >
        <MenuItem
          component={Link}
          href={`${readPath}?preview=true`}
          disabled={saveStatus !== 'saved'}
          onClick={() => setPageMenuAnchor(null)}
        >
          <ListItemIcon>
            <Visibility fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={dictionary.preview} />
        </MenuItem>

        <MenuItem
          disabled={saveStatus !== 'saved'}
          onClick={handleHistoryClick}
        >
          <ListItemIcon>
            <History fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={dictionary['revision history']} />
        </MenuItem>

        <Divider />

        {journey && (
          <MenuItem
            component={Link}
            href={`/${lang}/journeys/${journey.id}`}
            onClick={() => setPageMenuAnchor(null)}
          >
            <ListItemIcon>
              <DirectionsWalk fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary['edit journey']} />
          </MenuItem>
        )}

        {journey && (
          <MenuItem onClick={handleRegenerateClick}>
            <ListItemIcon>
              <Autorenew fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary['regenerate from journey']} />
          </MenuItem>
        )}

        {journey && <Divider />}

        {chapter.status === 'published' && (
          <MenuItem disabled={coverSaving} onClick={handleUnpublishClick}>
            <ListItemIcon>
              <Unpublished fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={dictionary['revert to draft']} />
          </MenuItem>
        )}

        <DeleteMenuItem onClick={handleDeleteClick} />
      </Menu>

      <PinPickerDialog
        open={markerPickerOpen}
        onClose={() => setMarkerPickerOpen(false)}
        onSelect={handleAddMarker}
        pins={pins}
        usedPinIds={usedPinIds}
      />

      <ChapterRevisionsDialog
        open={historyDialogOpen}
        onClose={() => setHistoryDialogOpen(false)}
        chapter={chapter}
        onRestore={handleRestoreRevision}
      />

      <ConfirmDialog
        open={regenerateDialogOpen}
        title={dictionary['sure to regenerate chapter']}
        description={dictionary['regenerate chapter description']}
        confirmLabel={dictionary.regenerate}
        onClose={() => setRegenerateDialogOpen(false)}
        onConfirm={handleRegenerateConfirm}
      />

      <ConfirmDialog
        open={publishDialogOpen}
        title={dictionary['sure to publish chapter']}
        description={dictionary['publish chapter description']}
        confirmLabel={dictionary.publish}
        onClose={() => setPublishDialogOpen(false)}
        onConfirm={handlePublishConfirm}
      />

      <ConfirmDialog
        open={unpublishDialogOpen}
        title={dictionary['sure to revert to draft']}
        description={dictionary['revert to draft description']}
        confirmLabel={dictionary['revert to draft']}
        onClose={() => setUnpublishDialogOpen(false)}
        onConfirm={handleUnpublishConfirm}
      />
    </>
  );
}
