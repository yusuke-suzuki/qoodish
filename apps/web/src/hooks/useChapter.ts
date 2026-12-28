'use client';

import type { MapFeatureCollection } from '@qoodish/api-contract';
import type { SerializedEditorState } from 'lexical';
import { enqueueSnackbar } from 'notistack';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  deleteChapter,
  restoreChapterRevision,
  type SaveChapterResult,
  saveChapterDraft,
  undoChapterRestore,
  updateChapter
} from '../actions/chapters.ts';
import type { Chapter, ChapterDraft } from '../lib/chapters.ts';
import {
  type ChapterVersion,
  forgetChapterDraft,
  isEditedElsewhere,
  keepChapterDraft,
  loadChapterDraft,
  sameVersion
} from '../utils/chapterDraftStorage.ts';
import { forgetVisitedPage } from '../utils/visitedPages.ts';
import useDictionary from './useDictionary.ts';

const AUTOSAVE_DELAY = 800;
const MAX_RETRY_DELAY = 30_000;

type SavedVersion = {
  etag?: string;
  saved: Chapter;
  unanswered: Chapter | null;
  restored?: ChapterVersion;
};

const NO_ANSWER: SaveChapterResult = { success: false, status: 0 };

export default function useChapter(
  initialChapter: ChapterDraft,
  initialEtag: string | undefined,
  onReplace: (content: SerializedEditorState) => void
) {
  const dictionary = useDictionary();

  const [chapter, setChapter] = useState<ChapterDraft>(initialChapter);
  const [savedAt, setSavedAt] = useState(initialChapter.updated_at);

  const [saveFailed, setSaveFailed] = useState(false);
  const [retries, setRetries] = useState(0);

  const versionRef = useRef<SavedVersion>({
    etag: initialEtag,
    saved: initialChapter,
    unanswered: null
  });

  // A flush that fires after the chapter is deleted would resurrect it.
  const discardedRef = useRef(false);

  const [discarding, setDiscarding] = useState(false);
  const discardingRef = useRef(false);

  // The debounce timer and the callers that await a save can both reach for a
  // flush; sharing the in-flight one keeps them from issuing competing writes.
  // The stamp identifies which draft a request carries, so a flush holding a
  // newer draft chains after the request instead of being swallowed by it.
  const inFlightRef = useRef<{
    stamp: string;
    request: Promise<boolean>;
  } | null>(null);

  const replaceChapter = (data: ChapterDraft, etag?: string) => {
    versionRef.current = { etag, saved: data, unanswered: null };
    forgetChapterDraft(data);
    setChapter(data);
    setSavedAt(data.updated_at);
    setSaveFailed(false);
    setRetries(0);
    onReplace(data.content);
  };

  const save = async (
    current: Chapter,
    status?: Chapter['status']
  ): Promise<boolean> => {
    const version = versionRef.current;
    const sent = version.unanswered ?? current;
    const isLatest = sent.updated_at === current.updated_at;

    version.unanswered = sent;
    keepChapterDraft(current, version);

    const edits = {
      title: sent.title,
      content: sent.content,
      map_features: sent.map_features
    };
    const { status: savedStatus } = version.saved;
    const request =
      isLatest && status
        ? updateChapter(
            current.id,
            { ...edits, status },
            version.etag,
            savedStatus
          )
        : saveChapterDraft(current.id, edits, version.etag);
    let answer = await request.catch(() => NO_ANSWER);

    if (
      !answer.success &&
      answer.data &&
      version.restored &&
      sameVersion(answer.data, version.restored)
    ) {
      const undo = undoChapterRestore(current.id, answer.etag);

      answer = { ...(await undo.catch(() => NO_ANSWER)), success: false };
    }

    const { success, data, etag } = answer;

    if (versionRef.current !== version) {
      return false;
    }

    if (data) {
      if (!success && isEditedElsewhere(data, version)) {
        replaceChapter(data, etag);
        return false;
      }

      const publishesUnseenChange =
        status === 'published' &&
        ((savedStatus === 'published' && data.status === 'draft') ||
          data.image?.url !== current.image?.url);

      if (etag !== version.etag) {
        version.restored = undefined;
      }

      version.etag = etag;
      version.saved = data;
      setChapter((latest) => ({
        ...latest,
        status: data.status,
        image: success ? latest.image : data.image,
        unpublished_changes: data.unpublished_changes
      }));

      if (!success) {
        return publishesUnseenChange ? false : save(current, status);
      }
    }

    const refused = answer.status === 422;

    if (success || refused) {
      version.unanswered = null;

      if (!isLatest) {
        return save(current, status);
      }
    }

    if (success) {
      if (loadChapterDraft(current)?.keptAt === current.updated_at) {
        forgetChapterDraft(current);
      }

      setSavedAt(current.updated_at);
    }

    setSaveFailed(!success);
    setRetries((count) => (success || (refused && !status) ? 0 : count + 1));

    return success;
  };

  const flush = (
    draft?: Chapter,
    status?: Chapter['status']
  ): Promise<boolean> => {
    const current = draft ?? chapter;

    // A discarded chapter has nothing left to save, and a draft already on
    // the server is saved; callers that report to the user need those two
    // apart rather than both arriving as "no request was made".
    if (discardedRef.current) {
      return Promise.resolve(false);
    }

    if (current.updated_at === savedAt) {
      return inFlightRef.current?.request ?? Promise.resolve(true);
    }

    const version = versionRef.current;

    keepChapterDraft(current, version);

    const inFlight = inFlightRef.current;
    const stamp = current.updated_at;

    if (inFlight && inFlight.stamp === stamp) {
      return inFlight.request;
    }

    let request: Promise<boolean> | undefined;

    request = (async () => {
      try {
        if (inFlight) {
          // A failed earlier save must not block this newer draft, so only
          // wait for it to settle.
          await inFlight.request.catch(() => false);
        }

        // The chapter may have been discarded, or replaced by an edit made
        // elsewhere, while the earlier save was settling; a request issued now
        // would recreate it or overwrite that edit.
        if (discardedRef.current || versionRef.current !== version) {
          return false;
        }

        return await save(current, status);
      } finally {
        if (inFlightRef.current?.request === request) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = { stamp, request };

    return request;
  };

  // The debounce timer and the pagehide listener outlive the render that
  // registered them, so they flush through an effect event, which always
  // sees the latest committed values. Event handlers call flush directly.
  const flushLatest = useEffectEvent(flush);

  useEffect(() => {
    if (chapter.updated_at === savedAt) {
      return;
    }

    const timer = window.setTimeout(() => flushLatest(), AUTOSAVE_DELAY);

    return () => window.clearTimeout(timer);
  }, [chapter, savedAt]);

  useEffect(() => {
    if (retries === 0) {
      return;
    }

    const retry = () => {
      flushLatest();
    };
    const delay = Math.min(1000 * 2 ** (retries - 1), MAX_RETRY_DELAY);
    const timer = window.setTimeout(retry, delay);

    window.addEventListener('online', retry);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', retry);
    };
  }, [retries]);

  useEffect(() => {
    const handlePageHide = () => {
      flushLatest();
    };

    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      flushLatest();
    };
  }, []);

  const mutate = (updater: (chapter: ChapterDraft) => ChapterDraft) => {
    if (discardingRef.current) {
      return;
    }

    setChapter((current) => ({
      ...updater(current),
      updated_at: new Date().toISOString()
    }));
  };

  const restoreDraft = useEffectEvent(() => {
    const draft = loadChapterDraft(initialChapter);

    if (!draft) {
      return;
    }

    if (isEditedElsewhere(initialChapter, draft)) {
      forgetChapterDraft(initialChapter);
      return;
    }

    const { edits, saved, unanswered, restored, etag } = draft;

    if (restored) {
      versionRef.current = {
        etag,
        saved: { ...initialChapter, ...saved },
        unanswered: null,
        restored
      };
    }

    versionRef.current.unanswered = unanswered && {
      ...initialChapter,
      ...unanswered
    };
    onReplace(edits.content);
    mutate((current) => ({ ...current, ...edits }));
  });

  useEffect(() => {
    const timer = window.setTimeout(() => restoreDraft());

    return () => window.clearTimeout(timer);
  }, []);

  const updateTitle = (title: string) => {
    mutate((current) => ({ ...current, title }));
  };

  const updateContent = (content: SerializedEditorState) => {
    mutate((current) => ({ ...current, content }));
  };

  const updateMapFeatures = (map_features: MapFeatureCollection) => {
    mutate((current) => ({ ...current, map_features }));
  };

  const restoreRevision = async (
    revision: ChapterVersion & Pick<Chapter, 'id'>,
    resent = false
  ): Promise<SaveChapterResult> => {
    const { etag: ifMatch } = versionRef.current;
    const request = restoreChapterRevision(chapter.id, revision.id, ifMatch);
    const answer = await request.catch(() => NO_ANSWER);
    const { success, data, etag, status } = answer;

    if (data) {
      replaceChapter(data, etag);

      return success || sameVersion(data, revision)
        ? { ...answer, success: true }
        : restoreRevision(revision, resent);
    }

    if (!resent && (status === 0 || status >= 500)) {
      return restoreRevision(revision, true);
    }

    if (resent) {
      if (!sameVersion(revision, versionRef.current.saved)) {
        versionRef.current.restored = revision;
      }

      mutate((current) => current);
    }

    return answer;
  };

  const setDiscardingState = (value: boolean) => {
    discardingRef.current = value;
    setDiscarding(value);
  };

  const discardChapter = async () => {
    if (discardedRef.current || discardingRef.current) {
      return { success: false };
    }

    setDiscardingState(true);

    try {
      if (!(await flush())) {
        setDiscardingState(false);
        return { success: false };
      }

      const result = await deleteChapter(
        chapter.id,
        chapter.map_id,
        chapter.author.id
      );

      if (result.success) {
        discardedRef.current = true;
        forgetChapterDraft(chapter);
        forgetVisitedPage(`/chapters/${chapter.id}`);
      } else {
        setDiscardingState(false);
      }

      return result;
    } catch (error) {
      setDiscardingState(false);
      throw error;
    }
  };

  const updateCover = async (imageIds: number[]) => {
    if (discardedRef.current || discardingRef.current) {
      return { success: false };
    }

    const { success, data, etag } = await saveChapterDraft(chapter.id, {
      image_ids: imageIds
    });

    if (success && data) {
      if (!isEditedElsewhere(data, versionRef.current)) {
        versionRef.current.etag = etag;
      }

      versionRef.current.saved = {
        ...versionRef.current.saved,
        status: data.status,
        image: data.image
      };
      setChapter((prev) => ({
        ...prev,
        status: data.status,
        image: data.image,
        unpublished_changes: data.unpublished_changes
      }));
      return { success: true };
    }

    enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
    return { success: false };
  };

  const changeStatus = async (status: Chapter['status']) => {
    if (discardedRef.current || discardingRef.current) {
      return { success: false };
    }

    // The status travels through the shared save pipeline: a dedicated status
    // request would race the autosave.
    const next = {
      ...chapter,
      status,
      updated_at: new Date().toISOString()
    };

    setChapter(next);

    const saved = await flush(next, status);

    if (!saved) {
      // Leaving the new status on screen would claim the chapter is published
      // when the server still has it as a draft. Edits typed while the
      // request was in flight stay; only the status goes back.
      const { status: savedStatus } = versionRef.current.saved;

      setChapter((current) => ({ ...current, status: savedStatus }));
      enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
    } else if (status === 'draft') {
      forgetVisitedPage(`/chapters/${chapter.id}`);
    }

    return { success: saved };
  };

  const publishChapter = () => changeStatus('published');

  const unpublishChapter = () => changeStatus('draft');

  const unsaved = chapter.updated_at !== savedAt;

  return {
    chapter,
    unsaved,
    saveFailed: unsaved && saveFailed,
    discarding,
    updateTitle,
    updateContent,
    updateMapFeatures,
    updateCover,
    restoreRevision,
    discardChapter,
    publishChapter,
    unpublishChapter
  };
}
