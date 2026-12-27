'use client';

import { DirectionsWalk, HistoryEdu } from '@mui/icons-material';
import { Button, Fab, GlobalStyles, Grid, Menu } from '@mui/material';
import type { JourneySummary } from '@qoodish/api-contract';
import { useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { type MouseEvent, useState } from 'react';
import { deleteJourney, restoreJourney } from '../../actions/journeys.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useUndoSnackbar from '../../hooks/useUndoSnackbar.tsx';
import useWriteJourneyChapter from '../../hooks/useWriteJourneyChapter.ts';
import { JOURNEY_RESTORABLE_FOR_MS } from '../../utils/restorablePeriods.ts';
import { forgetVisitedPage } from '../../utils/visitedPages.ts';
import ConfirmDeleteDialog from '../common/ConfirmDeleteDialog.tsx';
import DeleteMenuItem from '../common/DeleteMenuItem.tsx';
import DiscoverButton from '../common/DiscoverButton.tsx';
import NoContents from '../common/NoContents.tsx';
import JourneyCard from '../journeys/JourneyCard.tsx';
import { JOURNEY_CARD_SIZE } from '../journeys/journeyCardLayout.ts';
import RecordPastJourneyDialog from '../journeys/RecordPastJourneyDialog.tsx';
import { BOTTOM_NAV_HEIGHT } from '../layouts/BottomNav.tsx';

const FAB_CLEARANCE = 10;
const FAB_HEIGHT = 48;
const FAB_BOTTOM = { xs: BOTTOM_NAV_HEIGHT + 16, md: 16 };

function UserJourneys({
  journeys: initialJourneys
}: {
  journeys: JourneySummary[];
}) {
  const dictionary = useDictionary();
  const router = useRouter();
  const showUndo = useUndoSnackbar();

  const [deletedIds, setDeletedIds] = useState<Set<number>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuJourney, setMenuJourney] = useState<JourneySummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JourneySummary | null>(null);
  const { writingId, write } = useWriteJourneyChapter();

  const openMenu = (
    event: MouseEvent<HTMLElement>,
    journey: JourneySummary
  ) => {
    setMenuAnchor(event.currentTarget);
    setMenuJourney(journey);
  };

  const closeMenu = () => setMenuAnchor(null);

  const handleDeleteClick = () => {
    setDeleteTarget(menuJourney);
    closeMenu();
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) {
      return;
    }

    const target = deleteTarget;
    const result = await deleteJourney(target.id).catch(() => null);

    if (!result?.success) {
      enqueueSnackbar(result?.error ?? dictionary['delete journey failed'], {
        variant: 'error'
      });
      return;
    }

    setDeletedIds((current) => new Set(current).add(target.id));
    forgetVisitedPage(`/journeys/${target.id}`);
    showUndo(
      dictionary['delete journey success'],
      () => restoreJourney(target.id),
      () => {
        setDeletedIds((current) => {
          const next = new Set(current);
          next.delete(target.id);
          return next;
        });
        router.refresh();
      },
      { restorableForMs: JOURNEY_RESTORABLE_FOR_MS }
    );
    setDeleteTarget(null);
    router.refresh();
  };

  const journeys = initialJourneys.filter(
    (journey) => !deletedIds.has(journey.id)
  );

  return (
    <>
      {journeys.length < 1 ? (
        <NoContents
          icon={DirectionsWalk}
          message={dictionary['journeys will see here']}
          action={
            <>
              <Button
                variant="contained"
                color="secondary"
                disableElevation
                onClick={() => setImportOpen(true)}
                startIcon={<HistoryEdu />}
              >
                {dictionary['record past journey']}
              </Button>
              <DiscoverButton />
            </>
          }
        />
      ) : (
        <>
          <GlobalStyles
            styles={(theme) => ({
              ':root': {
                '--fab-clearance': `${FAB_BOTTOM.md + FAB_HEIGHT}px`,
                [theme.breakpoints.down('md')]: {
                  '--fab-clearance': `${FAB_BOTTOM.xs + FAB_HEIGHT}px`
                }
              }
            })}
          />
          <Fab
            variant="extended"
            color="secondary"
            onClick={() => setImportOpen(true)}
            sx={{
              position: 'fixed',
              right: 16,
              bottom: FAB_BOTTOM
            }}
          >
            <HistoryEdu sx={{ mr: 1 }} />
            {dictionary['record past journey']}
          </Fab>

          <Grid container spacing={2} sx={{ mb: FAB_CLEARANCE }}>
            {journeys.map((journey) => (
              <Grid key={journey.id} size={JOURNEY_CARD_SIZE}>
                <JourneyCard
                  journey={journey}
                  writing={writingId === journey.id}
                  writeDisabled={writingId !== null}
                  onWrite={(journey) => write(journey.id)}
                  onMore={openMenu}
                />
              </Grid>
            ))}
          </Grid>
        </>
      )}

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={closeMenu}
      >
        <DeleteMenuItem onClick={handleDeleteClick} />
      </Menu>

      <RecordPastJourneyDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title={dictionary['sure to delete journey']}
      />
    </>
  );
}

export default UserJourneys;
