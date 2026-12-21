import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  archivedTermsDate,
  requiredResources,
  resourceApiPath
} from './pageResources.ts';

describe('requiredResources', () => {
  it('names the map behind a map page', () => {
    assert.deepEqual(requiredResources('/maps/12', false), [
      { kind: 'maps', id: '12' }
    ]);
  });

  it('names both the map and the pin behind a pin on its map', () => {
    assert.deepEqual(requiredResources('/maps/12/pins/34', false), [
      { kind: 'maps', id: '12' },
      { kind: 'pins', id: '34' }
    ]);
  });

  it('names the record behind each detail page', () => {
    assert.deepEqual(requiredResources('/users/5', false), [
      { kind: 'users', id: '5' }
    ]);
    assert.deepEqual(requiredResources('/chapters/6', false), [
      { kind: 'chapters', id: '6' }
    ]);
    assert.deepEqual(requiredResources('/notes/7', false), [
      { kind: 'notes', id: '7' }
    ]);
  });

  it('names a journey and a chapter to edit only to a signed-in reader', () => {
    assert.deepEqual(requiredResources('/journeys/8', true), [
      { kind: 'journeys', id: '8' }
    ]);
    assert.deepEqual(requiredResources('/journeys/8', false), []);
    assert.deepEqual(requiredResources('/chapters/6/edit', true), [
      { kind: 'chapters', id: '6' }
    ]);
    assert.deepEqual(requiredResources('/chapters/6/edit', false), []);
  });

  it('names nothing for a page that lists or has no record', () => {
    assert.deepEqual(requiredResources('', true), []);
    assert.deepEqual(requiredResources('/maps', true), []);
    assert.deepEqual(requiredResources('/discover', true), []);
    assert.deepEqual(requiredResources('/maps/12/edit', true), []);
  });
});

describe('resourceApiPath', () => {
  it('reads a record from its collection', () => {
    assert.equal(resourceApiPath({ kind: 'maps', id: '12' }), '/maps/12');
  });

  it("reads a journey from the reader's own", () => {
    assert.equal(
      resourceApiPath({ kind: 'journeys', id: '8' }),
      '/me/journeys/8'
    );
  });
});

describe('archivedTermsDate', () => {
  it('reads the effective date of an archived revision of the Terms', () => {
    assert.equal(archivedTermsDate('/terms/archive/2026-08-24'), '2026-08-24');
  });

  it('reads nothing from any other page', () => {
    assert.equal(archivedTermsDate('/terms'), null);
    assert.equal(archivedTermsDate('/maps/12'), null);
  });
});
