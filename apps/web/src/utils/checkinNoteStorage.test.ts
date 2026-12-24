import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  installLocalStorage,
  memoryStorage,
  throwingStorage
} from '../test/localStorage.ts';
import {
  forgetUnsavedNote,
  keepUnsavedNote,
  loadUnsavedNote
} from './checkinNoteStorage.ts';

const NOTE = 'By the river.';
const UNSAVED = { note: NOTE, knownNotes: [''] };

describe('checkinNoteStorage', () => {
  let storage: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    storage = memoryStorage();
    installLocalStorage(storage);
  });

  it('keeps a note per user and check-in', () => {
    keepUnsavedNote('user-1', 1, NOTE, ['']);

    assert.deepEqual(loadUnsavedNote('user-1', 1), UNSAVED);
    assert.equal(loadUnsavedNote('user-1', 2), null);
    assert.equal(loadUnsavedNote('user-2', 1), null);
  });

  it('forgets only the addressed note', () => {
    keepUnsavedNote('user-1', 1, NOTE, ['']);
    keepUnsavedNote('user-1', 2, NOTE, ['']);
    forgetUnsavedNote('user-1', 1, NOTE);

    assert.equal(loadUnsavedNote('user-1', 1), null);
    assert.deepEqual(loadUnsavedNote('user-1', 2), UNSAVED);
  });

  it('keeps a newer note when an earlier one is saved late', () => {
    keepUnsavedNote('user-1', 1, 'By teh river.', ['']);
    keepUnsavedNote('user-1', 1, NOTE, ['']);
    forgetUnsavedNote('user-1', 1, 'By teh river.');

    assert.deepEqual(loadUnsavedNote('user-1', 1), {
      note: NOTE,
      knownNotes: ['', 'By teh river.']
    });
  });

  it('knows every note saved before the unsaved one', () => {
    keepUnsavedNote('user-1', 1, NOTE, ['', 'By the bridge.']);

    assert.deepEqual(loadUnsavedNote('user-1', 1)?.knownNotes, [
      '',
      'By the bridge.'
    ]);
  });

  it('drops an older note when a newer one does not fit', () => {
    keepUnsavedNote('user-1', 1, 'By teh river.', ['']);
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    keepUnsavedNote('user-1', 1, NOTE, ['']);

    assert.equal(loadUnsavedNote('user-1', 1), null);
  });

  it('recovers from a corrupted entry', () => {
    storage.store.set('qoodish.checkinNote.v1:user-1:1', '{not json');

    assert.equal(loadUnsavedNote('user-1', 1), null);
  });

  it('stays silent when the store is unavailable', () => {
    installLocalStorage(throwingStorage());

    assert.doesNotThrow(() => keepUnsavedNote('user-1', 1, NOTE, ['']));
    assert.equal(loadUnsavedNote('user-1', 1), null);
    assert.doesNotThrow(() => forgetUnsavedNote('user-1', 1, NOTE));
  });
});
