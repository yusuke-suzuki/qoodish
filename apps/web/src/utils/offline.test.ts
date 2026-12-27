import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isKeptFor,
  isKeptOffline,
  offlinePath,
  offlinePathFor
} from './offline.ts';

describe('offlinePath', () => {
  it('places the locale after the offline segment', () => {
    assert.equal(offlinePath('ja'), '/offline/ja');
  });
});

describe('isKeptOffline', () => {
  it('keeps the home page, the journeys and the chapters', () => {
    assert.equal(isKeptOffline('/ja'), true);
    assert.equal(isKeptOffline('/en/journeys'), true);
    assert.equal(isKeptOffline('/en/journeys/12'), true);
    assert.equal(isKeptOffline('/ja/chapters/3'), true);
  });

  it('leaves every other page out', () => {
    assert.equal(isKeptOffline('/en/chapters/3/edit'), false);
    assert.equal(isKeptOffline('/en/maps/1'), false);
    assert.equal(isKeptOffline('/api/v1/me/journeys/open'), false);
    assert.equal(isKeptOffline('/journeys/12'), false);
    assert.equal(isKeptOffline('/'), false);
  });
});

describe('isKeptFor', () => {
  it('keeps a page that was completed for the viewer', () => {
    assert.equal(
      isKeptFor('<meta name="offline-viewer" content="alice"/>', 'alice'),
      true
    );
    assert.equal(
      isKeptFor('<meta name="offline-viewer" content=""/>', null),
      true
    );
  });

  it('leaves out a page of someone else', () => {
    assert.equal(
      isKeptFor('<meta name="offline-viewer" content="alice"/>', null),
      false
    );
    assert.equal(
      isKeptFor('<meta name="offline-viewer" content="alice"/>', 'bob'),
      false
    );
  });

  it('leaves out a page that never got its content', () => {
    assert.equal(isKeptFor('<title>Journeys | Qoodish</title>', null), false);
  });
});

describe('offlinePathFor', () => {
  it('follows the locale of the requested page', () => {
    assert.equal(
      offlinePathFor('https://qoodish.com/ja/maps/1', ['en-US']),
      '/offline/ja'
    );
    assert.equal(
      offlinePathFor('https://qoodish.com/en', ['ja-JP']),
      '/offline/en'
    );
  });

  it('ignores the query and the fragment', () => {
    assert.equal(
      offlinePathFor('https://qoodish.com/ja?tab=pins#top', ['en-US']),
      '/offline/ja'
    );
  });

  it('follows the browser languages without a locale segment', () => {
    assert.equal(
      offlinePathFor('https://qoodish.com/?utm_source=homescreen', [
        'ja-JP',
        'en-US'
      ]),
      '/offline/ja'
    );
    assert.equal(
      offlinePathFor('https://qoodish.com/japan', ['fr-FR', 'ja']),
      '/offline/ja'
    );
  });

  it('falls back to the default locale when no language matches', () => {
    assert.equal(
      offlinePathFor('https://qoodish.com/fr/maps', ['fr-FR']),
      '/offline/en'
    );
    assert.equal(offlinePathFor('https://qoodish.com/', []), '/offline/en');
  });
});
