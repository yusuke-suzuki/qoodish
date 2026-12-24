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
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import {
  forgetUnsavedNote,
  keepUnsavedNote,
  loadUnsavedNote
} from '../../utils/checkinNoteStorage.ts';
import SaveStatusIcon, { type SaveStatus } from '../common/SaveStatusIcon.tsx';

const AUTOSAVE_DELAY = 800;
const RETRY_INTERVAL = 15_000;
const NOTE_MAX_LENGTH = 500;

type Props = {
  checkin: JourneyCheckin;
  onSave: (checkin: JourneyCheckin, note: string | null) => Promise<boolean>;
};

function CheckinNoteField({ checkin, onSave }: Props) {
  const dictionary = useDictionary();
  const { uid } = useContext(AuthContext);

  const [value, setValue] = useState(checkin.note ?? '');
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<SaveStatus>('saved');

  const stateRef = useRef({
    uid,
    checkin,
    loadedNote: value,
    value,
    dirty: false,
    onSave
  });
  const saveCountRef = useRef(0);

  // flush runs from a timer, a pagehide listener and unmount, so it reads the
  // latest values through the ref rather than being rebuilt on every keystroke
  // and re-arming both listeners with it. The draft is not synced here: pagehide
  // can fire between the keystroke and this effect, and flush would then save
  // the previous draft and clear dirty with it.
  useEffect(() => {
    stateRef.current.uid = uid;
    stateRef.current.checkin = checkin;
    stateRef.current.onSave = onSave;
  });

  const flush = useCallback(() => {
    const {
      uid: owner,
      checkin: latest,
      loadedNote,
      value: draft,
      dirty: pending,
      onSave: save
    } = stateRef.current;

    if (!pending) {
      return;
    }

    stateRef.current.dirty = false;

    const note = draft.trim() ? draft : null;

    if (owner) {
      keepUnsavedNote(owner, latest.id, note ?? '', [
        loadedNote,
        latest.note ?? ''
      ]);
    }

    saveCountRef.current += 1;
    const saveCount = saveCountRef.current;

    // Treating a draft that failed to save as saved would lose it outright:
    // even the flush on leaving the page would find nothing to send. A
    // failure puts it back in the pending state so the next flush retries.
    save(latest, note)
      .catch(() => false)
      .then((saved) => {
        if (saveCount !== saveCountRef.current) {
          return;
        }

        if (!saved) {
          stateRef.current.dirty = true;
          setStatus('failed');
          return;
        }

        if (owner) {
          forgetUnsavedNote(owner, latest.id, note ?? '');
        }

        setStatus(stateRef.current.dirty ? 'saving' : 'saved');
      });
  }, []);

  const edit = (next: string) => {
    setValue(next);
    stateRef.current.value = next;
    stateRef.current.dirty = true;
    setStatus((current) => (current === 'failed' ? current : 'saving'));
    setRevision((current) => current + 1);
  };

  const restore = useEffectEvent((owner: string) => {
    const kept = loadUnsavedNote(owner, checkin.id);

    if (!kept) {
      return;
    }

    const current = stateRef.current.value;

    if (kept.note !== current && kept.knownNotes.includes(current)) {
      edit(kept.note);
    } else {
      forgetUnsavedNote(owner, checkin.id, kept.note);
    }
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
      placeholder={dictionary['checkin note placeholder']}
      onChange={(event) => edit(event.target.value)}
      onBlur={flush}
      slotProps={{
        input: {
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
          maxLength: NOTE_MAX_LENGTH
        }
      }}
    />
  );
}

export default CheckinNoteField;
