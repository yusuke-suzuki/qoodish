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
  loadUnsavedNote,
  mergeNotes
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

describe('mergeNotes', () => {
  beforeEach(() => {
    installLocalStorage(memoryStorage());
  });

  const unsaved = { note: 'By the river, at noon.', knownNotes: ['By the'] };

  it('replaces the note it was written over', () => {
    assert.equal(mergeNotes('By the', unsaved), unsaved.note);
    assert.equal(mergeNotes('By the', { ...unsaved, note: '' }), '');
  });

  it('keeps a note saved elsewhere above it', () => {
    assert.equal(
      mergeNotes('It rained.', unsaved),
      'It rained.\nBy the river, at noon.'
    );
  });

  it('keeps a note saved elsewhere that only contains the same words', () => {
    assert.equal(
      mergeNotes('It rained at noon.', { ...unsaved, note: 'at noon' }),
      'It rained at noon.\nat noon'
    );
  });

  it('replaces the note it was placed under before', () => {
    assert.equal(
      mergeNotes('It rained all day.', {
        note: 'It rained.\nBy the river.',
        knownNotes: ['It rained.', 'By the river.']
      }),
      'It rained all day.\nBy the river.'
    );
  });

  it('keeps every line of a note sent line by line', () => {
    keepUnsavedNote('user-1', 1, 'By the river.', ['']);
    keepUnsavedNote('user-1', 1, 'By the river.\nAt noon.', ['']);
    const kept = loadUnsavedNote('user-1', 1) ?? UNSAVED;

    assert.equal(
      mergeNotes('It rained.', kept),
      'It rained.\nBy the river.\nAt noon.'
    );
  });

  it('does not repeat a sent note that another device added to', () => {
    const sent = { note: NOTE, knownNotes: ['', NOTE] };

    assert.equal(mergeNotes(`${NOTE} It rained.`, sent), `${NOTE} It rained.`);
    assert.equal(mergeNotes(`Cold.\n${NOTE}`, sent), `Cold.\n${NOTE}`);
    assert.equal(
      mergeNotes(`${NOTE} It rained.`, { ...sent, knownNotes: [''] }),
      `${NOTE} It rained.\n${NOTE}`
    );
  });

  it('keeps the only note there is, or the one both devices saved', () => {
    assert.equal(mergeNotes('', unsaved), unsaved.note);
    assert.equal(mergeNotes(unsaved.note, unsaved), unsaved.note);

    assert.equal(mergeNotes('', { ...unsaved, note: 'By the' }), '');

    for (const note of ['', ' \n', 'By the']) {
      assert.equal(
        mergeNotes('It rained.', { ...unsaved, note }),
        'It rained.'
      );
    }
  });
});
