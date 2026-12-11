import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  expiredTags,
  isDispatched,
  parseVisibilityChange,
  type VisibilityChange,
  visibilityChangeRequest
} from './visibilityChanges.ts';

const pin: VisibilityChange = {
  moderatable_type: 'Pin',
  moderatable_id: 5,
  moderatable_parent: null,
  target_author_id: 7,
  target_map_id: 3
};

describe('parseVisibilityChange', () => {
  it('reads a change with or without a parent', () => {
    assert.deepEqual(parseVisibilityChange(pin), pin);
    assert.deepEqual(
      parseVisibilityChange({
        moderatable_type: 'Note',
        moderatable_id: 9,
        moderatable_parent: { type: 'Pin', id: 5 },
        target_author_id: null,
        target_map_id: null,
        extra: true
      }),
      {
        moderatable_type: 'Note',
        moderatable_id: 9,
        moderatable_parent: { type: 'Pin', id: 5 },
        target_author_id: null,
        target_map_id: null
      }
    );
  });

  it('refuses anything else', () => {
    for (const body of [
      undefined,
      null,
      'Pin',
      { ...pin, moderatable_type: 'Place' },
      { ...pin, moderatable_id: '5' },
      { ...pin, moderatable_id: 0 },
      { ...pin, moderatable_id: 1.5 },
      { ...pin, moderatable_parent: undefined },
      { ...pin, moderatable_parent: { type: 'Map', id: 3 } },
      { ...pin, moderatable_parent: { type: 'Pin' } },
      { ...pin, target_author_id: undefined },
      { ...pin, target_map_id: -3 }
    ]) {
      assert.equal(parseVisibilityChange(body), undefined, String(body));
    }
  });
});

describe('expiredTags', () => {
  it('expires a pin, the pin lists, its map and its author', () => {
    assert.deepEqual(expiredTags(pin), [
      'pin:5',
      'pins',
      'map:3',
      'user:7',
      'content'
    ]);
  });

  it('expires the pin of a note, the pin lists, its map and its author', () => {
    assert.deepEqual(
      expiredTags({
        ...pin,
        moderatable_type: 'Note',
        moderatable_id: 9,
        moderatable_parent: { type: 'Pin', id: 5 }
      }),
      ['pin:5', 'pins', 'map:3', 'user:7', 'content']
    );
  });

  it('expires a map, every list that shows what is on it and its author', () => {
    assert.deepEqual(
      expiredTags({
        ...pin,
        moderatable_type: 'Map',
        moderatable_id: 3,
        target_map_id: 3
      }),
      ['map:3', 'maps', 'pins', 'chapters', 'user:7', 'content']
    );
  });

  it('expires a chapter, the chapter lists, its map and its author', () => {
    assert.deepEqual(
      expiredTags({ ...pin, moderatable_type: 'Chapter', moderatable_id: 2 }),
      ['chapter:2', 'chapters', 'map:3', 'user:7', 'content']
    );
    assert.deepEqual(
      expiredTags({
        ...pin,
        moderatable_type: 'Chapter',
        moderatable_id: 2,
        target_map_id: null
      }),
      ['chapter:2', 'chapters', 'user:7', 'content']
    );
  });

  it('expires the pin or the chapter a comment is on', () => {
    assert.deepEqual(
      expiredTags({
        ...pin,
        moderatable_type: 'Comment',
        moderatable_id: 4,
        moderatable_parent: { type: 'Pin', id: 5 }
      }),
      ['pin:5', 'content']
    );
    assert.deepEqual(
      expiredTags({
        ...pin,
        moderatable_type: 'Comment',
        moderatable_id: 4,
        moderatable_parent: { type: 'Chapter', id: 2 }
      }),
      ['chapter:2', 'content']
    );
  });

  it('always expires the content pages, which cache content hidden at the time as not found under no other tag', () => {
    assert.deepEqual(
      expiredTags({
        ...pin,
        moderatable_type: 'Comment',
        moderatable_id: 4,
        moderatable_parent: null
      }),
      ['content']
    );
    assert.deepEqual(
      expiredTags({ ...pin, moderatable_type: 'Journal', moderatable_id: 6 }),
      ['content']
    );
  });
});

describe('visibilityChangeRequest', () => {
  it('carries the change as a request only this isolate dispatched', async () => {
    const request = visibilityChangeRequest(pin);

    assert.equal(request.method, 'POST');
    assert.equal(new URL(request.url).pathname, '/api/visibility-changes');
    assert.deepEqual(await request.clone().json(), pin);
    assert.equal(isDispatched(request), true);
  });

  it('refuses a request that does not carry the dispatch token', () => {
    visibilityChangeRequest(pin);

    for (const headers of [
      new Headers(),
      new Headers({ 'x-qoodish-dispatch': 'guess' })
    ]) {
      assert.equal(
        isDispatched(
          new Request('https://qoodish.com/api/visibility-changes', {
            method: 'POST',
            headers
          })
        ),
        false
      );
    }
  });
});
