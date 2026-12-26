'use client';

import { AddPhotoAlternate } from '@mui/icons-material';
import { Timeline, timelineItemClasses } from '@mui/lab';
import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Stack,
  Step,
  StepContent,
  StepLabel,
  Stepper,
  Typography
} from '@mui/material';
import type { CountedMap, Pin } from '@qoodish/api-contract';
import { useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { type ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import { addCheckin, recordPastJourney } from '../../actions/journeys.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import {
  CHECKIN_IMAGE_LIMIT,
  type CheckinDraft,
  CLOCK_SKEW_MS,
  draftCheckin,
  groupPhotos,
  journeyPeriod,
  withPin
} from '../../utils/checkinDrafts.ts';
import { fetchMapPins, fetchRelatedMaps } from '../../utils/maps.ts';
import readCapturedAt from '../../utils/readCapturedAt.ts';
import {
  splitOversizedImages,
  uploadImageWhenAllowed
} from '../../utils/uploadImage.ts';
import AppDialog from '../common/AppDialog.tsx';
import CheckinDraftItem, { type PreviewPhoto } from './CheckinDraftItem.tsx';
import MapPicker from './MapPicker.tsx';

type Phase = 'choosing' | 'reading' | 'reviewing' | 'recording' | 'recorded';

type Progress = {
  done: number;
  total: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
};

const NO_PROGRESS: Progress = { done: 0, total: 0 };

export default function RecordPastJourneyDialog({ open, onClose }: Props) {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const router = useRouter();
  const inputId = useId();

  const [maps, setMaps] = useState<CountedMap[] | null>(null);
  const [step, setStep] = useState(0);
  const [map, setMap] = useState<CountedMap | null>(null);
  const [pins, setPins] = useState<Pin[] | null>(null);
  const [phase, setPhase] = useState<Phase>('choosing');
  const [photos, setPhotos] = useState<PreviewPhoto[]>([]);
  const [drafts, setDrafts] = useState<CheckinDraft<PreviewPhoto>[]>([]);
  const [progress, setProgress] = useState<Progress>(NO_PROGRESS);
  const [journeyId, setJourneyId] = useState<number | null>(null);
  const [unrecorded, setUnrecorded] = useState(0);
  const mountedRef = useRef(false);
  const requestedMapIdRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(
    () => () => {
      for (const photo of photos) {
        URL.revokeObjectURL(photo.previewUrl);
      }
    },
    [photos]
  );

  useEffect(() => {
    if (phase !== 'recording') {
      return;
    }

    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);

    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);

  const pinsById = new Map((pins ?? []).map((pin) => [pin.id, pin]));

  const pinIdsOtherThan = (index: number) =>
    new Set(drafts.filter((_, i) => i !== index).map((draft) => draft.pinId));

  const recordable =
    drafts.length > 0 && drafts.every((draft) => draft.pinId !== null);

  // Counted from every photo in a draft rather than from its selection, so
  // photos the user excluded on purpose are not reported as left out.
  const overLimitPhotoCount = drafts.reduce(
    (count, draft) =>
      count + Math.max(0, draft.photos.length - CHECKIN_IMAGE_LIMIT),
    0
  );

  const handleEnter = async () => {
    try {
      const fetched = await fetchRelatedMaps();

      if (mountedRef.current) {
        setMaps(fetched);
      }
    } catch {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
      onClose();
    }
  };

  const handleSelectMap = async (selected: CountedMap | null) => {
    setMap(selected);

    if (!selected) {
      return;
    }

    const stillRequested = () =>
      mountedRef.current && requestedMapIdRef.current === selected.id;

    if (selected.id === requestedMapIdRef.current) {
      return;
    }

    requestedMapIdRef.current = selected.id;
    setPins(null);
    setPhotos([]);
    setDrafts([]);
    setPhase('choosing');

    try {
      const fetched = await fetchMapPins(selected.id);

      if (stillRequested()) {
        setPins(fetched);
      }
    } catch {
      if (stillRequested()) {
        enqueueSnackbar(dictionary['an error occurred'], {
          variant: 'error'
        });
        requestedMapIdRef.current = null;
        setMap(null);
      }
    }
  };

  const handleExited = () => {
    requestedMapIdRef.current = null;
    setStep(0);
    setMaps(null);
    setMap(null);
    setPins(null);
    setPhase('choosing');
    setPhotos([]);
    setDrafts([]);
    setProgress(NO_PROGRESS);
    setJourneyId(null);
    setUnrecorded(0);
  };

  const handleClose = () => {
    if (phase === 'recorded') {
      router.refresh();
    }

    onClose();
  };

  const handleFilesChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const { accepted, oversized } = splitOversizedImages(
      Array.from(event.target.files ?? [])
    );
    event.target.value = '';

    if (oversized.length > 0) {
      enqueueSnackbar(dictionary['image too large'], { variant: 'error' });
    }

    if (accepted.length < 1) {
      return;
    }

    setPhase('reading');

    const read = await Promise.all(
      accepted.map(async (file) => ({
        file,
        capturedAt: await readCapturedAt(file)
      }))
    );

    const latest = Date.now() + CLOCK_SKEW_MS;
    const dated = read.filter(
      (entry): entry is { file: File; capturedAt: number } =>
        entry.capturedAt !== null && entry.capturedAt <= latest
    );
    const undated = read.length - dated.length;

    if (dated.length < 1) {
      enqueueSnackbar(dictionary['no photos with capture time'], {
        variant: 'error'
      });
      setPhase(drafts.length > 0 ? 'reviewing' : 'choosing');
      return;
    }

    const chosen: PreviewPhoto[] = dated.map(({ file, capturedAt }) => ({
      key: crypto.randomUUID(),
      file,
      capturedAt,
      previewUrl: URL.createObjectURL(file)
    }));

    if (undated > 0) {
      enqueueSnackbar(
        dictionary['photos without capture time'].replace(
          '{count}',
          String(undated)
        )
      );
    }

    setPhotos(chosen);
    setDrafts(groupPhotos(chosen).map(draftCheckin));
    setPhase('reviewing');
  };

  const updateDraft = (
    index: number,
    update: (draft: CheckinDraft<PreviewPhoto>) => CheckinDraft<PreviewPhoto>
  ) => {
    setDrafts((current) =>
      current.map((draft, i) => (i === index ? update(draft) : draft))
    );
  };

  const handleRemovePhoto = (index: number, photoKey: string) => {
    updateDraft(index, (draft) => ({
      ...draft,
      selected: draft.selected.filter((key) => key !== photoKey)
    }));
  };

  const handleRemoveDraft = (index: number) => {
    setDrafts((current) => current.toSpliced(index, 1));
  };

  const handleSelectPin = (index: number, pin: Pin | null) => {
    setDrafts((current) => withPin(current, index, pin?.id ?? null));
  };

  const handleOpenJourney = () => {
    if (journeyId !== null) {
      router.push(localePath(`/journeys/${journeyId}`));
    }

    onClose();
  };

  const handleRecord = async () => {
    if (!map) {
      return;
    }

    const targets = drafts.flatMap(({ pinId, ...draft }) =>
      pinId === null ? [] : [{ ...draft, pinId }]
    );
    const onPage = () => mountedRef.current;

    setPhase('recording');
    setProgress({ done: 0, total: targets.length });

    const period = journeyPeriod(
      targets.flatMap((draft) => draft.photos.map((photo) => photo.capturedAt))
    );

    try {
      const { success, data, error } = await recordPastJourney(
        map.id,
        period.startedAt,
        period.finishedAt
      );

      if (!success || !data) {
        enqueueSnackbar(error ?? dictionary['an error occurred'], {
          variant: 'error'
        });
        setPhase('reviewing');
        return;
      }

      let failures = 0;
      let unattached = 0;

      for (const [index, draft] of targets.entries()) {
        try {
          const uploads = await Promise.allSettled(
            draft.photos
              .filter((photo) => draft.selected.includes(photo.key))
              .map((photo) => uploadImageWhenAllowed(photo.file))
          );
          const imageIds = uploads.flatMap((upload) =>
            upload.status === 'fulfilled' ? [upload.value.id] : []
          );
          unattached += uploads.length - imageIds.length;

          const result = await addCheckin(data.id, draft.pinId, {
            checkedInAt: new Date(draft.photos[0].capturedAt).toISOString(),
            imageIds
          });

          if (!result.success) {
            failures += 1;
            unattached += imageIds.length;
          }
        } catch {
          failures += 1;
        }

        if (onPage()) {
          setProgress({ done: index + 1, total: targets.length });
        }
      }

      if (unattached > 0) {
        enqueueSnackbar(
          dictionary['photos not attached'].replace(
            '{count}',
            String(unattached)
          ),
          { variant: 'warning' }
        );
      }

      if (!onPage()) {
        return;
      }

      if (failures < 1) {
        router.push(localePath(`/journeys/${data.id}`));
        onClose();
        return;
      }

      setJourneyId(data.id);
      setUnrecorded(failures);
      setPhase('recorded');
    } catch {
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });

      if (onPage()) {
        setPhase('reviewing');
      }
    }
  };

  const busy = phase === 'reading' || phase === 'recording';
  const recorded = phase === 'recorded';

  const selectedPhotoCount = drafts.reduce(
    (count, draft) => count + draft.selected.length,
    0
  );

  const draftItems = () =>
    drafts.map((draft, index) => (
      <CheckinDraftItem
        key={draft.photos[0].key}
        draft={draft}
        pin={draft.pinId === null ? null : (pinsById.get(draft.pinId) ?? null)}
        disabled={busy}
        isLast={index === drafts.length - 1}
        onRemovePhoto={(photoKey) => handleRemovePhoto(index, photoKey)}
        onRemove={() => handleRemoveDraft(index)}
        pins={pins ?? []}
        usedPinIds={pinIdsOtherThan(index)}
        onSelectPin={(pin) => handleSelectPin(index, pin)}
      />
    ));

  return (
    <AppDialog
      open={open}
      onClose={handleClose}
      title={dictionary['record past journey']}
      fullScreenOnMobile
      dividers
      disableQuickDismiss
      disableClose={busy}
      confirmAction={
        recorded
          ? { label: dictionary['open journey'], onClick: handleOpenJourney }
          : undefined
      }
      cancelLabel={recorded ? dictionary.close : undefined}
      onEnter={handleEnter}
      onExited={handleExited}
    >
      <input
        accept="image/*"
        multiple
        hidden
        id={inputId}
        type="file"
        onChange={handleFilesChange}
      />

      {recorded ? (
        <Alert severity="warning">
          {dictionary['checkins not recorded'].replace(
            '{count}',
            String(unrecorded)
          )}
        </Alert>
      ) : (
        <Stepper activeStep={step} orientation="vertical">
          <Step>
            <StepLabel
              optional={
                step > 0 &&
                map && <Typography variant="caption">{map.name}</Typography>
              }
            >
              {dictionary['choose map']}
            </StepLabel>
            <StepContent>
              <Stack spacing={2}>
                <MapPicker
                  maps={maps}
                  selected={map}
                  onSelect={handleSelectMap}
                />
                <Box>
                  <Button
                    variant="contained"
                    color="secondary"
                    disableElevation
                    disabled={!map || !pins || pins.length < 1}
                    loading={map !== null && pins === null}
                    onClick={() => setStep(1)}
                  >
                    {dictionary.next}
                  </Button>
                </Box>
              </Stack>
            </StepContent>
          </Step>

          <Step>
            <StepLabel>{dictionary['choose photos and pins']}</StepLabel>
            <StepContent>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="body2">
                    {dictionary['choose journey photos']}
                  </Typography>
                  <Typography variant="body2">
                    {dictionary['checkins from capture times']}
                  </Typography>
                </Box>
                <Button
                  component="label"
                  htmlFor={inputId}
                  variant={drafts.length > 0 ? 'outlined' : 'contained'}
                  color="secondary"
                  disableElevation
                  startIcon={<AddPhotoAlternate />}
                  disabled={phase === 'recording'}
                  loading={phase === 'reading'}
                >
                  {drafts.length > 0
                    ? dictionary['choose other photos']
                    : dictionary['choose photos']}
                </Button>
                {drafts.length > 0 && phase !== 'reading' && (
                  <>
                    <Box>
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary'
                        }}
                      >
                        {dictionary['photos to checkins']
                          .replace('{photos}', String(selectedPhotoCount))
                          .replace('{checkins}', String(drafts.length))}
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary'
                        }}
                      >
                        {dictionary['choose checkin pins']}
                      </Typography>
                    </Box>
                    {overLimitPhotoCount > 0 && (
                      <Alert severity="warning">
                        {dictionary['photos over checkin limit']
                          .replace('{limit}', String(CHECKIN_IMAGE_LIMIT))
                          .replace('{count}', String(overLimitPhotoCount))}
                      </Alert>
                    )}
                    <Timeline
                      sx={{
                        p: 0,
                        [`& .${timelineItemClasses.root}:before`]: {
                          flex: 0,
                          padding: 0
                        }
                      }}
                    >
                      {draftItems()}
                    </Timeline>
                  </>
                )}

                {phase === 'recording' && (
                  <Box>
                    <Typography
                      variant="body2"
                      sx={{
                        color: 'text.secondary',
                        mb: 1
                      }}
                    >
                      {dictionary['recording checkins']
                        .replace('{done}', String(progress.done))
                        .replace('{total}', String(progress.total))}
                    </Typography>
                    <LinearProgress
                      variant="determinate"
                      color="secondary"
                      value={
                        progress.total > 0
                          ? (progress.done / progress.total) * 100
                          : 0
                      }
                    />
                  </Box>
                )}

                <Stack direction="row" spacing={1}>
                  <Button
                    variant="contained"
                    color="secondary"
                    disableElevation
                    disabled={busy || !recordable}
                    loading={phase === 'recording'}
                    onClick={handleRecord}
                  >
                    {dictionary['record past journey confirm']}
                  </Button>
                  <Button
                    color="inherit"
                    disabled={busy}
                    onClick={() => setStep(0)}
                  >
                    {dictionary.back}
                  </Button>
                </Stack>
              </Stack>
            </StepContent>
          </Step>
        </Stepper>
      )}
    </AppDialog>
  );
}
