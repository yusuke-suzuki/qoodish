import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  installLocalStorage,
  memoryStorage,
  throwingStorage
} from '../test/localStorage.ts';
import {
  aheadOfSaved,
  deleteTrail,
  forgetKeptOpenExcept,
  loadKeptOpenAt,
  loadTrail,
  loadTrailSavedAt,
  restoreTrail,
  saveKeptOpenAt,
  saveTrail,
  undatedTrail
} from './journeyTrailStorage.ts';
import { encodePath } from './polyline.ts';

const TRAIL = [
  { latitude: 35.6586, longitude: 139.7454 },
  { latitude: 35.659, longitude: 139.746 }
];
const SAVED_AT = '2026-01-01T10:00:00.000Z';

describe('journeyTrailStorage', () => {
  let storage: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    storage = memoryStorage();
    installLocalStorage(storage);
  });

  it('round-trips a trail per user and journey', () => {
    saveTrail('user-1', 1, TRAIL, SAVED_AT);

    assert.deepEqual(loadTrail('user-1', 1), TRAIL);
    assert.deepEqual(loadTrail('user-1', 2), []);
    assert.deepEqual(loadTrail('user-2', 1), []);
  });

  it('stores under the versioned key existing trails rely on', () => {
    saveTrail('user-1', 1, TRAIL, SAVED_AT);

    assert.ok(storage.store.has('qoodish.journeyTrail.v1:user-1:1'));
  });

  it('returns an empty trail when nothing is stored', () => {
    assert.deepEqual(loadTrail('user-1', 1), []);
  });

  it('recovers from a corrupted entry', () => {
    storage.store.set('qoodish.journeyTrail.v1:user-1:1', '{not json');

    assert.deepEqual(loadTrail('user-1', 1), []);
  });

  it('deletes only the addressed trail', () => {
    saveTrail('user-1', 1, TRAIL, SAVED_AT);
    saveTrail('user-1', 2, TRAIL, SAVED_AT);

    deleteTrail('user-1', 1);

    assert.deepEqual(loadTrail('user-1', 1), []);
    assert.deepEqual(loadTrail('user-1', 2), TRAIL);
  });

  it('restores the longer of the trails in this browser and on the server', () => {
    const shorter = encodePath([{ latitude: 35, longitude: 139 }]);
    const longer = [...TRAIL, { latitude: 35.66, longitude: 139.747 }];

    saveTrail('user-1', 1, TRAIL, SAVED_AT);

    assert.deepEqual(restoreTrail('user-1', 1, shorter), TRAIL);
    assert.deepEqual(
      restoreTrail('user-1', 1, encodePath(longer)),
      longer.map(({ latitude, longitude }) => ({ latitude, longitude }))
    );
  });

  it('keeps a trail recorded apart from the one on the server', () => {
    const apart = encodePath([
      { latitude: 34, longitude: 135 },
      { latitude: 34.1, longitude: 135.1 },
      { latitude: 34.2, longitude: 135.2 }
    ]);

    saveTrail('user-1', 1, TRAIL, SAVED_AT);

    assert.deepEqual(restoreTrail('user-1', 1, apart), TRAIL);
    assert.equal(aheadOfSaved(TRAIL, apart), false);
  });

  it('falls back to the trail the server keeps', () => {
    const saved = encodePath(TRAIL);

    assert.deepEqual(restoreTrail('user-1', 1, saved), TRAIL);
    assert.deepEqual(restoreTrail('user-2', 1, null), []);
  });

  it('remembers when the trail was last stored, until it is deleted', () => {
    assert.equal(loadTrailSavedAt('user-1', 1), null);

    saveTrail('user-1', 1, TRAIL, SAVED_AT);

    assert.equal(loadTrailSavedAt('user-1', 1), SAVED_AT);

    deleteTrail('user-1', 1);

    assert.equal(loadTrailSavedAt('user-1', 1), null);
  });

  it('tells a trail stored without a time', () => {
    window.localStorage.setItem(
      'qoodish.journeyTrail.v1:user-1:1',
      JSON.stringify(TRAIL)
    );

    assert.equal(undatedTrail('user-1', 1), true);
    assert.equal(undatedTrail('user-1', 2), false);

    saveTrail('user-1', 1, TRAIL, SAVED_AT);

    assert.equal(undatedTrail('user-1', 1), false);
  });

  it('remembers when a quiet journey was kept going, until it is deleted', () => {
    assert.equal(loadKeptOpenAt('user-1', 1), null);

    saveKeptOpenAt('user-1', 1);

    assert.ok(Date.parse(loadKeptOpenAt('user-1', 1) ?? '') > 0);
    assert.equal(loadKeptOpenAt('user-1', 2), null);

    deleteTrail('user-1', 1);

    assert.equal(loadKeptOpenAt('user-1', 1), null);
  });

  it('forgets keeping going a journey that is no longer open', () => {
    saveKeptOpenAt('user-1', 1);
    saveKeptOpenAt('user-1', 2);
    saveKeptOpenAt('user-2', 3);

    forgetKeptOpenExcept('user-1', [2]);

    assert.equal(loadKeptOpenAt('user-1', 1), null);
    assert.ok(loadKeptOpenAt('user-1', 2));
    assert.ok(loadKeptOpenAt('user-2', 3));
  });

  it('degrades silently when storage access is denied', () => {
    installLocalStorage(throwingStorage());

    assert.deepEqual(loadTrail('user-1', 1), []);
    assert.doesNotThrow(() => saveTrail('user-1', 1, TRAIL, SAVED_AT));
    assert.doesNotThrow(() => deleteTrail('user-1', 1));
  });
});
