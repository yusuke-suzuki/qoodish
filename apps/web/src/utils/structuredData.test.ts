import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AppMap, ChapterAuthor, Pin } from '@qoodish/api-contract';
import type { Chapter } from '../lib/chapters.ts';
import type { NoteItem } from '../lib/notes.ts';
import {
  chapterStructuredData,
  mapStructuredData,
  noteStructuredData,
  pinStructuredData,
  siteStructuredData
} from './structuredData.ts';

const author = {
  id: 7,
  name: 'Kei',
  biography: '',
  image: null,
  image_url: '',
  blocking: false,
  muting: false
} satisfies ChapterAuthor;

const appMap = {
  id: 5,
  author,
  name: 'Kyoto',
  description: 'Places worth the walk',
  private: false,
  latitude: 35,
  longitude: 135,
  bookmarking: false,
  bookmarkable: true,
  editable: false,
  permissions: [],
  image: null,
  image_url: '',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-02-01T00:00:00Z'
} satisfies AppMap;

const pin = {
  id: 12,
  name: 'Kinkaku-ji',
  property_option_ids: [],
  latitude: 35.03,
  longitude: 135.72,
  map: appMap,
  editable: false,
  deletable: false,
  reportable: true,
  has_notes: false,
  notes: [],
  created_at: '2026-03-01T00:00:00Z',
  updated_at: '2026-03-02T00:00:00Z'
} satisfies Pin;

const note = {
  id: 30,
  author,
  body: 'Gold on a still pond.',
  images: [],
  comments: [],
  liked: false,
  editable: false,
  deletable: false,
  likes_count: 4,
  pin: {
    id: 12,
    name: 'Kinkaku-ji',
    latitude: 35.03,
    longitude: 135.72,
    property_option_ids: [],
    map: { id: 5, name: 'Kyoto', private: false }
  },
  created_at: '2026-03-03T00:00:00Z',
  updated_at: '2026-03-04T00:00:00Z',
  etag: '"31"'
} satisfies NoteItem;

const chapter = {
  id: 9,
  map_id: 5,
  journey_id: null,
  title: 'A morning in Kyoto',
  status: 'published',
  content: {} as Chapter['content'],
  map_features: { type: 'FeatureCollection', features: [] },
  image: null,
  image_url: '',
  editable: false,
  author,
  map: { id: 5, name: 'Kyoto', private: false },
  journal: null,
  liked: false,
  likes_count: 1,
  created_at: '2026-04-01T00:00:00Z',
  updated_at: '2026-04-02T00:00:00Z'
} satisfies Chapter;

describe('siteStructuredData', () => {
  it('states the organization and the site under stable ids', () => {
    const graph = siteStructuredData('ja', 'Headline', 'Description')[
      '@graph'
    ] as Record<string, unknown>[];

    assert.deepEqual(
      graph.map((node) => node['@type']),
      ['Organization', 'WebSite']
    );
    assert.equal(graph[0]['@id'], 'https://qoodish.com/#organization');
    assert.equal(graph[0].logo, 'https://qoodish.com/icons/icon_x512.png');
    assert.equal(graph[0].email, 'support@qoodish.com');
    assert.deepEqual(graph[1].publisher, {
      '@id': 'https://qoodish.com/#organization'
    });
    assert.equal(graph[1].inLanguage, 'ja');
  });
});

describe('pinStructuredData', () => {
  it('describes the pin as an article about a place', () => {
    const data = pinStructuredData(pin, 'en');

    assert.ok(data);
    assert.equal(data['@type'], 'Article');
    assert.equal(data.headline, 'Kinkaku-ji');
    assert.equal(data.url, 'https://qoodish.com/en/maps/5/pins/12');
    assert.deepEqual(data.about, {
      '@type': 'Place',
      name: 'Kinkaku-ji',
      geo: {
        '@type': 'GeoCoordinates',
        latitude: 35.03,
        longitude: 135.72
      }
    });
  });

  it('attributes the pin to its note writers without their pictures', () => {
    const writer = { ...author, id: 8, name: 'Aoi' };
    const notes = [
      note,
      { ...note, id: 31 },
      { ...note, id: 32, author: writer }
    ].map(({ pin: _pin, ...note }) => note);

    assert.deepEqual(pinStructuredData({ ...pin, notes }, 'en')?.author, [
      { '@type': 'Person', name: 'Kei', url: 'https://qoodish.com/en/users/7' },
      { '@type': 'Person', name: 'Aoi', url: 'https://qoodish.com/en/users/8' }
    ]);
  });

  it('names no author for a pin without notes', () => {
    assert.equal(pinStructuredData(pin, 'en')?.author, undefined);
  });

  it('describes the place by its map and its notes, not by one note', () => {
    const notes = [note, { ...note, id: 31 }].map(
      ({ pin: _pin, ...note }) => note
    );

    assert.equal(
      pinStructuredData({ ...pin, notes: notes }, 'en')?.description,
      'Kinkaku-ji is a pin on Kyoto, with 2 notes.'
    );
    assert.equal(
      pinStructuredData({ ...pin, notes: notes.slice(0, 1) }, 'ja')
        ?.description,
      '「Kinkaku-ji」は Kyoto にあるピンです。1 件のノートがあります。'
    );
  });

  it('shows the photos of every note, in the order of the notes', () => {
    const photo = (id: number) => ({
      id,
      url: `https://example.com/${id}`,
      avatar: `https://example.com/${id}/avatar`,
      card: `https://example.com/${id}/card`,
      hero: `https://example.com/${id}/hero`,
      ogp: `https://example.com/${id}/ogp`
    });
    const { pin: _pin, ...item } = note;
    const notes = [
      { ...item, id: 31, images: [] },
      { ...item, id: 32, images: [photo(1), photo(2)] },
      { ...item, id: 33, images: [photo(3)] }
    ];

    assert.deepEqual(pinStructuredData({ ...pin, notes }, 'en')?.image, [
      'https://example.com/1/ogp',
      'https://example.com/2/ogp',
      'https://example.com/3/ogp'
    ]);
  });

  it('counts the likes of every note on the pin', () => {
    const { pin: _pin, ...item } = note;
    const notes = [
      { ...item, id: 31, likes_count: 4 },
      { ...item, id: 32, likes_count: 2 }
    ];

    assert.deepEqual(
      pinStructuredData({ ...pin, notes }, 'en')?.interactionStatistic,
      {
        '@type': 'InteractionCounter',
        interactionType: 'https://schema.org/LikeAction',
        userInteractionCount: 6
      }
    );
  });

  it('leaves out the image when the pin has no photograph', () => {
    const data = pinStructuredData(pin, 'en');

    assert.ok(data);
    assert.equal('image' in data, false);
  });

  it('says nothing about a pin on a private map', () => {
    const privateMap = { ...appMap, private: true };

    assert.equal(pinStructuredData({ ...pin, map: privateMap }, 'en'), null);
  });

  it('points at the map it belongs to by the id the map page emits', () => {
    const isPartOf = pinStructuredData(pin, 'en')?.isPartOf as Record<
      string,
      unknown
    >;

    assert.equal(isPartOf['@id'], mapStructuredData(appMap, [], 'en')?.['@id']);
  });
});

describe('noteStructuredData', () => {
  it('describes the note as an article about its pin’s place', () => {
    const data = noteStructuredData(note, 'en');

    assert.ok(data);
    assert.equal(data['@type'], 'Article');
    assert.equal(data.headline, "Kinkaku-ji - Kei's note");
    assert.equal(data.description, 'Gold on a still pond.');
    assert.equal(data.url, 'https://qoodish.com/en/notes/30');
    assert.equal(data.datePublished, '2026-03-03T00:00:00Z');
    assert.deepEqual(data.about, {
      '@type': 'Place',
      name: 'Kinkaku-ji',
      geo: {
        '@type': 'GeoCoordinates',
        latitude: 35.03,
        longitude: 135.72
      }
    });
  });

  it('attributes the note to its author', () => {
    assert.deepEqual(noteStructuredData(note, 'en')?.author, {
      '@type': 'Person',
      name: 'Kei',
      url: 'https://qoodish.com/en/users/7'
    });
  });

  it('counts the likes of the note', () => {
    assert.deepEqual(noteStructuredData(note, 'en')?.interactionStatistic, {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/LikeAction',
      userInteractionCount: 4
    });
  });

  it('says nothing about a note on a private map', () => {
    const pin = { ...note.pin, map: { ...note.pin.map, private: true } };

    assert.equal(noteStructuredData({ ...note, pin }, 'en'), null);
  });

  it('points at the map its pin belongs to by the id the map page emits', () => {
    const isPartOf = noteStructuredData(note, 'en')?.isPartOf as Record<
      string,
      unknown
    >;

    assert.equal(isPartOf['@id'], mapStructuredData(appMap, [], 'en')?.['@id']);
  });
});

describe('mapStructuredData', () => {
  it('says nothing about a private map', () => {
    assert.equal(
      mapStructuredData({ ...appMap, private: true }, [], 'en'),
      null
    );
  });

  it('lists the pins it collects', () => {
    const list = mapStructuredData(appMap, [pin], 'ja')?.mainEntity as Record<
      string,
      unknown
    >;

    assert.equal(list.numberOfItems, 1);
    assert.deepEqual(list.itemListElement, [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Kinkaku-ji',
        url: 'https://qoodish.com/ja/maps/5/pins/12'
      }
    ]);
  });

  it('leaves out the list rather than stating an empty one', () => {
    const data = mapStructuredData(appMap, [], 'en');

    assert.ok(data);
    assert.equal('mainEntity' in data, false);
  });

  it('caps the list so a large map does not carry every pin twice', () => {
    const pins = Array.from({ length: 150 }, (_, index) => ({
      ...pin,
      id: index + 1
    }));
    const list = mapStructuredData(appMap, pins, 'en')?.mainEntity as Record<
      string,
      unknown
    >;

    assert.equal(list.numberOfItems, 100);
  });
});

describe('chapterStructuredData', () => {
  it('describes a chapter as an article with its dates', () => {
    const data = chapterStructuredData(chapter, 'en');

    assert.ok(data);
    assert.equal(data['@type'], 'Article');
    assert.equal(data.headline, 'A morning in Kyoto');
    assert.equal(data.datePublished, '2026-04-01T00:00:00Z');
    assert.equal(data.dateModified, '2026-04-02T00:00:00Z');
  });

  it('omits a private map rather than naming it', () => {
    const data = chapterStructuredData(
      { ...chapter, map: { id: 5, name: 'Kyoto', private: true } },
      'en'
    );

    assert.ok(data);
    assert.equal('isPartOf' in data, false);
  });

  it('says nothing about a draft', () => {
    assert.equal(
      chapterStructuredData({ ...chapter, status: 'draft' }, 'en'),
      null
    );
  });

  it('says nothing about an untitled chapter, which has no headline', () => {
    assert.equal(chapterStructuredData({ ...chapter, title: '' }, 'en'), null);
  });
});
