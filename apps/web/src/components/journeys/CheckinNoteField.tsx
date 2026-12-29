'use client';

import { InputAdornment, TextField } from '@mui/material';
import type { JourneyCheckin } from '@qoodish/api-contract';
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react';
import { flushSync } from 'react-dom';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useHydrated from '../../hooks/useHydrated.ts';
import {
  forgetUnsavedNote,
  keepUnsavedNote,
  loadUnsavedNote,
  mergeNotes
} from '../../utils/checkinNoteStorage.ts';
import SaveStatusIcon, { type SaveStatus } from '../common/SaveStatusIcon.tsx';

const AUTOSAVE_DELAY = 800;
const RETRY_INTERVAL = 15_000;
const NOTE_MAX_LENGTH = 500;
const MERGED_NOTE_MAX_LENGTH = 2_000;

export type SaveNote = (
  checkin: JourneyCheckin,
  noteFor: (savedNote: string | null) => string | null
) => Promise<boolean>;

type Props = {
  checkin: JourneyCheckin;
  onSave: SaveNote;
};

function CheckinNoteField({ checkin, onSave }: Props) {
  const dictionary = useDictionary();
  const { uid } = useContext(AuthContext);
  const hydrated = useHydrated();

  const [value, setValue] = useState(checkin.note ?? '');
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [composing, setComposing] = useState(false);

  const stateRef = useRef({
    uid,
    checkin,
    readNote: value,
    knownNotes: new Set<string>(),
    value,
    dirty: false,
    composing,
    onSave
  });
  const saveCountRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // flush runs from a timer, a pagehide listener and unmount, so it reads the
  // latest values through the ref rather than being rebuilt on every keystroke
  // and re-arming both listeners with it. The draft is not synced here: pagehide
  // can fire between the keystroke and this effect, and flush would then save
  // the previous draft and clear dirty with it.
  useEffect(() => {
    stateRef.current.uid = uid;
    stateRef.current.checkin = checkin;
    stateRef.current.onSave = onSave;
    stateRef.current.composing = composing;
  });

  const flush = useCallback(() => {
    const state = stateRef.current;
    const { uid: owner, checkin: latest, onSave: save } = state;

    if (!state.dirty) {
      return;
    }

    const unsavedNote = () => ({
      note: state.value,
      knownNotes: [state.readNote, ...state.knownNotes]
    });

    const keep = () => {
      const { note, knownNotes } = unsavedNote();
      const kept = note.trim() ? note : '';

      state.dirty = false;

      if (owner) {
        keepUnsavedNote(owner, latest.id, kept, knownNotes);
      }

      return kept;
    };

    keep();

    let sent = '';
    let refusable: string | null = null;
    let deferred = false;

    saveCountRef.current += 1;
    const saveCount = saveCountRef.current;

    // Treating a draft that failed to save as saved would lose it outright:
    // even the flush on leaving the page would find nothing to send. A
    // failure puts it back in the pending state so the next flush retries.
    save(latest, (savedNote) => {
      if (refusable !== null) {
        state.knownNotes.delete(refusable);
      }

      const merged = mergeNotes(savedNote ?? '', unsavedNote());

      if (merged !== state.value && state.composing) {
        deferred = true;
        throw new Error('The text being composed cannot be replaced yet.');
      }

      if (merged !== state.value) {
        const input = inputRef.current;
        const shift = merged.length - state.value.length;
        const { selectionStart = 0, selectionEnd = 0 } = input ?? {};

        state.value = merged;
        flushSync(() => setValue(merged));

        if (input && input === document.activeElement) {
          input.setSelectionRange(
            Math.max(selectionStart + shift, 0),
            Math.max(selectionEnd + shift, 0)
          );
        }
      }

      state.knownNotes.add(state.readNote);
      state.readNote = savedNote ?? '';
      sent = keep();
      refusable = state.knownNotes.has(sent) ? null : sent;
      state.knownNotes.add(sent);

      return sent || null;
    })
      .catch(() => false)
      .then((saved) => {
        if (saveCount !== saveCountRef.current) {
          return;
        }

        if (!saved) {
          state.dirty = true;
          setStatus(deferred ? 'saving' : 'failed');
          return;
        }

        state.readNote = sent;
        state.knownNotes.clear();

        if (owner) {
          forgetUnsavedNote(owner, latest.id, state.readNote);
        }

        setStatus(state.dirty ? 'saving' : 'saved');
      });
  }, []);

  const edit = (next: string) => {
    setValue(next);
    stateRef.current.value = next;
    stateRef.current.dirty = true;
    setStatus((current) => (current === 'failed' ? current : 'saving'));
    setRevision((current) => current + 1);
  };

  const showSaved = useEffectEvent((note: string) => {
    const { dirty, readNote } = stateRef.current;

    if (status === 'saved' && !dirty && note !== readNote) {
      stateRef.current.value = note;
      stateRef.current.readNote = note;
      setValue(note);
    }
  });

  useEffect(() => {
    if (!composing) {
      showSaved(checkin.note ?? '');
    }
  }, [checkin.note, composing]);

  const restore = useEffectEvent((owner: string) => {
    const kept = loadUnsavedNote(owner, checkin.id);

    if (!kept) {
      return;
    }

    const { value: current } = stateRef.current;
    const knownNotes = [...kept.knownNotes, kept.note];
    const merged = mergeNotes(current, { ...kept, knownNotes });

    if (merged === current) {
      forgetUnsavedNote(owner, checkin.id, kept.note);
      return;
    }

    stateRef.current.knownNotes = new Set(knownNotes);
    edit(merged);
  });

  useEffect(() => {
    if (uid) {
      restore(uid);
    }
  }, [uid]);

  useEffect(() => {
    if (revision === 0) {
      return;
    }

    const timer = window.setTimeout(flush, AUTOSAVE_DELAY);

    return () => window.clearTimeout(timer);
  }, [revision, flush]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);

    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  useEffect(() => {
    if (status !== 'failed') {
      return;
    }

    const interval = window.setInterval(flush, RETRY_INTERVAL);
    window.addEventListener('online', flush);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', flush);
    };
  }, [status, flush]);

  const nothingToShow = status === 'saved' && (!uid || !value.trim());

  return (
    <TextField
      fullWidth
      multiline
      size="small"
      variant="standard"
      value={value}
      inputRef={inputRef}
      placeholder={dictionary['checkin note placeholder']}
      onChange={(event) => edit(event.target.value)}
      onBlur={flush}
      onCompositionStart={() => setComposing(true)}
      onCompositionEnd={() => {
        setComposing(false);
        setRevision((current) => current + 1);
      }}
      slotProps={{
        input: {
          readOnly: !hydrated,
          disableUnderline: true,
          endAdornment: (
            <InputAdornment
              position="end"
              sx={{ visibility: nothingToShow ? 'hidden' : 'visible' }}
            >
              <SaveStatusIcon status={status} />
            </InputAdornment>
          ),
          sx: { typography: 'body2' }
        },
        htmlInput: {
          'aria-label': dictionary['checkin note placeholder'],
          maxLength:
            value.length > NOTE_MAX_LENGTH
              ? MERGED_NOTE_MAX_LENGTH
              : NOTE_MAX_LENGTH
        }
      }}
    />
  );
}

export default CheckinNoteField;
