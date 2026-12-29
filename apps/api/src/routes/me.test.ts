import { env, introspectWorkflow } from 'cloudflare:test';
import { and, asc, eq, inArray, notExists, or } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DELETE_ACCOUNT_URL } from '../auth/identity-platform.ts';
import { GOOGLE_TOKEN_URL } from '../auth/service-account.ts';
import { database, timestampAgo } from '../db/client.ts';
import {
  bookmarks,
  chapterRevisions,
  chapters,
  coauthorshipInvitations,
  coauthorships,
  comments,
  images,
  journalBookmarks,
  journalRevisions,
  journals,
  journeyCheckinDeletions,
  journeyCheckinRestorations,
  journeyCheckins,
  journeyDeletions,
  journeyRestorations,
  journeys,
  mapRevisions,
  maps,
  milestoneDeletions,
  milestoneRestorations,
  milestones,
  moderationDecisions,
  notes,
  notifications,
  pinProperties,
  pinPropertyOptions,
  pinRevisionPropertyOptions,
  pinRevisions,
  pins,
  pushRegistrations,
  reports,
  userPreferences,
  userRevisions,
  users,
  votes
} from '../db/schema.ts';
import { decryptAttribute, encryptionSecrets } from '../encryption.ts';
import { get, idsOf, send, sendIfMatch } from '../test/client.ts';
import { checkinImage, seedMe } from '../test/me.ts';
import {
  accountOf,
  chapterRevisionsOf,
  checkinImageIdsOf,
  pinNoteOf
} from '../test/records.ts';
import { alice, bob, notFound, variants } from '../test/serialized.ts';
import {
  at,
  CHAPTER_CONTENT,
  IMAGE_BASE,
  ids,
  seedWorld
} from '../test/world.ts';
import { signIn } from '../users.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedMe(env.DB);
  await signIn(database(env.DB), {
    uid: 'eve',
    name: 'Eve',
    email: 'eve@example.com',
    locale: 'ja'
  });
});

const db = () => database(env.DB);
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

async function coauthorsOf(mapId: number) {
  const rows = await db()
    .select({ userId: coauthorships.userId })
    .from(coauthorships)
    .where(eq(coauthorships.mapId, mapId));

  return rows.map((row) => row.userId);
}

describe('GET /me/profile', () => {
  it('merges the latest web push choices over the defaults', async () => {
    expect(await get('/me/profile', 'alice')).toEqual({
      status: 200,
      body: {
        ...alice,
        uid: 'alice',
        biography: 'Ramen walker',
        maps_count: 2,
        bookmarked_maps_count: 1,
        pins_count: 2,
        push_notification: {
          coauthor_invited: true,
          coauthor_joined: true,
          liked: true,
          comment: false,
          published: true
        }
      }
    });
  });
});

describe('own notes', () => {
  it('lists the own published maps, chapters in any status and pins', async () => {
    expect(await idsOf('/me/maps', 'alice')).toEqual([ids.secret, ids.ramen]);
    expect(await idsOf('/me/chapters', 'alice')).toEqual([
      ids.secretStory,
      ids.draft,
      ids.noodleStory
    ]);
    expect(await idsOf('/v2/me/pins', 'alice')).toEqual([
      ids.secretPin,
      ids.shoyu
    ]);
  });

  it('serves an own chapter with its comments count', async () => {
    expect(
      (await get(`/me/chapters/${ids.draft}`, 'alice')).body
    ).toMatchObject({
      id: ids.draft,
      status: 'draft',
      editable: true,
      comments_count: 0
    });
    expect((await get(`/me/chapters/${ids.cafeStory}`, 'alice')).status).toBe(
      404
    );
  });

  it('serves the own journal', async () => {
    expect((await get('/me/journal', 'alice')).body).toMatchObject({
      id: 1,
      editable: true
    });
    expect((await get('/me/journal', 'carol')).status).toBe(404);
  });
});

describe('GET /me/notes', () => {
  it('lists the own notes on pins the viewer may see, newest first, leaving out one on a pin they placed but may no longer see', async () => {
    const before = await idsOf('/me/notes', 'alice');
    const db = database(env.DB);
    const [hidden] = await db
      .insert(pins)
      .values({
        mapId: ids.removedMap,
        name: 'On a removed map',
        latitude: 35,
        longitude: 139,
        status: 'published',
        createdAt: at(40),
        updatedAt: at(40)
      })
      .returning({ id: pins.id });

    await db.insert(pinRevisions).values({
      pinId: hidden?.id ?? 0,
      userId: ids.alice,
      name: 'On a removed map',
      latitude: 35,
      longitude: 139,
      createdAt: at(40),
      updatedAt: at(40)
    });

    const added = await db
      .insert(notes)
      .values(
        [ids.latte, hidden?.id ?? 0].map((pinId, index) => ({
          pinId,
          userId: ids.alice,
          body: 'Alice was here',
          createdAt: at(41 + index),
          updatedAt: at(41 + index)
        }))
      )
      .returning({ id: notes.id });

    try {
      const { body } = await get('/me/notes', 'alice');

      expect(before).toHaveLength(2);
      expect(body.data.map(({ id }: { id: number }) => id)).toEqual([
        added[0]?.id,
        ...before
      ]);
      expect(body.data[0]).toMatchObject({
        body: 'Alice was here',
        author: { id: ids.alice },
        editable: true,
        pin: { id: ids.latte, name: 'Matcha Latte', map: { id: ids.cafe } }
      });
      expect(body.next_cursor).toBeNull();
    } finally {
      await db.delete(notes).where(
        inArray(
          notes.id,
          added.map(({ id }) => id)
        )
      );
      await db
        .delete(pinRevisions)
        .where(eq(pinRevisions.pinId, hidden?.id ?? 0));
      await db.delete(pins).where(eq(pins.id, hidden?.id ?? 0));
    }
  });

  it('reads the first of repeated cursors and rejects a malformed one', async () => {
    const first = await get('/me/notes', 'alice');

    expect(first.status).toBe(200);
    for (const query of ['?cursor=', '?cursor=&cursor=%25', '?other=%25']) {
      expect(await get(`/me/notes${query}`, 'alice')).toEqual(first);
    }
    for (const query of ['?cursor=%25', '?cursor=%25&cursor=']) {
      expect((await get(`/me/notes${query}`, 'alice')).status).toBe(400);
    }
  });
});

describe('bookmarks', () => {
  it('lists the bookmarked public maps and journals', async () => {
    expect(await idsOf('/me/bookmarks/maps', 'bob')).toEqual([ids.ramen]);
    expect((await get('/me/bookmarks/maps', 'alice')).body).toMatchObject([
      { id: ids.cafe, bookmarking: true, bookmarkable: true }
    ]);
    expect(await idsOf('/me/bookmarks/journals', 'bob')).toEqual([1]);
    expect(await idsOf('/me/bookmarks/journals', 'alice')).toEqual([]);
  });
});

describe('GET /me/coauthorship_invitations', () => {
  it('lists the pending invitations', async () => {
    expect(await get('/me/coauthorship_invitations', 'bob')).toEqual({
      status: 200,
      body: [
        {
          id: 1,
          map: {
            id: ids.ramen,
            name: 'Tokyo Ramen',
            description: 'About Tokyo Ramen',
            image: variants('ramen'),
            image_url: `${IMAGE_BASE}/ramen/public`
          },
          inviter: alice,
          status: 'pending',
          created_at: at(3),
          updated_at: at(3)
        }
      ]
    });
  });

  it('hides an accepted invitation to a private map it no longer coauthors', async () => {
    // Bob accepted the invitation to Secret Spots but is not its coauthor.
    expect(
      await get('/me/coauthorship_invitations?status=accepted', 'bob')
    ).toEqual({ status: 200, body: [] });
  });

  it('rejects a status it does not list', async () => {
    expect(
      (await get('/me/coauthorship_invitations?status=declined', 'bob')).status
    ).toBe(400);
  });
});

describe('journeys', () => {
  it('summarizes the own journeys', async () => {
    expect(await get('/me/journeys', 'alice')).toEqual({
      status: 200,
      body: [
        {
          id: 2,
          map_id: null,
          started_at: null,
          finished_at: null,
          milestones_count: 0,
          checkins_count: 0,
          checkin_spot_names: [],
          cover_image: null,
          chapter_id: null,
          chapter: null,
          map: null,
          created_at: at(7),
          updated_at: at(7)
        },
        {
          id: 1,
          map_id: ids.ramen,
          started_at: at(5),
          finished_at: at(6),
          milestones_count: 2,
          checkins_count: 2,
          checkin_spot_names: ['Spot 3', 'Spot 1'],
          cover_image: { id: checkinImage, ...variants('spot') },
          chapter_id: ids.noodleStory,
          chapter: {
            id: ids.noodleStory,
            title: 'Noodle Story',
            status: 'published'
          },
          map: { id: ids.ramen, name: 'Tokyo Ramen', private: false },
          created_at: at(4),
          updated_at: at(6)
        }
      ]
    });
  });

  it('serves a journey with its decrypted path', async () => {
    expect(await get('/me/journeys/1', 'alice')).toEqual({
      status: 200,
      body: {
        id: 1,
        map_id: ids.ramen,
        started_at: at(5),
        finished_at: at(6),
        milestones: [
          {
            id: 2,
            pin_id: null,
            name: 'Gone Stall',
            latitude: 35.6,
            longitude: 139.6
          },
          {
            id: 1,
            pin_id: ids.shoyu,
            name: 'Shoyu Ramen',
            latitude: 35.7,
            longitude: 139.7
          }
        ],
        checkins: [3, 1].map((id) => ({
          id,
          pin_id: null,
          spot: { name: `Spot ${id}`, latitude: 35.5, longitude: 139.5 },
          note: `Note ${id}`,
          images: id === 3 ? [{ id: checkinImage, ...variants('spot') }] : [],
          checked_in_at: id === 3 ? at(5, 5) : at(5, 10),
          origin: 'tracked',
          etag: expect.any(String)
        })),
        encoded_path: '_p~iF~ps|U',
        chapter_id: ids.noodleStory,
        map: { id: ids.ramen, name: 'Tokyo Ramen', private: false },
        created_at: at(4),
        updated_at: at(6)
      }
    });
    expect((await get('/me/journeys/1', 'bob')).status).toBe(404);
  });
});

describe('PUT /me/notifications/:id', () => {
  function read(method: string, id: number, uid: string) {
    return send(method, `/me/notifications/${id}`, uid);
  }

  async function unread(): Promise<number[]> {
    const rows = await database(env.DB)
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.read, false));

    return rows.map((row) => row.id).sort((a, b) => a - b);
  }

  async function stateOf(ids: number[]) {
    return database(env.DB)
      .select({
        id: notifications.id,
        read: notifications.read,
        updatedAt: notifications.updatedAt
      })
      .from(notifications)
      .where(inArray(notifications.id, ids))
      .orderBy(asc(notifications.id));
  }

  it('reads a notification with the earlier ones of its group, flagged or not', async () => {
    await database(env.DB)
      .update(notifications)
      .set({ read: null })
      .where(eq(notifications.id, 1));

    const { status, body } = await read('PUT', 3, 'alice');

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: 3,
      key: 'liked',
      click_action: `/pins/${ids.shoyu}`,
      notifiable: { id: ids.shoyu, type: 'pin' },
      notifier: bob,
      read: true,
      created_at: at(10, 3)
    });
    expect(body.updated_at > at(10, 3)).toBe(true);
    expect(await stateOf([1, 2, 3])).toEqual(
      [1, 2, 3].map((id) => ({ id, read: true, updatedAt: body.updated_at }))
    );
    expect(await unread()).toEqual([5, 6, 7, 8, 9, 10]);
  });

  it('reads a like on a comment, linking to the note it was left on', async () => {
    const { body } = await read('PUT', 5, 'alice');

    expect(body).toMatchObject({
      id: 5,
      click_action: `/pins/${ids.shoyu}`,
      notifiable: {
        id: ids.pinComment,
        type: 'comment',
        image_url: `${IMAGE_BASE}/shoyu/public`
      },
      read: true
    });
  });

  it('marks a notification read even when its flag was never set', async () => {
    await database(env.DB)
      .update(notifications)
      .set({ read: null })
      .where(eq(notifications.id, 6));

    expect((await read('PUT', 6, 'alice')).body).toMatchObject({
      id: 6,
      read: true
    });
  });

  it('leaves a notification that is already read as it was', async () => {
    const { body } = await read('PATCH', 4, 'alice');

    expect(body).toMatchObject({ id: 4, read: true, updated_at: at(10, 4) });
  });

  it('answers 404 for notifications the user is not shown', async () => {
    const before = await unread();
    const statuses = await Promise.all([
      read('PUT', 7, 'alice'),
      read('PUT', 8, 'alice'),
      read('PUT', 9, 'alice'),
      read('PUT', 10, 'bob')
    ]);

    expect(statuses.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    expect(await unread()).toEqual(before);
  });
});

describe('PUT /me/profile', () => {
  it('appends a revision only when the name or biography changes', async () => {
    const changed = await send(
      'PUT',
      '/me/profile',
      { sub: 'eve' },
      { name: 'Eve Online', biography: 'Wanderer' }
    );
    const unchanged = await send(
      'PATCH',
      '/me/profile',
      { sub: 'eve' },
      { name: 'Eve Online' }
    );
    const account = await accountOf('eve');

    expect(changed).toMatchObject({
      status: 200,
      body: { name: 'Eve Online', biography: 'Wanderer' }
    });
    expect(unchanged.status).toBe(200);
    expect(
      account?.revisions.map(({ name, biography }) => [name, biography])
    ).toEqual([
      ['Eve', null],
      ['Eve Online', 'Wanderer']
    ]);
    expect(account?.user.currentRevisionId).toBe(account?.revisions[1]?.id);
  });

  it('clears the avatar with an empty list and sets it from the first image id, revising the profile each time', async () => {
    const cleared = await send(
      'PUT',
      '/me/profile',
      { sub: 'alice' },
      { image_ids: [] }
    );
    const set = await send(
      'PUT',
      '/me/profile',
      { sub: 'alice' },
      { image_ids: [ids.aliceImage] }
    );
    const account = await accountOf('alice');

    expect(cleared.body).toMatchObject({ image: null, image_url: '' });
    expect(set.body.image_url).toMatch(/alice\/public$/);
    expect(
      account?.revisions.map(({ name, biography, imageId }) => [
        name,
        biography,
        imageId
      ])
    ).toEqual([
      ['Alice', 'Ramen walker', null],
      ['Alice', 'Ramen walker', ids.aliceImage]
    ]);
    expect(account?.user.currentRevisionId).toBe(account?.revisions[1]?.id);
  });

  it('leaves the profile unrevised when the same avatar is set again', async () => {
    const before = (await accountOf('alice'))?.revisions.length;

    await send(
      'PUT',
      '/me/profile',
      { sub: 'alice' },
      { image_ids: [ids.aliceImage] }
    );

    expect((await accountOf('alice'))?.revisions).toHaveLength(before ?? 0);
  });

  it('refuses a blank name', async () => {
    const { status, body } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: ' ' },
      'ja'
    );

    expect(status).toBe(422);
    expect(body.detail).toBe('名前を入力してください。');
  });

  it('refuses a name longer than 50 characters', async () => {
    const { status, body } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: 'x'.repeat(51) }
    );

    expect(status).toBe(422);
    expect(body.detail).toBe('Name is too long. (Max: 50)');
  });

  it('words the long name refusal in Japanese', async () => {
    const { body } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: 'あ'.repeat(51) },
      'ja'
    );

    expect(body.detail).toBe('名前が長すぎます。(最大: 50 文字)');
  });

  it('accepts a name of 50 characters', async () => {
    const { status } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: 'あ'.repeat(50) }
    );

    expect(status).toBe(200);
  });

  it('counts an emoji as one character of the name', async () => {
    const { status } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: '🍜'.repeat(50) }
    );

    expect(status).toBe(200);
  });

  it('refuses a name hiding a right-to-left override', async () => {
    const { status, body } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: 'Bob\u202Enimda' }
    );

    expect(status).toBe(422);
    expect(body.detail).toBe(
      'The text contains characters that cannot be used.'
    );
  });

  it('refuses a name made only of zero width spaces', async () => {
    const { status } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: '\u200B\u200B' }
    );

    expect(status).toBe(422);
  });

  it.each([
    ['zero width joiners', '\u200D\u200D'],
    ['a Hangul filler', '\u3164'],
    ['a braille blank', '\u2800']
  ])('refuses a name made only of %s as blank', async (_, name) => {
    const { status, body } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name }
    );

    expect(status).toBe(422);
    expect(body.detail).toBe('Name is required.');
  });

  it('stores the name as entered', async () => {
    const { body } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { name: ' Bob \uFA19 ' }
    );

    expect(body.name).toBe(' Bob \uFA19 ');
  });

  it('refuses an image someone else uploaded', async () => {
    const { status, body } = await send(
      'PUT',
      '/me/profile',
      { sub: 'bob' },
      { image_ids: [ids.aliceImage] },
      'ja'
    );

    expect(status).toBe(422);
    expect(body.detail).toBe('ご自身でアップロードした画像ではありません。');
  });

  it('answers 400 for image ids that are not a list of plain ids', async () => {
    for (const imageIds of ['all', [0], [-1], [''], ['0x10']]) {
      const { status } = await send(
        'PUT',
        '/me/profile',
        { sub: 'bob' },
        { image_ids: imageIds }
      );

      expect(status).toBe(400);
    }
  });
});

describe('PUT /me/journal', () => {
  it('revises the journal and answers it', async () => {
    const { status, body } = await send(
      'PUT',
      '/me/journal',
      { sub: 'eve' },
      { title: 'Field notes', description: 'Places I walked' }
    );
    const [journal] = (await accountOf('eve'))?.journals ?? [];
    const revisions = await db()
      .select()
      .from(journalRevisions)
      .where(eq(journalRevisions.journalId, journal?.id ?? 0));

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: journal?.id,
      title: 'Field notes',
      description: 'Places I walked',
      editable: true
    });
    expect(revisions).toHaveLength(2);
    expect(journal?.currentRevisionId).toBe(revisions[1]?.id);
  });

  it('answers 422 for a blank or long title', async () => {
    const blank = await send(
      'PUT',
      '/me/journal',
      { sub: 'eve' },
      { title: '' }
    );
    const long = await send(
      'PUT',
      '/me/journal',
      { sub: 'eve' },
      { title: 'x'.repeat(51) }
    );

    expect(blank.body.detail).toBe('Journal title is required.');
    expect(long.body.detail).toBe('Journal title is too long. (Max: 50)');
  });

  it('answers only the required message for a long blank title', async () => {
    const { body } = await send(
      'PUT',
      '/me/journal',
      { sub: 'eve' },
      { title: ' '.repeat(51) }
    );

    expect(body.detail).toBe('Journal title is required.');
  });

  it('keeps carriage returns in the description', async () => {
    const { body } = await send(
      'PUT',
      '/me/journal',
      { sub: 'eve' },
      { description: 'First\r\nSecond' }
    );

    expect(body.description).toBe('First\r\nSecond');
  });
});

describe('PUT /me/preferences', () => {
  it('appends a snapshot that keeps the choices it was not sent', async () => {
    await send(
      'PUT',
      '/me/preferences',
      { sub: 'bob' },
      { web_push: { liked: false } }
    );
    const { status, body } = await send(
      'PUT',
      '/me/preferences',
      { sub: 'bob' },
      { web_push: { comment: false, retired: false } }
    );
    const rows = await db()
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, ids.bob));

    expect(status).toBe(200);
    expect(body).toEqual({
      web_push: {
        coauthor_invited: true,
        coauthor_joined: true,
        liked: false,
        comment: false,
        published: true
      }
    });
    expect(rows).toHaveLength(2);
  });

  it('appends nothing when the choices stay the same and ignores other keys', async () => {
    const before = await db()
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, ids.bob));
    const { status, body } = await send(
      'PUT',
      '/me/preferences',
      { sub: 'bob' },
      { web_push: { liked: false, constructor: true } }
    );
    const after = await db()
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, ids.bob));

    expect(status).toBe(200);
    expect(Object.keys(body.web_push)).toEqual([
      'coauthor_invited',
      'coauthor_joined',
      'liked',
      'comment',
      'published'
    ]);
    expect(after).toHaveLength(before.length);
  });

  it('answers 422 for a choice that is not a boolean and 400 without choices', async () => {
    const invalid = await send(
      'PUT',
      '/me/preferences',
      { sub: 'bob' },
      { web_push: { liked: 'no' } }
    );
    const missing = await send('PUT', '/me/preferences', { sub: 'bob' }, {});

    expect(invalid.status).toBe(422);
    expect(missing.status).toBe(400);
  });

  it('ignores a choice it does not know', async () => {
    expect(
      (
        await send(
          'PUT',
          '/me/preferences',
          { sub: 'bob' },
          { web_push: { followed: true } }
        )
      ).status
    ).toBe(200);
  });
});

describe('/me/push-registrations/:fid', () => {
  const fid = 'cShared000000000000000';
  const owners = async () =>
    db()
      .select({ userId: pushRegistrations.userId })
      .from(pushRegistrations)
      .where(eq(pushRegistrations.fid, fid));

  it('registers an FID once and forgets it', async () => {
    expect(
      (await send('PUT', `/me/push-registrations/${fid}`, { sub: 'bob' }))
        .status
    ).toBe(204);
    expect(
      (await send('PUT', `/me/push-registrations/${fid}`, { sub: 'bob' }))
        .status
    ).toBe(204);
    expect(await owners()).toEqual([{ userId: ids.bob }]);

    expect(
      (await send('DELETE', `/me/push-registrations/${fid}`, { sub: 'bob' }))
        .status
    ).toBe(204);
    expect(
      (await send('DELETE', `/me/push-registrations/${fid}`, { sub: 'bob' }))
        .status
    ).toBe(204);
    expect(await owners()).toEqual([]);
  });

  it('moves an FID to the user who registers it last', async () => {
    await send('PUT', `/me/push-registrations/${fid}`, { sub: 'bob' });
    await send('PUT', `/me/push-registrations/${fid}`, { sub: 'carol' });

    expect(await owners()).toEqual([{ userId: ids.carol }]);

    await send('DELETE', `/me/push-registrations/${fid}`, { sub: 'bob' });

    expect(await owners()).toEqual([{ userId: ids.carol }]);

    await send('DELETE', `/me/push-registrations/${fid}`, { sub: 'carol' });
  });

  it.each([
    ['too short', 'c'.repeat(21)],
    ['too long', 'c'.repeat(23)],
    ['not base64url', `${'c'.repeat(21)}.`]
  ])('answers 400 for an FID that is %s', async (_, invalid) => {
    expect(
      (await send('PUT', `/me/push-registrations/${invalid}`, { sub: 'bob' }))
        .status
    ).toBe(400);
  });
});

describe('POST /me/coauthorship_invitations/:id/accept and /decline', () => {
  it('makes the invitee a coauthor once accepted', async () => {
    const [pending] = (await send('GET', '/me/coauthorship_invitations', 'bob'))
      .body;
    const accepted = await send(
      'POST',
      `/me/coauthorship_invitations/${pending.id}/accept`,
      'bob'
    );
    const again = await send(
      'POST',
      `/me/coauthorship_invitations/${pending.id}/accept`,
      'bob'
    );

    expect(accepted).toMatchObject({
      status: 200,
      body: { id: pending.id, status: 'accepted' }
    });
    const declinedAfter = await send(
      'POST',
      `/me/coauthorship_invitations/${pending.id}/decline`,
      'bob'
    );

    expect(again.status).toBe(404);
    expect(declinedAfter.status).toBe(404);
    expect(
      (await send('GET', `/me/coauthorship_invitations`, 'bob')).body
    ).toEqual([]);
    expect(
      (await send('GET', '/me/coauthorship_invitations?status=accepted', 'bob'))
        .body
    ).toContainEqual(
      expect.objectContaining({ id: pending.id, status: 'accepted' })
    );
    expect(await coauthorsOf(ids.ramen)).toEqual(
      expect.arrayContaining([ids.bob, ids.carol])
    );
  });

  it('leaves the map as it was once declined', async () => {
    const invited = await send(
      'POST',
      `/maps/${ids.cafe}/coauthorship_invitations`,
      'bob',
      { user_id: ids.alice }
    );
    const declined = await send(
      'POST',
      `/me/coauthorship_invitations/${invited.body.id}/decline`,
      'alice'
    );
    const byOther = await send(
      'POST',
      `/me/coauthorship_invitations/${invited.body.id}/accept`,
      'carol'
    );

    expect(declined.body).toMatchObject({ status: 'declined' });
    expect(byOther.status).toBe(404);
    expect(await coauthorsOf(ids.cafe)).toEqual([]);
  });
});

describe('answering an invitation to a map that is gone', () => {
  async function invite(name: string) {
    const map = await send('POST', '/maps', 'alice', {
      name,
      description: 'Soon gone'
    });
    const invited = await send(
      'POST',
      `/maps/${map.body.id}/coauthorship_invitations`,
      'alice',
      { user_id: ids.carol }
    );

    return { mapId: map.body.id as number, id: invited.body.id as number };
  }

  it('refuses to accept one to a map removed by moderation', async () => {
    const { mapId, id } = await invite('Taken down');

    await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Map',
        moderatableId: mapId,
        outcome: 'removed',
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: at(40)
      });

    expect(
      (await send('POST', `/me/coauthorship_invitations/${id}/accept`, 'carol'))
        .status
    ).toBe(404);
    expect(await coauthorsOf(mapId)).toEqual([]);
  });

  it('refuses to accept one to a deleted map but lets the invitee decline it', async () => {
    const { mapId, id } = await invite('Short-lived');

    await send('DELETE', `/maps/${mapId}`, 'alice');

    const path = `/me/coauthorship_invitations/${id}`;

    expect((await send('POST', `${path}/accept`, 'carol')).status).toBe(404);
    expect(await coauthorsOf(mapId)).toEqual([]);
    expect((await send('POST', `${path}/decline`, 'carol')).body).toMatchObject(
      { status: 'declined' }
    );
  });
});

describe('answering an unknown invitation', () => {
  it('answers 404 for an unknown invitation or answer', async () => {
    expect(
      (await send('POST', '/me/coauthorship_invitations/999/accept', 'carol'))
        .status
    ).toBe(404);
    expect(
      await send('POST', '/me/coauthorship_invitations/1/maybe', 'bob')
    ).toMatchObject({
      status: 404,
      body: {
        detail: "No route matches [POST] '/me/coauthorship_invitations/1/maybe'"
      }
    });
  });
});

describe('PUT /me/chapters/:id', () => {
  const path = `/me/chapters/${ids.noodleStory}`;
  const emptyDocument = { root: { type: 'root', version: 1, children: [] } };

  it('revises the chapter, carrying its image', async () => {
    const { status, body } = await send('PUT', path, 'alice', {
      title: 'Noodle Story Deluxe',
      content: emptyDocument
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: ids.noodleStory,
      title: 'Noodle Story Deluxe',
      status: 'published',
      content: emptyDocument,
      image_url: `${IMAGE_BASE}/story/public`,
      journey_id: 1,
      editable: true
    });
    expect((await chapterRevisionsOf(ids.noodleStory)).at(-1)).toMatchObject({
      userId: ids.alice,
      title: 'Noodle Story Deluxe',
      status: 'published',
      content: JSON.stringify(emptyDocument),
      imageIds: [ids.chapterImage]
    });
  });

  it('appends nothing when the chapter stays the same', async () => {
    const before = await chapterRevisionsOf(ids.noodleStory);

    await send('PATCH', path, 'alice', {
      title: 'Noodle Story Deluxe',
      content: { root: { children: [], version: 1, type: 'root' } },
      image_ids: [ids.chapterImage]
    });
    await send('PATCH', path, 'alice', { content: 'Hello' });

    expect(await chapterRevisionsOf(ids.noodleStory)).toHaveLength(
      before.length
    );
  });

  it('replaces the image that is sent', async () => {
    const cleared = await send('PATCH', path, 'alice', { image_ids: [] });
    const replaced = await send('PATCH', path, 'alice', {
      image_ids: [String(ids.ramenImage)]
    });

    expect(cleared.body).toMatchObject({ image: null, image_url: '' });
    expect(replaced.body).toMatchObject({
      image: variants('ramen'),
      image_url: `${IMAGE_BASE}/ramen/public`
    });
    expect(
      (await chapterRevisionsOf(ids.noodleStory))
        .slice(-2)
        .map((revision) => revision.imageIds)
    ).toEqual([[], [ids.ramenImage]]);
  });

  it('keeps the image when the image ids are null', async () => {
    const { status, body } = await send('PATCH', path, 'alice', {
      title: 'Noodle Story Kept',
      image_ids: null
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({
      title: 'Noodle Story Kept',
      image_url: `${IMAGE_BASE}/ramen/public`
    });
    expect((await chapterRevisionsOf(ids.noodleStory)).at(-1)).toMatchObject({
      title: 'Noodle Story Kept',
      imageIds: [ids.ramenImage]
    });
  });

  it('answers 422 for an unknown status, a blank title, an invalid document or images it cannot attach', async () => {
    const strangerImage = 7;

    await db()
      .insert(images)
      .values({
        id: strangerImage,
        userId: ids.bob,
        url: `${IMAGE_BASE}/stranger/public`,
        createdAt: at(1),
        updatedAt: at(1)
      });

    const before = await chapterRevisionsOf(ids.noodleStory);
    const responses = await Promise.all(
      [
        { status: 'archived', title: null },
        { content: { foo: 'bar' }, map_features: { type: 'Feature' } },
        { image_ids: [ids.ramenImage, ids.chapterImage] },
        { image_ids: [strangerImage] }
      ].map((changes) => send('PATCH', path, 'alice', changes))
    );

    expect(responses.map(({ status, body }) => [status, body.detail])).toEqual([
      [422, 'Status is not included in the list Chapter title is required.'],
      [
        422,
        'Chapter content is not a valid document. Chapter map features are not a valid GeoJSON FeatureCollection.'
      ],
      [422, 'Only one image can be attached to a chapter.'],
      [422, 'The image was not uploaded by you.']
    ]);
    expect(
      (await send('PATCH', path, 'alice', { image_ids: [999] })).status
    ).toBe(404);
    expect(await chapterRevisionsOf(ids.noodleStory)).toHaveLength(
      before.length
    );
  });

  it('publishes a draft and takes it back', async () => {
    const draftPath = `/me/chapters/${ids.draft}`;
    const published = await send('PUT', draftPath, 'alice', {
      status: 'published'
    });
    const withdrawn = await send('PUT', draftPath, 'alice', {
      status: 'draft'
    });

    expect(published.body.status).toBe('published');
    expect(withdrawn.body.status).toBe('draft');
    expect(
      (await chapterRevisionsOf(ids.draft)).map((revision) => revision.status)
    ).toEqual(['published', 'draft']);
  });

  it('refuses to publish a draft on a map the author can no longer read', async () => {
    const map = await send('POST', '/maps', 'alice', {
      name: 'Soon private',
      description: 'Open for now',
      private: false
    });
    const draft = await send('POST', `/maps/${map.body.id}/chapters`, 'bob', {
      title: 'A walk',
      content: CHAPTER_CONTENT,
      journey_id: ''
    });

    await send('PATCH', `/maps/${map.body.id}`, 'alice', { private: true });

    expect(
      await send(
        'PUT',
        `/me/chapters/${draft.body.id}`,
        'bob',
        { status: 'published' },
        'ja'
      )
    ).toEqual({
      status: 422,
      body: {
        title: 'チャプターの地図が指定されていません。',
        status: 422,
        detail: 'チャプターの地図が指定されていません。',
        type: 'tag:qoodish.com,2026:chapter_map_not_specified'
      }
    });
    expect(
      (
        await send('PUT', `/me/chapters/${draft.body.id}`, 'bob', {
          title: 'Still a draft'
        })
      ).status
    ).toBe(200);
  });

  it('discards a chapter sent with the deleted status and answers it', async () => {
    const secretPath = `/me/chapters/${ids.secretStory}`;

    await db()
      .update(chapters)
      .set({ journeyId: 2 })
      .where(eq(chapters.id, ids.secretStory));

    const { status, body } = await send('PUT', secretPath, 'alice', {
      status: 'deleted'
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: ids.secretStory,
      status: 'deleted',
      journey_id: null
    });
    expect((await chapterRevisionsOf(ids.secretStory)).at(-1)).toMatchObject({
      status: 'deleted',
      userId: ids.alice
    });
    expect((await get(secretPath, 'alice')).status).toBe(404);
    expect(
      (await send('PUT', secretPath, 'alice', { status: 'draft' })).status
    ).toBe(404);
  });

  it('accepts a change to the version it is based on and refuses it on another', async () => {
    const read = await sendIfMatch('GET', path, 'alice');
    const changed = await sendIfMatch('PATCH', path, 'alice', {
      body: { title: 'From the laptop' },
      ifMatch: read.etag
    });

    expect(changed.status).toBe(200);
    expect(changed.etag).not.toBe(read.etag);
    expect(await sendIfMatch('GET', path, 'alice')).toMatchObject({
      etag: changed.etag
    });

    const before = await chapterRevisionsOf(ids.noodleStory);

    expect(
      await sendIfMatch('PATCH', path, 'alice', {
        body: { title: 'From the phone' },
        ifMatch: read.etag
      })
    ).toMatchObject({
      status: 412,
      body: {
        title: 'Precondition Failed',
        status: 412,
        detail: 'The resource has changed since it was last read.'
      }
    });
    expect(await chapterRevisionsOf(ids.noodleStory)).toHaveLength(
      before.length
    );
  });

  it('accepts one of two concurrent changes based on the same version', async () => {
    const { etag } = await sendIfMatch('GET', path, 'alice');
    const responses = await Promise.all(
      ['Laptop', 'Phone'].map((title) =>
        sendIfMatch('PATCH', path, 'alice', { body: { title }, ifMatch: etag })
      )
    );
    const accepted = responses.find(({ status }) => status === 200);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 412]);
    expect((await get(path, 'alice')).body.title).toBe(accepted?.body.title);
  });

  it('accepts a change that names any version or the current one in a list', async () => {
    const { etag } = await sendIfMatch('PATCH', path, 'alice', {
      body: { title: 'Any version' },
      ifMatch: '*'
    });

    expect(
      await sendIfMatch('PATCH', path, 'alice', {
        body: { title: 'One of two' },
        ifMatch: `"0", ${etag}`
      })
    ).toMatchObject({ status: 200, body: { title: 'One of two' } });
  });

  it('answers 404 on a chapter of someone else', async () => {
    expect(
      (
        await send('PUT', `/me/chapters/${ids.cafeStory}`, 'alice', {
          title: 'Mine'
        })
      ).status
    ).toBe(404);
  });
});

describe('/me/chapters/:id/draft', () => {
  const rewritten = { root: { type: 'root', version: 1, children: [] } };
  let mapId: number;

  beforeAll(async () => {
    const { body } = await send('POST', '/maps', 'alice', {
      name: 'Rewritten walks',
      description: 'Walks worth a second look',
      private: false
    });

    mapId = body.id;
  });

  async function writtenChapter(): Promise<number> {
    const { body } = await send('POST', `/maps/${mapId}/chapters`, 'alice', {
      title: 'First edition',
      content: CHAPTER_CONTENT
    });

    return body.id;
  }

  function write(path: string, body: Record<string, unknown>) {
    return sendIfMatch('PUT', path, 'alice', { body, ifMatch: '*' });
  }

  async function publishedChapter(): Promise<number> {
    const chapterId = await writtenChapter();

    await write(`/me/chapters/${chapterId}`, { status: 'published' });

    return chapterId;
  }

  it('shows readers the published version until the chapter is updated', async () => {
    const chapterId = await publishedChapter();
    const path = `/me/chapters/${chapterId}`;
    const readings = async () =>
      (
        await Promise.all([
          get(`/guest/chapters/${chapterId}`),
          get(`/chapters/${chapterId}`, 'carol'),
          get(`/chapters/${chapterId}`, 'alice')
        ])
      ).map(({ body: { title, content, image_url } }) => ({
        title,
        content,
        image_url
      }));
    const published = {
      title: 'First edition',
      content: CHAPTER_CONTENT,
      image_url: ''
    };
    const updated = {
      title: 'Second edition',
      content: rewritten,
      image_url: `${IMAGE_BASE}/ramen/public`
    };
    const { updated_at: publishedAt } = (await get(path, 'alice')).body;

    expect((await get(`${path}/draft`, 'alice')).body).toMatchObject({
      ...published,
      unpublished_changes: false
    });

    const saved = await send('PUT', `${path}/draft`, 'alice', {
      title: 'Second edition',
      content: rewritten,
      image_ids: [ids.ramenImage]
    });

    expect(saved).toMatchObject({
      status: 200,
      body: { ...updated, status: 'published', unpublished_changes: true }
    });
    expect((await get(`${path}/draft`, 'alice')).body).toEqual(saved.body);
    expect(await readings()).toEqual([published, published, published]);
    expect((await get(path, 'alice')).body.updated_at).toBe(publishedAt);

    await write(path, { status: 'published' });

    expect(await readings()).toEqual([updated, updated, updated]);
    expect((await get(`${path}/draft`, 'alice')).body).toMatchObject({
      ...updated,
      unpublished_changes: false
    });
  });

  it('adds a version when it is published or ten minutes after the last one', async () => {
    const chapterId = await writtenChapter();
    const path = `/me/chapters/${chapterId}`;
    const saveDraft = (changes: Record<string, unknown>) =>
      send('PATCH', `${path}/draft`, 'alice', changes);
    const versions = async () =>
      (await chapterRevisionsOf(chapterId)).map(
        ({ title, status, imageIds }) => [title, status, imageIds]
      );
    const tenMinutesLater = () =>
      db()
        .update(chapterRevisions)
        .set({ createdAt: timestampAgo(10 * 60 * 1000) })
        .where(eq(chapterRevisions.chapterId, chapterId));

    await saveDraft({ title: 'Draft 1', image_ids: [ids.ramenImage] });
    await saveDraft({ title: 'Draft 2' });

    expect(await versions()).toEqual([['Draft 2', 'draft', [ids.ramenImage]]]);

    await tenMinutesLater();
    await saveDraft({ title: 'Draft 2' });
    await saveDraft({ title: 'Draft 3' });
    await write(path, { status: 'published' });
    await saveDraft({ title: 'Draft 4' });
    await tenMinutesLater();
    await saveDraft({ title: 'Draft 5' });

    expect(await versions()).toEqual([
      ['Draft 2', 'draft', [ids.ramenImage]],
      ['Draft 3', 'draft', [ids.ramenImage]],
      ['Draft 3', 'published', [ids.ramenImage]],
      ['Draft 4', 'draft', [ids.ramenImage]],
      ['Draft 5', 'draft', [ids.ramenImage]]
    ]);
  });

  it('keeps the version whose photo is taken out', async () => {
    const chapterId = await writtenChapter();
    const saveDraft = (changes: Record<string, unknown>) =>
      send('PATCH', `/me/chapters/${chapterId}/draft`, 'alice', changes);
    const withPhoto = {
      root: {
        type: 'root',
        version: 1,
        children: [
          { type: 'image', version: 1, url: `${IMAGE_BASE}/ramen/public` }
        ]
      }
    };

    await saveDraft({ title: 'Cover', image_ids: [ids.chapterImage] });
    await saveDraft({ title: 'No cover', image_ids: [] });
    await saveDraft({ title: 'Photo', content: withPhoto });
    await saveDraft({ title: 'Photo kept' });
    await saveDraft({ title: 'No photo', content: rewritten });
    await saveDraft({ title: 'Still no photo' });

    expect(
      (await chapterRevisionsOf(chapterId)).map(({ title }) => title)
    ).toEqual(['Cover', 'Photo kept', 'Still no photo']);
  });

  it('has no unpublished changes once it reads as the chapter again', async () => {
    const chapterId = await publishedChapter();
    const path = `/me/chapters/${chapterId}`;
    const { updated_at: publishedAt } = (await get(path, 'alice')).body;

    await send('PUT', `${path}/draft`, 'alice', { title: 'First edition!' });

    expect(
      (await send('PUT', `${path}/draft`, 'alice', { title: 'First edition' }))
        .body
    ).toMatchObject({ title: 'First edition', unpublished_changes: false });

    expect((await write(path, { status: 'published' })).body).toMatchObject({
      updated_at: publishedAt
    });
  });

  it('ends when the chapter is published as it was', async () => {
    const path = `/me/chapters/${await publishedChapter()}`;

    await send('PUT', `${path}/draft`, 'alice', { title: 'Second edition' });
    await write(path, { title: 'First edition', status: 'published' });

    expect((await get(`${path}/draft`, 'alice')).body).toMatchObject({
      title: 'First edition',
      unpublished_changes: false
    });
  });

  it('refuses a change to the chapter from a client that does not know of the draft', async () => {
    const path = `/me/chapters/${await publishedChapter()}`;
    const changeCover = () =>
      send('PUT', path, 'alice', { image_ids: [ids.ramenImage] });
    const autosave = () =>
      send('PUT', path, 'alice', { title: 'Old tab', status: 'published' });

    expect((await changeCover()).status).toBe(200);
    expect((await autosave()).status).toBe(200);

    await send('PUT', `${path}/draft`, 'alice', { title: 'Second edition' });

    const { etag } = await sendIfMatch('GET', path, 'alice');

    expect((await changeCover()).status).toBe(409);
    expect((await autosave()).status).toBe(409);
    expect((await write(path, { title: 'No status' })).status).toBe(409);
    expect(
      await sendIfMatch('PUT', path, 'alice', {
        body: { title: 'Read without the draft', status: 'published' },
        ifMatch: etag
      })
    ).toMatchObject({ status: 412 });

    await write(path, { status: 'published' });

    expect((await changeCover()).status).toBe(200);
    expect((await get(path, 'alice')).body.title).toBe('Second edition');
  });

  it('refuses to save over or publish a draft written since it was read', async () => {
    const path = `/me/chapters/${await publishedChapter()}`;
    const read = await sendIfMatch('GET', `${path}/draft`, 'alice');
    const saved = await sendIfMatch('PUT', `${path}/draft`, 'alice', {
      body: { title: 'From the laptop' },
      ifMatch: read.etag
    });

    expect(saved.status).toBe(200);
    expect(saved.etag).not.toBe(read.etag);
    expect((await sendIfMatch('GET', `${path}/draft`, 'alice')).etag).toBe(
      saved.etag
    );
    expect(
      await sendIfMatch('PUT', `${path}/draft`, 'alice', {
        body: { title: 'From the phone' },
        ifMatch: read.etag
      })
    ).toMatchObject({ status: 412 });
    expect(
      await sendIfMatch('PUT', path, 'alice', {
        body: { status: 'published' },
        ifMatch: read.etag
      })
    ).toMatchObject({ status: 412 });
    expect(
      await sendIfMatch('PUT', path, 'alice', {
        body: { status: 'published' },
        ifMatch: saved.etag
      })
    ).toMatchObject({ status: 200, body: { title: 'From the laptop' } });
  });

  it('becomes the chapter when it is reverted to a draft', async () => {
    const path = `/me/chapters/${await publishedChapter()}`;

    await send('PUT', `${path}/draft`, 'alice', { title: 'Second edition' });

    expect((await write(path, { status: 'draft' })).body).toMatchObject({
      title: 'Second edition',
      status: 'draft'
    });
    expect((await get(`${path}/draft`, 'alice')).body).toMatchObject({
      title: 'Second edition',
      status: 'draft',
      unpublished_changes: false
    });
  });

  it('keeps the version that reverted it to a draft', async () => {
    const chapterId = await publishedChapter();
    const path = `/me/chapters/${chapterId}`;
    const saveDraft = (title: string) =>
      send('PUT', `${path}/draft`, 'alice', { title });

    await saveDraft('Second edition');
    await write(path, { title: 'Third edition', status: 'draft' });
    await saveDraft('Fourth edition');
    await saveDraft('Fifth edition');

    expect(
      (await chapterRevisionsOf(chapterId)).map(({ title, status }) => [
        title,
        status
      ])
    ).toEqual([
      ['First edition', 'draft'],
      ['First edition', 'published'],
      ['Second edition', 'draft'],
      ['Third edition', 'draft'],
      ['Fifth edition', 'draft']
    ]);
  });

  it('is published although the map was deleted', async () => {
    const map = await send('POST', '/maps', 'alice', {
      name: 'Forgotten walks',
      description: 'Here for now',
      private: false
    });
    const chapter = await send(
      'POST',
      `/maps/${map.body.id}/chapters`,
      'alice',
      { title: 'First edition', content: CHAPTER_CONTENT }
    );
    const path = `/me/chapters/${chapter.body.id}`;

    await write(path, { status: 'published' });
    await send('DELETE', `/maps/${map.body.id}`, 'alice');
    await send('PUT', `${path}/draft`, 'alice', { title: 'Second edition' });

    expect(await write(path, { status: 'published' })).toMatchObject({
      status: 200,
      body: { title: 'Second edition' }
    });
  });

  it.each([
    ['DELETE', (path: string) => send('DELETE', path, 'alice')],
    [
      'the deleted status, whatever else is sent with it',
      (path: string) =>
        write(path, { title: 'Third edition', status: 'deleted' })
    ]
  ])(
    'comes back with a chapter deleted by %s and restored',
    async (_, discard) => {
      const path = `/me/chapters/${await publishedChapter()}`;

      await send('PUT', `${path}/draft`, 'alice', { title: 'Second edition' });
      await discard(path);

      expect(await send('POST', `${path}/restore`, 'alice')).toMatchObject({
        status: 200,
        body: { title: 'First edition', status: 'published' }
      });
      expect((await get(`${path}/draft`, 'alice')).body).toMatchObject({
        title: 'Second edition',
        unpublished_changes: true
      });
    }
  );

  it('is read and saved by the author only, under the rules of a chapter', async () => {
    const path = `/me/chapters/${await publishedChapter()}/draft`;

    expect((await get(path, 'carol')).status).toBe(404);
    expect((await send('PUT', path, 'carol', { title: 'Mine' })).status).toBe(
      404
    );
    expect((await send('PUT', path, 'alice', { title: '' })).status).toBe(422);
  });
});

describe('/me/chapters/:id/revisions', () => {
  let mapId: number;

  beforeAll(async () => {
    const { body } = await send('POST', '/maps', 'alice', {
      name: 'Revised walks',
      description: 'Walks written more than once',
      private: false
    });

    mapId = body.id;
  });

  async function writtenChapter(): Promise<string> {
    const { body } = await send('POST', `/maps/${mapId}/chapters`, 'alice', {
      title: 'First',
      content: CHAPTER_CONTENT
    });

    return `/me/chapters/${body.id}`;
  }

  function saveDraft(path: string, changes: Record<string, unknown>) {
    return send('PUT', `${path}/draft`, 'alice', changes);
  }

  function changeStatus(path: string, status: string) {
    return sendIfMatch('PUT', path, 'alice', {
      body: { status },
      ifMatch: '*'
    });
  }

  async function versionsOf(path: string) {
    const { body } = await get(`${path}/revisions`, 'alice');

    return Promise.all(
      (body as { id: number; published: boolean }[]).map(
        async ({ id, published }) => {
          const { body: version } = await get(
            `${path}/revisions/${id}`,
            'alice'
          );

          return [version.title, version.image_url !== '', published];
        }
      )
    );
  }

  it('lists the versions that changed something, newest first', async () => {
    const path = await writtenChapter();

    await changeStatus(path, 'published');
    await saveDraft(path, { title: 'Second' });
    await saveDraft(path, { image_ids: [ids.ramenImage] });
    await changeStatus(path, 'published');
    await changeStatus(path, 'draft');
    await saveDraft(path, { image_ids: [] });

    expect(await versionsOf(path)).toEqual([
      ['Second', false, false],
      ['Second', true, true],
      ['First', false, true]
    ]);
  });

  it('leaves out what deleting and restoring the chapter wrote', async () => {
    const path = await writtenChapter();

    await changeStatus(path, 'published');
    await saveDraft(path, { title: 'Second' });
    await send('DELETE', path, 'alice');
    await send('POST', `${path}/restore`, 'alice');

    expect(await versionsOf(path)).toEqual([
      ['Second', false, false],
      ['First', false, true]
    ]);
  });

  it('lists the versions of a chapter as long as one can be', async () => {
    const path = await writtenChapter();
    const longest = {
      root: { type: 'root', version: 1, children: ['a'.repeat(1_048_000)] }
    };

    expect((await saveDraft(path, { content: longest })).status).toBe(200);
    expect((await changeStatus(path, 'published')).status).toBe(200);
    expect(await versionsOf(path)).toEqual([['First', false, true]]);
  });

  it('restores a version as the draft and keeps the one it replaces', async () => {
    const path = await writtenChapter();

    await saveDraft(path, { image_ids: [ids.ramenImage] });
    await changeStatus(path, 'published');
    await saveDraft(path, { title: 'Second', image_ids: [] });

    const { body: versions } = await get(`${path}/revisions`, 'alice');
    const restore = (ifMatch: string) =>
      sendIfMatch(
        'POST',
        `${path}/revisions/${versions.at(-1).id}/restore`,
        'alice',
        { ifMatch }
      );
    const { etag } = await sendIfMatch('GET', `${path}/draft`, 'alice');

    expect((await restore('"0"')).status).toBe(412);

    const restored = await restore(etag);

    expect(restored).toMatchObject({
      status: 200,
      body: {
        title: 'First',
        image_url: `${IMAGE_BASE}/ramen/public`,
        status: 'published',
        unpublished_changes: false
      }
    });
    expect((await sendIfMatch('GET', `${path}/draft`, 'alice')).etag).toBe(
      restored.etag
    );
    expect(await versionsOf(path)).toEqual([
      ['First', true, false],
      ['Second', false, false],
      ['First', true, true]
    ]);
  });

  it('restores a version of a chapter that is a draft', async () => {
    const path = await writtenChapter();

    await saveDraft(path, { image_ids: [ids.ramenImage] });
    await changeStatus(path, 'published');
    await changeStatus(path, 'draft');
    await saveDraft(path, { title: 'Second', image_ids: [] });

    const { body: versions } = await get(`${path}/revisions`, 'alice');

    expect(
      await send(
        'POST',
        `${path}/revisions/${versions.at(-1).id}/restore`,
        'alice'
      )
    ).toMatchObject({
      status: 200,
      body: { title: 'First', status: 'draft', unpublished_changes: false }
    });
    expect((await get(path, 'alice')).body).toMatchObject({
      title: 'First',
      image_url: `${IMAGE_BASE}/ramen/public`,
      status: 'draft'
    });
    expect(await versionsOf(path)).toEqual([
      ['First', true, false],
      ['Second', false, false],
      ['First', true, true]
    ]);
  });

  it('answers the author only, and only the versions of the chapter', async () => {
    const path = await writtenChapter();
    const other = await writtenChapter();
    const { body: versions } = await get(`${other}/revisions`, 'alice');
    const versionPath = `/revisions/${versions[0].id}`;

    expect((await get(`${path}/revisions`, 'carol')).status).toBe(404);
    expect((await get(`${other}${versionPath}`, 'carol')).status).toBe(404);
    expect((await get(`${path}${versionPath}`, 'alice')).status).toBe(404);
    expect(
      (await send('POST', `${path}${versionPath}/restore`, 'alice')).status
    ).toBe(404);
  });
});

describe('DELETE /me/chapters/:id', () => {
  it('discards the chapter as a revision, once, and releases its journey', async () => {
    const path = `/me/chapters/${ids.noodleStory}`;

    const { etag } = await sendIfMatch('GET', path, 'alice');
    const deletedIfMatch = async (ifMatch: string) =>
      (await sendIfMatch('DELETE', path, 'alice', { ifMatch })).status;

    expect((await send('DELETE', path, 'carol')).status).toBe(404);
    expect(await deletedIfMatch('"0"')).toBe(412);
    expect(await deletedIfMatch(etag)).toBe(204);
    expect((await send('DELETE', path, 'alice')).status).toBe(404);
    expect((await get(path, 'alice')).status).toBe(404);

    const [chapter] = await db()
      .select()
      .from(chapters)
      .where(eq(chapters.id, ids.noodleStory));

    expect(chapter).toMatchObject({ status: 'deleted', journeyId: 1 });
    expect((await chapterRevisionsOf(ids.noodleStory)).at(-1)).toMatchObject({
      status: 'deleted',
      userId: ids.alice,
      imageIds: [ids.ramenImage]
    });

    const again = await send('POST', `/maps/${ids.ramen}/chapters`, 'alice', {
      title: 'Noodle Story Again',
      content: CHAPTER_CONTENT,
      journey_id: 1
    });

    expect(again).toMatchObject({ status: 200, body: { journey_id: 1 } });
    expect(
      await send('POST', `${path}/restore`, 'alice', undefined, 'ja')
    ).toMatchObject({ status: 409 });
    expect(
      (await send('DELETE', `/me/chapters/${again.body.id}`, 'alice')).status
    ).toBe(204);
  });
});

describe('POST /me/chapters/:id/restore', () => {
  it('brings a deleted chapter back to its status and journey, for its author only', async () => {
    const path = `/me/chapters/${ids.noodleStory}`;

    expect((await send('POST', `${path}/restore`, 'carol')).status).toBe(404);

    const restored = await send('POST', `${path}/restore`, 'alice');

    expect(restored).toMatchObject({
      status: 200,
      body: { id: ids.noodleStory, status: 'published', journey_id: 1 }
    });
    expect((await chapterRevisionsOf(ids.noodleStory)).at(-1)).toMatchObject({
      status: 'published',
      userId: ids.alice,
      imageIds: [ids.ramenImage]
    });
    expect((await send('POST', `${path}/restore`, 'alice')).status).toBe(404);
  });

  it('keeps a draft a draft', async () => {
    const created = await send('POST', `/maps/${ids.ramen}/chapters`, 'alice', {
      title: 'Draft to restore',
      content: CHAPTER_CONTENT
    });
    const path = `/me/chapters/${created.body.id}`;

    await send('DELETE', path, 'alice');

    expect(await send('POST', `${path}/restore`, 'alice')).toMatchObject({
      status: 200,
      body: { status: 'draft' }
    });
  });

  it('stops restoring a chapter 30 days after it was deleted', async () => {
    const created = await send('POST', `/maps/${ids.ramen}/chapters`, 'alice', {
      title: 'Deleted long ago',
      content: CHAPTER_CONTENT
    });
    const path = `/me/chapters/${created.body.id}`;

    expect((await send('DELETE', path, 'alice')).status).toBe(204);
    await db()
      .update(chapterRevisions)
      .set({ createdAt: timestampAgo(30 * 24 * 60 * 60 * 1000 + 60 * 1000) })
      .where(
        and(
          eq(chapterRevisions.chapterId, created.body.id),
          eq(chapterRevisions.status, 'deleted')
        )
      );

    expect((await send('POST', `${path}/restore`, 'alice')).status).toBe(404);
  });
});

describe('journey writes', () => {
  const secrets = encryptionSecrets(env);
  const feedPin = (index: number) => ids.feedPins + index;
  const invalid = (detail: string, key: string) => ({
    status: 422,
    body: {
      title: detail,
      status: 422,
      type: `tag:qoodish.com,2026:${key}`,
      detail
    }
  });
  const conflict = (detail: string, key: string) => ({
    status: 409,
    body: {
      title: detail,
      status: 409,
      type: `tag:qoodish.com,2026:${key}`,
      detail
    }
  });

  async function newJourney(uid: string, mapId: number): Promise<number> {
    const { status, body } = await send('POST', `/maps/${mapId}/journeys`, uid);

    expect(status).toBe(200);
    return body.id;
  }

  async function journeyRow(journeyId: number) {
    const [row] = await db()
      .select()
      .from(journeys)
      .where(eq(journeys.id, journeyId));

    return row;
  }

  async function checkinRow(checkinId: number) {
    const [row] = await db()
      .select()
      .from(journeyCheckins)
      .where(eq(journeyCheckins.id, checkinId));

    return row;
  }

  async function milestonesOf(journeyId: number) {
    return db()
      .select({ pinId: milestones.pinId, position: milestones.position })
      .from(milestones)
      .where(
        and(
          eq(milestones.journeyId, journeyId),
          notExists(
            db()
              .select({ id: milestoneDeletions.id })
              .from(milestoneDeletions)
              .where(
                and(
                  eq(milestoneDeletions.milestoneId, milestones.id),
                  notExists(
                    db()
                      .select({ id: milestoneRestorations.id })
                      .from(milestoneRestorations)
                      .where(
                        eq(
                          milestoneRestorations.milestoneDeletionId,
                          milestoneDeletions.id
                        )
                      )
                  )
                )
              )
          )
        )
      )
      .orderBy(asc(milestones.position));
  }

  let cafeJourney: number;
  let ramenJourney: number;
  let feedCheckin: number;
  let retroactiveCheckin: number;
  let bobImage: number;

  it('starts an unfinished journey of the own once', async () => {
    cafeJourney = await newJourney('alice', ids.cafe);
    const path = `/me/journeys/${cafeJourney}/start`;

    expect(await send('POST', path, 'bob')).toEqual({
      status: 404,
      body: notFound
    });

    const { status, body } = await send('POST', path, 'alice');

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: cafeJourney,
      map_id: ids.cafe,
      started_at: expect.any(String),
      finished_at: null,
      milestones: [],
      checkins: [],
      encoded_path: null
    });
    expect(body.updated_at).toBe(body.started_at);
    expect(await send('POST', path, 'alice')).toEqual({
      status: 409,
      body: {
        title: 'The journey has already started.',
        status: 409,
        detail: 'The journey has already started.',
        type: 'tag:qoodish.com,2026:journey_already_started'
      }
    });
    expect((await send('POST', '/me/journeys/1/start', 'alice')).status).toBe(
      404
    );
  });

  it('finishes a started journey, encrypting its path as Active Record Encryption does', async () => {
    ramenJourney = await newJourney('alice', ids.ramen);
    const finish = `/me/journeys/${ramenJourney}/finish`;
    const path = 'a~l~Fjk~uOwHJy@P';

    expect(await send('POST', finish, 'alice', { encoded_path: path })).toEqual(
      {
        status: 409,
        body: {
          title: 'The journey has not started yet.',
          status: 409,
          detail: 'The journey has not started yet.',
          type: 'tag:qoodish.com,2026:journey_not_started'
        }
      }
    );
    await send('POST', `/me/journeys/${ramenJourney}/start`, 'alice');

    const { status, body } = await send('POST', finish, 'alice', {
      encoded_path: path
    });
    const stored = (await journeyRow(ramenJourney))?.encodedPath ?? '';
    const message = JSON.parse(stored);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      finished_at: expect.any(String),
      encoded_path: path
    });
    expect(Object.keys(message)).toEqual(['p', 'h']);
    expect(Object.keys(message.h)).toEqual(['iv', 'at']);
    expect(await decryptAttribute(stored, secrets)).toBe(path);
    expect(
      (await get(`/me/journeys/${ramenJourney}`, 'alice')).body.encoded_path
    ).toBe(path);
    expect((await send('POST', finish, 'alice')).status).toBe(404);
  });

  it('finishes without a path, and compresses a long one', async () => {
    const bobJourney = await newJourney('bob', ids.cafe);
    const finish = `/me/journeys/${bobJourney}/finish`;
    const path = '_p~iF~ps|U'.repeat(30);

    await send('POST', `/me/journeys/${bobJourney}/start`, 'bob');

    expect(
      await send('POST', finish, 'bob', { encoded_path: 'a'.repeat(1_000_001) })
    ).toEqual(
      invalid('The journey path is too large.', 'journey_encoded_path_exceed')
    );
    expect(
      (await send('POST', finish, 'bob', { encoded_path: path })).body
        .encoded_path
    ).toBe(path);
    expect(
      JSON.parse((await journeyRow(bobJourney))?.encodedPath ?? '').h.c
    ).toBe(true);

    const finished = await send(
      'POST',
      `/me/journeys/${cafeJourney}/finish`,
      'alice'
    );

    expect(finished).toMatchObject({
      status: 200,
      body: { finished_at: expect.any(String), encoded_path: null }
    });
    expect((await journeyRow(cafeJourney))?.encodedPath).toBeNull();
  });

  it('saves the path of a journey in progress, which finishing keeps', async () => {
    const journeyId = await newJourney('alice', ids.cafe);
    const path = 'a~l~Fjk~uOwHJy@P';
    const save = (body: unknown, uid = 'alice') =>
      send('PUT', `/me/journeys/${journeyId}/path`, uid, body);

    expect(await save({ encoded_path: path })).toEqual(
      conflict('The journey has not started yet.', 'journey_not_started')
    );
    await send('POST', `/me/journeys/${journeyId}/start`, 'alice');

    expect((await save({ encoded_path: path }, 'bob')).status).toBe(404);
    expect(await save({ encoded_path: 'a'.repeat(1_000_001) })).toEqual(
      invalid('The journey path is too large.', 'journey_encoded_path_exceed')
    );
    expect(await save({ encoded_path: path, recorded_at: 'soon' })).toEqual(
      invalid(
        'The time the path was recorded is not valid.',
        'journey_path_time_invalid'
      )
    );
    expect((await save({ encoded_path: path })).status).toBe(204);
    expect(
      await decryptAttribute(
        (await journeyRow(journeyId))?.encodedPath ?? '',
        secrets
      )
    ).toBe(path);

    const before = (await journeyRow(journeyId))?.updatedAt;

    expect((await save({ encoded_path: 'a~l~F' })).status).toBe(204);
    expect(
      await decryptAttribute(
        (await journeyRow(journeyId))?.encodedPath ?? '',
        secrets
      )
    ).toBe(path);
    expect((await journeyRow(journeyId))?.updatedAt).toBe(before);

    expect((await save({ encoded_path: '_p~iF~ps|U_ulLnnqC' })).status).toBe(
      204
    );
    expect(
      await decryptAttribute(
        (await journeyRow(journeyId))?.encodedPath ?? '',
        secrets
      )
    ).toBe(path);

    const recorded = await get(`/me/journeys/${journeyId}`, 'alice');

    expect(recorded.body).toMatchObject({
      finished_at: null,
      encoded_path: path
    });
    expect(recorded.body.updated_at >= recorded.body.started_at).toBe(true);

    const finished = await send(
      'POST',
      `/me/journeys/${journeyId}/finish`,
      'alice',
      { encoded_path: 'a~l~F' }
    );

    expect(finished.body).toMatchObject({
      finished_at: expect.any(String),
      encoded_path: path
    });
    expect((await save({ encoded_path: path })).status).toBe(404);
  });

  it('dates a late path copy by when it was recorded, never later than now', async () => {
    const journeyId = await newJourney('alice', ids.cafe);
    const started = await send(
      'POST',
      `/me/journeys/${journeyId}/start`,
      'alice'
    );
    const recordedAt = new Date(
      Date.parse(started.body.started_at) + 1
    ).toISOString();
    const save = (body: unknown) =>
      send('PUT', `/me/journeys/${journeyId}/path`, 'alice', body);

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(
      (await save({ encoded_path: 'a~l~F', recorded_at: recordedAt })).status
    ).toBe(204);
    expect(
      Date.parse(
        (await get(`/me/journeys/${journeyId}`, 'alice')).body.updated_at
      )
    ).toBe(Date.parse(recordedAt));

    expect(
      (
        await save({
          encoded_path: 'a~l~Fjk~uO',
          recorded_at: '2999-01-01T00:00:00Z'
        })
      ).status
    ).toBe(204);
    expect(
      Date.parse(
        (await get(`/me/journeys/${journeyId}`, 'alice')).body.updated_at
      )
    ).toBeLessThanOrEqual(Date.now());

    await send('POST', `/me/journeys/${journeyId}/finish`, 'alice', {});
  });

  it('adds milestones to an unfinished journey in order', async () => {
    cafeJourney = await newJourney('alice', ids.cafe);
    const add = (pinId: unknown, uid = 'alice', journeyId = cafeJourney) =>
      send('POST', `/me/journeys/${journeyId}/milestones`, uid, {
        pin_id: pinId
      });

    const first = await add(feedPin(0));

    expect(first).toEqual({
      status: 200,
      body: {
        id: expect.any(Number),
        pin_id: feedPin(0),
        name: 'Feed 0',
        latitude: 35.7,
        longitude: 139.7
      }
    });
    expect((await add(String(feedPin(1)))).status).toBe(200);
    const milestonePath = (id: number) =>
      `/me/journeys/${cafeJourney}/milestones/${id}`;
    const remove = async (id: number, uid = 'alice') =>
      (await send('DELETE', milestonePath(id), uid)).status;
    const restore = (id: number, uid = 'alice') =>
      send('POST', `${milestonePath(id)}/restore`, uid);

    expect(await remove(first.body.id)).toBe(204);
    expect(await remove(first.body.id)).toBe(404);
    expect((await restore(first.body.id, 'bob')).status).toBe(404);
    expect(await restore(first.body.id)).toEqual(first);
    expect((await restore(first.body.id)).status).toBe(404);
    expect(await milestonesOf(cafeJourney)).toEqual([
      { pinId: feedPin(0), position: 1 },
      { pinId: feedPin(1), position: 2 }
    ]);
    expect(await remove(first.body.id)).toBe(204);

    const second = await add(feedPin(2));

    expect(second.status).toBe(200);
    expect(await milestonesOf(cafeJourney)).toEqual([
      { pinId: feedPin(1), position: 2 },
      { pinId: feedPin(2), position: 3 }
    ]);
    expect(
      (await get(`/me/journeys/${cafeJourney}`, 'alice')).body.milestones.map(
        (milestone: { pin_id: number }) => milestone.pin_id
      )
    ).toEqual([feedPin(1), feedPin(2)]);
    expect(
      (await get('/me/journeys', 'alice')).body.find(
        ({ id }: { id: number }) => id === cafeJourney
      )
    ).toMatchObject({ milestones_count: 2 });

    expect(await remove(second.body.id)).toBe(204);

    const readded = await add(feedPin(2));

    expect(readded).toEqual(second);
    expect((await restore(second.body.id)).status).toBe(404);
    expect(await milestonesOf(cafeJourney)).toEqual([
      { pinId: feedPin(1), position: 2 },
      { pinId: feedPin(2), position: 4 }
    ]);
  });

  it('rejects a milestone that is duplicated, off the map or out of reach', async () => {
    const add = (body: unknown, uid = 'alice', journeyId = cafeJourney) =>
      send('POST', `/me/journeys/${journeyId}/milestones`, uid, body);

    expect(await add({ pin_id: feedPin(1) })).toEqual(
      conflict(
        'The pin is already added as a milestone.',
        'duplicate_milestone'
      )
    );
    expect(await add({ pin_id: ids.secretPin })).toEqual(
      invalid(
        'The pin does not belong to the map of the journey.',
        'pin_not_on_journey_map'
      )
    );
    expect((await add({ pin_id: ids.deletedPin })).status).toBe(404);
    expect((await add({})).status).toBe(404);
    expect((await add({ pin_id: feedPin(3) }, 'bob')).status).toBe(404);
    expect((await add({ pin_id: feedPin(3) }, 'alice', 1)).status).toBe(404);
    expect(
      (await send('DELETE', '/me/journeys/1/milestones/1', 'alice')).status
    ).toBe(404);
    expect(await milestonesOf(cafeJourney)).toHaveLength(2);
  });

  it('answers 409 to the loser of two concurrent milestones at one pin', async () => {
    const responses = await Promise.all(
      [0, 1].map(() =>
        send('POST', `/me/journeys/${cafeJourney}/milestones`, 'alice', {
          pin_id: feedPin(5)
        })
      )
    );
    const added = responses.find((response) => response.status === 200);

    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409
    ]);
    expect(responses.find((response) => response.status === 409)).toEqual(
      conflict(
        'The pin is already added as a milestone.',
        'duplicate_milestone'
      )
    );
    expect(
      (
        await send(
          'DELETE',
          `/me/journeys/${cafeJourney}/milestones/${added?.body.id}`,
          'alice'
        )
      ).status
    ).toBe(204);
  });

  it('records a checkin with its images and no revision', async () => {
    const checkIn = (body: unknown, uid = 'alice') =>
      send('POST', `/me/journeys/${cafeJourney}/checkins`, uid, body);

    expect(await checkIn({ pin_id: feedPin(0) })).toEqual(
      conflict('The journey has not started yet.', 'journey_not_started')
    );
    await send('POST', `/me/journeys/${cafeJourney}/start`, 'alice');

    const { status, body } = await checkIn({
      pin_id: feedPin(0),
      note: 'First\r\nvisit',
      image_ids: [checkinImage, checkinImage]
    });

    feedCheckin = body.id;
    expect(status).toBe(200);
    expect(body).toEqual({
      id: expect.any(Number),
      pin_id: feedPin(0),
      spot: { name: 'Feed 0', latitude: 35.7, longitude: 139.7 },
      note: 'First\nvisit',
      images: [{ id: checkinImage, ...variants('spot') }],
      checked_in_at: expect.any(String),
      origin: 'tracked',
      etag: expect.any(String)
    });

    expect(await checkinRow(feedCheckin)).toMatchObject({
      note: 'First\nvisit',
      checkedInAt: body.checked_in_at
    });
    expect(await checkinImageIdsOf(feedCheckin)).toEqual([checkinImage]);
  });

  it('records a checkin sent again with its request key only once', async () => {
    const checkIn = (body: unknown) =>
      send('POST', `/me/journeys/${cafeJourney}/checkins`, 'alice', body);
    const requestKey = crypto.randomUUID();
    const count = () =>
      db().$count(journeyCheckins, eq(journeyCheckins.requestKey, requestKey));

    expect(
      await checkIn({ pin_id: feedPin(1), request_key: 'not-a-uuid' })
    ).toEqual(
      invalid(
        'The checkin request key is not a valid UUID.',
        'checkin_request_key_invalid'
      )
    );

    const responses = await Promise.all(
      [0, 1, 2].map(() =>
        checkIn({ pin_id: feedPin(1), request_key: requestKey })
      )
    );
    const retried = await checkIn({
      pin_id: feedPin(1),
      request_key: requestKey
    });
    const ids = new Set(
      [...responses, retried].map((response) => response.body.id)
    );

    expect([...responses, retried].map((response) => response.status)).toEqual([
      200, 200, 200, 200
    ]);
    expect(ids.size).toBe(1);
    expect(await count()).toBe(1);
    expect(
      await checkIn({ pin_id: feedPin(2), request_key: requestKey })
    ).toEqual(
      invalid(
        'The checkin request key has already been used for another place.',
        'checkin_request_key_reused'
      )
    );

    const [decision] = await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Pin',
        moderatableId: feedPin(1),
        outcome: 'removed',
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: at(40)
      })
      .returning({ id: moderationDecisions.id });

    try {
      const resent = await checkIn({
        pin_id: feedPin(1),
        request_key: requestKey
      });

      expect(resent.status).toBe(200);
      expect(ids.has(resent.body.id)).toBe(true);
    } finally {
      await db()
        .delete(moderationDecisions)
        .where(eq(moderationDecisions.id, decision?.id ?? 0));
    }

    expect(await count()).toBe(1);

    const another = await checkIn({
      pin_id: feedPin(1),
      request_key: crypto.randomUUID()
    });

    expect(another.status).toBe(200);
    expect(ids.has(another.body.id)).toBe(false);

    for (const id of [...ids, another.body.id]) {
      expect(
        (
          await send(
            'DELETE',
            `/me/journeys/${cafeJourney}/checkins/${id}`,
            'alice'
          )
        ).status
      ).toBe(204);
    }
  });

  it('rejects a checkin that breaks a rule of the previous API', async () => {
    const checkIn = (body: unknown, uid = 'alice') =>
      send('POST', `/me/journeys/${cafeJourney}/checkins`, uid, body);
    const [inserted] = await db()
      .insert(images)
      .values({
        userId: ids.bob,
        url: `${IMAGE_BASE}/bob-spot/public`,
        createdAt: at(1),
        updatedAt: at(1)
      })
      .returning({ id: images.id });

    bobImage = inserted?.id ?? 0;

    expect(await checkIn({ pin_id: ids.secretPin })).toEqual(
      invalid(
        'The pin does not belong to the map of the journey.',
        'pin_not_on_journey_map'
      )
    );
    expect(
      await checkIn({ pin_id: feedPin(1), image_ids: [1, 2, 3, 4, 5] })
    ).toEqual(
      invalid(
        'The limit of images per checkin has been reached.',
        'images_per_checkin_reached_limit'
      )
    );
    expect(
      await checkIn({ pin_id: feedPin(1), image_ids: [bobImage] })
    ).toEqual(invalid('The image was not uploaded by you.', 'image_not_owned'));
    expect(
      await checkIn({ pin_id: feedPin(1), note: 'a'.repeat(2001) })
    ).toEqual(
      invalid('The note is too long. (Max: 2000)', 'checkin_note_exceeded')
    );
    expect(
      await checkIn({
        pin_id: feedPin(1),
        checked_in_at: '2026-01-01 00:00:00'
      })
    ).toEqual(
      invalid(
        'The checkin time is outside the journey period.',
        'checkin_time_outside_journey_period'
      )
    );
    expect((await checkIn({ pin_id: feedPin(1) }, 'bob')).status).toBe(404);
    expect((await checkIn({})).status).toBe(404);
  });

  it('records an automatic revisit to a pin at any time', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins`;
    const revisit = await send('POST', path, 'alice', { pin_id: feedPin(0) });

    expect(revisit).toMatchObject({
      status: 200,
      body: { pin_id: feedPin(0), origin: 'tracked' }
    });
    expect(revisit.body.id).not.toBe(feedCheckin);
    expect(
      (await send('DELETE', `${path}/${revisit.body.id}`, 'alice')).status
    ).toBe(204);
  });

  it('records a checkin on a finished journey only within its period', async () => {
    const pin = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Miso Ramen',
      comment: 'Rich',
      latitude: 35.1,
      longitude: 139.1
    });
    const checkIn = (body: Record<string, unknown>) =>
      send('POST', '/me/journeys/1/checkins', 'alice', {
        pin_id: pin.body.id,
        ...body
      });

    expect(await checkIn({})).toEqual(
      invalid(
        'The checkin time is outside the journey period.',
        'checkin_time_outside_journey_period'
      )
    );
    expect(await checkIn({ checked_in_at: '2026-01-06T00:00:01Z' })).toEqual(
      invalid(
        'The checkin time is outside the journey period.',
        'checkin_time_outside_journey_period'
      )
    );

    const { status, body } = await checkIn({
      checked_in_at: '2026-01-05 12:00:00'
    });

    retroactiveCheckin = body.id;
    expect(status).toBe(200);
    expect(body).toMatchObject({
      pin_id: pin.body.id,
      spot: { name: 'Miso Ramen', latitude: 35.1, longitude: 139.1 },
      note: null,
      images: [],
      checked_in_at: '2026-01-05T12:00:00.000000Z',
      origin: 'manual'
    });
  });

  it('changes the period of a finished journey of the own, keeping its checkins inside', async () => {
    const map = await send('POST', '/maps', 'eve', {
      name: 'Period',
      description: 'A map for changing the period of a journey.',
      latitude: 35.1,
      longitude: 139.1,
      private: true
    });
    const pin = await send('POST', `/maps/${map.body.id}/pins`, 'eve', {
      name: 'Period pin',
      comment: 'Where the traveller stopped.',
      latitude: 35.1,
      longitude: 139.1
    });
    const recorded = await send(
      'POST',
      `/v2/maps/${map.body.id}/journeys`,
      'eve',
      {
        started_at: '2026-05-01T09:00:00Z',
        finished_at: '2026-05-02T08:00:00Z'
      }
    );
    const checkins = `/me/journeys/${recorded.body.id}/checkins`;

    await send('POST', checkins, 'eve', {
      pin_id: pin.body.id,
      checked_in_at: '2026-05-01T12:00:00Z'
    });

    const change = (startedAt: string, finishedAt: string, uid = 'eve') =>
      send('PUT', `/me/journeys/${recorded.body.id}/period`, uid, {
        started_at: startedAt,
        finished_at: finishedAt
      });
    const outside = invalid(
      'The checkin time is outside the journey period.',
      'checkin_time_outside_journey_period'
    );

    expect(
      await change('2026-05-01T08:30:00Z', '2026-05-01T12:00:00Z')
    ).toMatchObject({
      status: 200,
      body: {
        started_at: '2026-05-01T08:30:00.000000Z',
        finished_at: '2026-05-01T12:00:00.000000Z',
        checkins: [{ checked_in_at: '2026-05-01T12:00:00.000000Z' }]
      }
    });
    expect(
      await change('2026-05-01T08:30:00Z', '2026-05-01T11:59:59Z')
    ).toEqual(outside);
    expect(
      await change('2026-05-01T12:00:01Z', '2026-05-01T18:00:00Z')
    ).toEqual(outside);
    expect(
      await change('2026-05-01T18:00:00Z', '2026-05-01T09:00:00Z')
    ).toEqual(
      invalid(
        'The journey must start before it finishes.',
        'journey_period_invalid'
      )
    );
    expect(
      (await change('2026-05-01T09:00:00Z', '2026-05-01T17:00:00Z', 'alice'))
        .status
    ).toBe(404);
    expect(
      (
        await send(
          'PUT',
          `/me/journeys/${await newJourney('eve', map.body.id)}/period`,
          'eve',
          {
            started_at: '2026-05-01T09:00:00Z',
            finished_at: '2026-05-01T17:00:00Z'
          }
        )
      ).status
    ).toBe(409);
    expect(await journeyRow(recorded.body.id)).toMatchObject({
      startedAt: '2026-05-01T08:30:00.000000Z',
      finishedAt: '2026-05-01T12:00:00.000000Z'
    });
  });

  it('records an automatic checkin at its arrival, within the journey period', async () => {
    const pin = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Shio Ramen',
      comment: 'Light',
      latitude: 35.2,
      longitude: 139.2
    });
    const arrive = (journeyId: number, body: Record<string, unknown>) =>
      send('POST', `/me/journeys/${journeyId}/checkins`, 'alice', {
        pin_id: journeyId === 1 ? pin.body.id : feedPin(0),
        ...body
      });
    const shifted = (time: string, minutes: number) =>
      new Date(Date.parse(time) + minutes * 60 * 1000).toISOString();
    const recorded = async (
      journeyId: number,
      body: Record<string, unknown>
    ) => {
      const response = await arrive(journeyId, body);

      expect(response.status).toBe(200);
      expect(response.body.origin).toBe('tracked');
      await db()
        .delete(journeyCheckins)
        .where(eq(journeyCheckins.id, response.body.id));

      return Date.parse(response.body.checked_in_at);
    };
    const journey = await journeyRow(1);
    const startedAt = journey?.startedAt ?? '';
    const finishedAt = journey?.finishedAt ?? '';
    const during = new Date(
      (Date.parse(startedAt) + Date.parse(finishedAt)) / 2
    ).toISOString();

    expect(
      await arrive(1, { arrived_at: during, checked_in_at: during })
    ).toEqual(
      invalid(
        'An automatic checkin takes its arrival time, not a checkin time.',
        'checkin_arrival_with_time'
      )
    );
    expect(await arrive(1, { arrived_at: 'yesterday' })).toEqual(
      invalid(
        'The arrival time is not a valid time.',
        'checkin_arrival_invalid'
      )
    );

    expect(await recorded(1, { arrived_at: during })).toBe(Date.parse(during));
    expect(await recorded(1, { arrived_at: shifted(startedAt, -1) })).toBe(
      Date.parse(startedAt)
    );
    expect(await recorded(1, { arrived_at: shifted(finishedAt, 1) })).toBe(
      Date.parse(finishedAt)
    );

    for (const arrivedAt of [shifted(startedAt, -6), shifted(finishedAt, 6)]) {
      expect(await arrive(1, { arrived_at: arrivedAt })).toEqual(
        invalid(
          'The checkin time is outside the journey period.',
          'checkin_time_outside_journey_period'
        )
      );
    }

    const sent = Date.now();

    expect(
      await recorded(cafeJourney, {
        arrived_at: new Date(sent + 60 * 1000).toISOString()
      })
    ).toBeLessThanOrEqual(Date.now());
    expect(
      await recorded(cafeJourney, { arrived_at: null })
    ).toBeGreaterThanOrEqual(sent - 1000);

    expect((await send('DELETE', `/pins/${pin.body.id}`, 'alice')).status).toBe(
      204
    );
  });

  it('updates a checkin in place, only when it changes', async () => {
    const path = `/me/journeys/1/checkins/${retroactiveCheckin}`;
    const revised = await send('PUT', path, 'alice', {
      checked_in_at: '2026-01-05T21:30:00+09:00'
    });
    const updated = await checkinRow(retroactiveCheckin);

    expect(revised).toMatchObject({
      status: 200,
      body: { checked_in_at: '2026-01-05T12:30:00.000000Z' }
    });
    expect(
      (
        await send('PATCH', path, 'alice', {
          checked_in_at: '2026-01-05 12:30:00'
        })
      ).status
    ).toBe(200);
    expect(
      await send('PUT', path, 'alice', { checked_in_at: '2026-01-06 00:00:01' })
    ).toEqual(
      invalid(
        'The checkin time is outside the journey period.',
        'checkin_time_outside_journey_period'
      )
    );
    expect(await send('PUT', path, 'alice', { checked_in_at: null })).toEqual(
      invalid(
        'The checkin time is outside the journey period.',
        'checkin_time_outside_journey_period'
      )
    );
    expect(await checkinRow(retroactiveCheckin)).toEqual(updated);
  });

  it('records a manual revisit to a pin at any time', async () => {
    const pinId = (await checkinRow(retroactiveCheckin))?.pinId;
    const revisit = await send('POST', '/me/journeys/1/checkins', 'alice', {
      pin_id: pinId,
      checked_in_at: '2026-01-05 12:45:00'
    });

    expect(revisit).toMatchObject({
      status: 200,
      body: { pin_id: pinId, checked_in_at: '2026-01-05T12:45:00.000000Z' }
    });

    const path = `/me/journeys/1/checkins/${revisit.body.id}`;

    expect(
      await send('PUT', path, 'alice', { checked_in_at: '2026-01-05 12:30:00' })
    ).toMatchObject({
      status: 200,
      body: { checked_in_at: '2026-01-05T12:30:00.000000Z' }
    });
    expect((await send('DELETE', path, 'alice')).status).toBe(204);
  });

  it('moves a checkin to another pin of the journey map', async () => {
    const path = `/me/journeys/1/checkins/${retroactiveCheckin}`;
    const shio = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Shio Ramen',
      comment: 'Light',
      latitude: 35.2,
      longitude: 139.2
    });

    const moved = await send('PUT', path, 'alice', { pin_id: shio.body.id });
    const movedRow = await checkinRow(retroactiveCheckin);

    expect(moved).toMatchObject({
      status: 200,
      body: {
        pin_id: shio.body.id,
        spot: { name: 'Shio Ramen', latitude: 35.2, longitude: 139.2 },
        checked_in_at: '2026-01-05T12:30:00.000000Z'
      }
    });
    expect(movedRow).toMatchObject({
      pinId: shio.body.id,
      name: 'Shio Ramen',
      latitude: 35.2,
      longitude: 139.2
    });
    expect(
      (await send('PATCH', path, 'alice', { pin_id: `${shio.body.id}` })).status
    ).toBe(200);

    expect(await send('PUT', path, 'alice', { pin_id: ids.secretPin })).toEqual(
      invalid(
        'The pin does not belong to the map of the journey.',
        'pin_not_on_journey_map'
      )
    );
    expect((await send('PUT', path, 'alice', { pin_id: 999_999 })).status).toBe(
      404
    );
    expect((await send('PUT', path, 'alice', { pin_id: 'abc' })).status).toBe(
      404
    );
    expect(await checkinRow(retroactiveCheckin)).toEqual(movedRow);
  });

  it('chooses a pin again for a checkin whose pin was deleted', async () => {
    const path = `/me/journeys/1/checkins/${retroactiveCheckin}`;
    const shioPin = (await checkinRow(retroactiveCheckin))?.pinId;

    await db()
      .update(journeyCheckins)
      .set({ pinId: null })
      .where(eq(journeyCheckins.id, retroactiveCheckin));

    expect(
      (await send('PATCH', path, 'alice', { note: 'Gone' })).body
    ).toMatchObject({
      pin_id: null,
      spot: { name: 'Shio Ramen' },
      note: 'Gone'
    });
    expect(
      (await send('PUT', path, 'alice', { pin_id: shioPin })).body
    ).toMatchObject({ pin_id: shioPin, spot: { name: 'Shio Ramen' } });
  });

  it('keeps the pin of an automatic checkin', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins/${feedCheckin}`;
    const before = await checkinRow(feedCheckin);

    expect(await send('PUT', path, 'alice', { pin_id: feedPin(1) })).toEqual(
      conflict(
        'The pin of an automatic checkin cannot be changed.',
        'tracked_checkin_pin_fixed'
      )
    );
    expect(
      await send('PATCH', path, 'alice', { pin_id: feedPin(0) })
    ).toMatchObject({ status: 200, body: { pin_id: feedPin(0) } });
    expect(await checkinRow(feedCheckin)).toEqual(before);
  });

  it('answers 422 for a checkin time it cannot read', async () => {
    const notTime = invalid(
      'The checkin time is not a valid time.',
      'checkin_time_invalid'
    );

    expect(
      await send('POST', `/me/journeys/${cafeJourney}/checkins`, 'alice', {
        pin_id: feedPin(2),
        checked_in_at: 'yesterday'
      })
    ).toEqual(notTime);
    expect(
      await send(
        'PATCH',
        `/me/journeys/1/checkins/${retroactiveCheckin}`,
        'alice',
        { checked_in_at: 12 }
      )
    ).toEqual(notTime);
  });

  it('replaces the images and note', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins/${feedCheckin}`;
    const { status, body } = await send('PUT', path, 'alice', {
      note: 'Edited',
      image_ids: [ids.shoyuImage]
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({
      note: 'Edited',
      images: [{ id: ids.shoyuImage, ...variants('shoyu') }]
    });
    expect(await checkinRow(feedCheckin)).toMatchObject({ note: 'Edited' });
    expect(await checkinImageIdsOf(feedCheckin)).toEqual([ids.shoyuImage]);
    expect(
      await send('PATCH', path, 'alice', { image_ids: [bobImage] })
    ).toEqual(invalid('The image was not uploaded by you.', 'image_not_owned'));
    expect(
      await send('PATCH', path, 'alice', { note: 'b'.repeat(2001) })
    ).toEqual(
      invalid('The note is too long. (Max: 2000)', 'checkin_note_exceeded')
    );
    expect(await checkinRow(feedCheckin)).toMatchObject({ note: 'Edited' });
    expect(await checkinImageIdsOf(feedCheckin)).toEqual([ids.shoyuImage]);
    expect((await send('PUT', path, 'bob', { note: 'Mine' })).status).toBe(404);
    expect(
      (
        await send('PUT', `/me/journeys/1/checkins/${feedCheckin}`, 'alice', {
          note: 'Moved'
        })
      ).status
    ).toBe(404);
    expect(
      (
        await send('PUT', '/me/journeys/1/checkins/2', 'alice', {
          note: 'Back'
        })
      ).status
    ).toBe(404);
  });

  it('refuses a change to a checkin edited since it was read', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins/${feedCheckin}`;
    const journey = await get(`/me/journeys/${cafeJourney}`, 'alice');
    const { etag } = journey.body.checkins.find(
      ({ id }: { id: number }) => id === feedCheckin
    );
    const saved = await sendIfMatch('PUT', path, 'alice', {
      body: { image_ids: [ids.shoyuImage, checkinImage] },
      ifMatch: etag
    });

    expect(saved.status).toBe(200);
    expect(
      await sendIfMatch('PUT', path, 'alice', {
        body: { image_ids: [ids.shoyuImage] },
        ifMatch: etag
      })
    ).toMatchObject({ status: 412 });
    expect(await checkinImageIdsOf(feedCheckin)).toEqual(
      [ids.shoyuImage, checkinImage].toSorted((a, b) => a - b)
    );
    expect(
      (
        await sendIfMatch('PUT', path, 'alice', {
          body: { image_ids: [ids.shoyuImage] },
          ifMatch: saved.body.etag
        })
      ).status
    ).toBe(200);
  });

  it('accepts one of two concurrent changes to a checkin', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins/${feedCheckin}`;
    const { body: read } = await send('PATCH', path, 'alice', {
      note: 'Before'
    });
    const responses = await Promise.all(
      ['Edited on the phone', 'Edited on the laptop'].map((note) =>
        sendIfMatch('PATCH', path, 'alice', {
          body: { note },
          ifMatch: read.etag
        })
      )
    );
    const accepted = responses.find(({ status }) => status === 200);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 412]);
    expect(await checkinRow(feedCheckin)).toMatchObject({
      note: accepted?.body.note
    });

    await send('PATCH', path, 'alice', { note: 'Edited' });
  });

  it('keeps both of two concurrent changes to different parts of a checkin', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins/${feedCheckin}`;

    const responses = await Promise.all([
      send('PATCH', path, 'alice', { note: 'With a photo' }),
      send('PATCH', path, 'alice', { image_ids: [checkinImage] })
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(await checkinRow(feedCheckin)).toMatchObject({
      note: 'With a photo'
    });
    expect(await checkinImageIdsOf(feedCheckin)).toEqual([checkinImage]);

    await send('PATCH', path, 'alice', {
      note: 'Edited',
      image_ids: [ids.shoyuImage]
    });
  });

  it('leaves the photos of a checkin that is discarded during a change', async () => {
    const checkinsPath = `/me/journeys/${cafeJourney}/checkins`;
    const { body: checkin } = await send('POST', checkinsPath, 'alice', {
      pin_id: feedPin(0),
      image_ids: [ids.shoyuImage]
    });
    const path = `${checkinsPath}/${checkin.id}`;
    const [changed, discarded] = await Promise.all([
      send('PATCH', path, 'alice', { image_ids: [checkinImage] }),
      send('DELETE', path, 'alice')
    ]);

    expect(discarded.status).toBe(204);
    expect(await checkinImageIdsOf(checkin.id)).toEqual([
      changed.status === 200 ? checkinImage : ids.shoyuImage
    ]);
  });

  it('discards a checkin, keeping its pin without blocking a new checkin', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins/${feedCheckin}`;

    expect((await send('DELETE', path, 'bob')).status).toBe(404);
    expect((await send('DELETE', path, 'alice')).status).toBe(204);
    expect((await send('DELETE', path, 'alice')).status).toBe(404);
    expect(
      await db()
        .select({ id: journeyCheckinDeletions.id })
        .from(journeyCheckinDeletions)
        .where(eq(journeyCheckinDeletions.journeyCheckinId, feedCheckin))
    ).toHaveLength(1);
    expect(await checkinRow(feedCheckin)).toMatchObject({
      pinId: feedPin(0),
      name: 'Feed 0',
      note: 'Edited'
    });
    expect(await checkinImageIdsOf(feedCheckin)).toEqual([ids.shoyuImage]);
    expect(
      (await get(`/me/journeys/${cafeJourney}`, 'alice')).body.checkins
    ).toEqual([]);
    expect(
      (
        await send('POST', `/me/journeys/${cafeJourney}/checkins`, 'alice', {
          pin_id: feedPin(0)
        })
      ).status
    ).toBe(200);
  });

  it('restores a discarded checkin for the traveller only', async () => {
    const path = `/me/journeys/${cafeJourney}/checkins/${feedCheckin}/restore`;

    expect((await send('POST', path, 'bob')).status).toBe(404);

    const restored = await send('POST', path, 'alice');

    expect(restored).toMatchObject({
      status: 200,
      body: { id: feedCheckin, note: 'Edited' }
    });
    expect(
      (await get(`/me/journeys/${cafeJourney}`, 'alice')).body.checkins.map(
        ({ id }: { id: number }) => id
      )
    ).toContain(feedCheckin);
    expect((await send('POST', path, 'alice')).status).toBe(404);

    const [deletion] = await db()
      .select()
      .from(journeyCheckinDeletions)
      .where(eq(journeyCheckinDeletions.journeyCheckinId, feedCheckin));

    expect(
      await db()
        .select({
          journeyCheckinDeletionId:
            journeyCheckinRestorations.journeyCheckinDeletionId
        })
        .from(journeyCheckinRestorations)
    ).toEqual([{ journeyCheckinDeletionId: deletion?.id }]);
  });

  it('restores no checkin discarded more than a day ago', async () => {
    expect(
      (await send('POST', '/me/journeys/1/checkins/2/restore', 'alice')).status
    ).toBe(404);
  });

  it('rejects a second unfinished journey on a map', async () => {
    expect(await send('POST', `/maps/${ids.cafe}/journeys`, 'alice')).toEqual(
      conflict(
        'An unfinished journey already exists on this map.',
        'duplicate_unfinished_journey'
      )
    );
  });

  it('deletes a journey until the traveller restores it', async () => {
    const before = await get('/me/journeys/1', 'alice');
    const chapterJourney = async () =>
      (await get(`/me/chapters/${ids.noodleStory}`, 'alice')).body.journey_id;
    const listed = async () =>
      (await get('/me/journeys', 'alice')).body.map(
        ({ id }: { id: number }) => id
      );

    expect(before.status).toBe(200);
    expect(await chapterJourney()).toBe(1);
    expect((await send('DELETE', '/me/journeys/1', 'bob')).status).toBe(404);
    expect((await send('DELETE', '/me/journeys/1', 'alice')).status).toBe(204);
    expect((await send('DELETE', '/me/journeys/1', 'alice')).status).toBe(404);
    expect((await get('/me/journeys/1', 'alice')).status).toBe(404);
    expect(await listed()).not.toContain(1);
    expect(await chapterJourney()).toBeNull();
    expect(
      (
        await send(
          'POST',
          `/me/journeys/1/checkins/${feedCheckin}/restore`,
          'alice'
        )
      ).status
    ).toBe(404);
    expect(await journeyRow(1)).toBeDefined();
    expect(
      await db()
        .select({ journeyId: journeyDeletions.journeyId })
        .from(journeyDeletions)
    ).toEqual([{ journeyId: 1 }]);

    expect((await send('POST', '/me/journeys/1/restore', 'bob')).status).toBe(
      404
    );
    expect(await send('POST', '/me/journeys/1/restore', 'alice')).toEqual({
      status: 200,
      body: { ...before.body, updated_at: expect.any(String) }
    });
    expect((await send('POST', '/me/journeys/1/restore', 'alice')).status).toBe(
      404
    );
    expect(await listed()).toContain(1);
    expect(await chapterJourney()).toBe(1);
    expect(
      await db()
        .select({ journeyDeletionId: journeyRestorations.journeyDeletionId })
        .from(journeyRestorations)
    ).toHaveLength(1);
    expect(
      await db().select().from(images).where(eq(images.id, checkinImage))
    ).toHaveLength(1);
  });

  it('restores an unfinished journey only while no other is unfinished on its map', async () => {
    const path = `/me/journeys/${cafeJourney}`;

    expect((await send('DELETE', path, 'alice')).status).toBe(204);

    const replacement = await send(
      'POST',
      `/maps/${ids.cafe}/journeys`,
      'alice'
    );

    expect(replacement.status).toBe(200);
    expect(await send('POST', `${path}/restore`, 'alice')).toEqual(
      conflict(
        'An unfinished journey already exists on this map.',
        'duplicate_unfinished_journey'
      )
    );
    expect(
      (await send('DELETE', `/me/journeys/${replacement.body.id}`, 'alice'))
        .status
    ).toBe(204);
    expect((await send('POST', `${path}/restore`, 'alice')).status).toBe(200);
    expect(await milestonesOf(cafeJourney)).toHaveLength(2);
  });

  it('restores neither a journey on a map nor a milestone of a pin the traveller can no longer read', async () => {
    const [journey] = await db()
      .insert(journeys)
      .values({
        userId: ids.alice,
        mapId: ids.removedMap,
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning();
    const [milestone] = await db()
      .insert(milestones)
      .values({
        journeyId: cafeJourney,
        pinId: ids.removedPin,
        name: 'Removed',
        latitude: 35.6,
        longitude: 139.6,
        position: 99,
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning();

    await db()
      .insert(journeyDeletions)
      .values({
        journeyId: journey?.id ?? 0,
        createdAt: timestampAgo(HOUR_MS)
      });
    await db()
      .insert(milestoneDeletions)
      .values({
        milestoneId: milestone?.id ?? 0,
        createdAt: timestampAgo(HOUR_MS)
      });

    expect(
      (await send('POST', `/me/journeys/${journey?.id}/restore`, 'alice'))
        .status
    ).toBe(404);
    expect(
      (
        await send(
          'POST',
          `/me/journeys/${cafeJourney}/milestones/${milestone?.id}/restore`,
          'alice'
        )
      ).status
    ).toBe(404);
  });

  it('refuses to restore a milestone of a finished journey', async () => {
    const [journey] = await db()
      .insert(journeys)
      .values({
        userId: ids.alice,
        mapId: null,
        startedAt: at(30),
        finishedAt: at(31),
        createdAt: at(30),
        updatedAt: at(31)
      })
      .returning({ id: journeys.id });
    const [milestone] = await db()
      .insert(milestones)
      .values({
        journeyId: journey?.id ?? 0,
        pinId: null,
        name: 'Stall',
        latitude: 35.6,
        longitude: 139.6,
        position: 0,
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: milestones.id });
    await db()
      .insert(milestoneDeletions)
      .values({
        milestoneId: milestone?.id ?? 0,
        createdAt: timestampAgo(HOUR_MS)
      });
    const path = `/me/journeys/${journey?.id}/milestones/${milestone?.id}/restore`;

    expect(await send('POST', path, 'alice')).toEqual(
      conflict('The journey has already finished.', 'journey_already_finished')
    );
    expect((await send('POST', path, 'bob')).status).toBe(404);
  });

  it('restores a journey for 30 days and a milestone for a day after deleting it', async () => {
    const journeyIds = await db()
      .insert(journeys)
      .values(
        [1, 2].map(() => ({
          userId: ids.alice,
          mapId: null,
          createdAt: at(30),
          updatedAt: at(30)
        }))
      )
      .returning({ id: journeys.id });
    const milestoneIds = await db()
      .insert(milestones)
      .values(
        [100, 101].map((position) => ({
          journeyId: cafeJourney,
          pinId: null,
          name: 'Stall',
          latitude: 35.6,
          longitude: 139.6,
          position,
          createdAt: at(30),
          updatedAt: at(30)
        }))
      )
      .returning({ id: milestones.id });

    await db()
      .insert(journeyDeletions)
      .values([
        {
          journeyId: journeyIds[0]?.id ?? 0,
          createdAt: timestampAgo(29 * DAY_MS)
        },
        {
          journeyId: journeyIds[1]?.id ?? 0,
          createdAt: timestampAgo(31 * DAY_MS)
        }
      ]);
    await db()
      .insert(milestoneDeletions)
      .values([
        {
          milestoneId: milestoneIds[0]?.id ?? 0,
          createdAt: timestampAgo(DAY_MS - HOUR_MS)
        },
        {
          milestoneId: milestoneIds[1]?.id ?? 0,
          createdAt: timestampAgo(DAY_MS + HOUR_MS)
        }
      ]);

    const restoreJourney = async (id: number | undefined) =>
      (await send('POST', `/me/journeys/${id}/restore`, 'alice')).status;
    const restoreMilestone = async (id: number | undefined) =>
      (
        await send(
          'POST',
          `/me/journeys/${cafeJourney}/milestones/${id}/restore`,
          'alice'
        )
      ).status;

    expect(await restoreJourney(journeyIds[0]?.id)).toBe(200);
    expect(await restoreJourney(journeyIds[1]?.id)).toBe(404);
    expect(await restoreMilestone(milestoneIds[0]?.id)).toBe(200);
    expect(await restoreMilestone(milestoneIds[1]?.id)).toBe(404);
  });
});

describe('DELETE /me/account', () => {
  const ACCESS_TOKEN = 'identity-platform-token';
  const IMAGES_URL =
    'https://api.cloudflare.com/client/v4/accounts/test-account/images/v1/';
  const DELIVERY_BASE = `https://imagedelivery.net/${env.CLOUDFLARE_IMAGES_ACCOUNT_HASH}/`;
  const stamp = { createdAt: at(1), updatedAt: at(1) };
  const fixture = {
    bobImage: 0,
    bobPinOnRamen: 0,
    bobJourneyOnRamen: 0,
    bobCheckinOnRamen: 0,
    bobChapterOnRamen: 0,
    aliceRevisionOfLatte: 0,
    cafeOption: 0,
    bobPinLeftToAlice: 0,
    alicePinOnCafe: 0,
    aliceLonePinOnCafe: 0,
    alicePinWithRemovedNote: 0,
    carolPinWithRemovedNotes: 0,
    aliceDeletedPinOnCafe: 0
  };

  beforeAll(async () => {
    const bobImage = await db()
      .insert(images)
      .values({ userId: ids.bob, url: `${IMAGE_BASE}/bob/public`, ...stamp })
      .returning({ id: images.id })
      .get();
    const bobPin = await db()
      .insert(pins)
      .values({
        mapId: ids.ramen,
        name: 'Bob Stall',
        latitude: 35.7,
        longitude: 139.7,
        ...stamp
      })
      .returning({ id: pins.id })
      .get();
    const bobJourney = await db()
      .insert(journeys)
      .values({ userId: ids.bob, mapId: ids.ramen, ...stamp })
      .returning({ id: journeys.id })
      .get();
    const bobChapter = await db()
      .insert(chapters)
      .values({
        userId: ids.bob,
        mapId: ids.ramen,
        title: 'Bob on Ramen',
        content: '{}',
        mapFeatures: '{}',
        ...stamp
      })
      .returning({ id: chapters.id })
      .get();

    fixture.bobImage = bobImage.id;
    fixture.bobPinOnRamen = bobPin.id;
    fixture.bobJourneyOnRamen = bobJourney.id;
    fixture.bobChapterOnRamen = bobChapter.id;

    const bobStop = {
      pinId: bobPin.id,
      name: 'Bob Stall',
      latitude: 35.7,
      longitude: 139.7,
      checkedInAt: at(1)
    };
    const bobCheckin = await db()
      .insert(journeyCheckins)
      .values({ journeyId: bobJourney.id, ...bobStop, ...stamp })
      .returning({ id: journeyCheckins.id })
      .get();

    fixture.bobCheckinOnRamen = bobCheckin.id;

    await db()
      .insert(pinRevisions)
      .values({
        pinId: bobPin.id,
        userId: ids.bob,
        name: 'Bob Stall',
        latitude: 35.7,
        longitude: 139.7,
        ...stamp
      });
    await db()
      .insert(notes)
      .values({ pinId: bobPin.id, userId: ids.bob, body: 'By Bob', ...stamp });
    const bobPinLeftToAlice = await db()
      .insert(pins)
      .values({
        mapId: ids.cafe,
        name: 'Left to Alice',
        latitude: 35,
        longitude: 135.5,
        ...stamp
      })
      .returning({ id: pins.id })
      .get();

    fixture.bobPinLeftToAlice = bobPinLeftToAlice.id;
    await db()
      .insert(notes)
      .values([
        {
          pinId: bobPinLeftToAlice.id,
          userId: ids.bob,
          body: 'Withdrawn by Bob',
          status: 'deleted',
          ...stamp
        },
        {
          pinId: bobPinLeftToAlice.id,
          userId: ids.alice,
          body: 'Alice alone',
          ...stamp
        },
        { pinId: ids.latte, userId: ids.alice, body: 'Alice too', ...stamp }
      ]);
    const alicePinOnCafe = await db()
      .insert(pins)
      .values({
        mapId: ids.cafe,
        name: 'Handed over',
        latitude: 35,
        longitude: 135.6,
        ...stamp
      })
      .returning({ id: pins.id })
      .get();

    const aliceDeletedPinOnCafe = await db()
      .insert(pins)
      .values({
        mapId: ids.cafe,
        name: 'Deleted with notes',
        latitude: 35,
        longitude: 135.7,
        status: 'deleted',
        ...stamp
      })
      .returning({ id: pins.id })
      .get();

    fixture.aliceDeletedPinOnCafe = aliceDeletedPinOnCafe.id;
    await db()
      .insert(notes)
      .values({
        pinId: aliceDeletedPinOnCafe.id,
        userId: ids.carol,
        body: 'Hidden with the pin',
        ...stamp
      });

    fixture.alicePinOnCafe = alicePinOnCafe.id;
    await db()
      .insert(notes)
      .values([
        {
          pinId: alicePinOnCafe.id,
          userId: ids.alice,
          body: 'By Alice',
          ...stamp
        },
        {
          pinId: alicePinOnCafe.id,
          userId: ids.bob,
          body: 'Withdrawn by Bob',
          status: 'deleted',
          ...stamp
        },
        {
          pinId: alicePinOnCafe.id,
          userId: ids.carol,
          body: 'Carol first',
          createdAt: at(2),
          updatedAt: at(2)
        },
        {
          pinId: alicePinOnCafe.id,
          userId: ids.bob,
          body: 'Bob later',
          createdAt: at(3),
          updatedAt: at(3)
        }
      ]);
    const aliceLonePinOnCafe = await db()
      .insert(pins)
      .values({
        mapId: ids.cafe,
        name: 'Alice alone on Cafe',
        latitude: 35,
        longitude: 135.7,
        ...stamp
      })
      .returning({ id: pins.id })
      .get();

    fixture.aliceLonePinOnCafe = aliceLonePinOnCafe.id;
    await db()
      .insert(notes)
      .values({
        pinId: aliceLonePinOnCafe.id,
        userId: ids.alice,
        body: 'Only Alice',
        ...stamp
      });
    const pinOnCafe = (
      name: string,
      status: 'published' | 'deleted' = 'published'
    ) =>
      db()
        .insert(pins)
        .values({
          mapId: ids.cafe,
          name,
          latitude: 35,
          longitude: 135.7,
          status,
          ...stamp
        })
        .returning({ id: pins.id })
        .get();
    const removedNote = async (pinId: number, userId: number) => {
      const note = await db()
        .insert(notes)
        .values({ pinId, userId, body: 'Removed', ...stamp })
        .returning({ id: notes.id })
        .get();

      await db()
        .insert(moderationDecisions)
        .values({
          moderatableType: 'Note',
          moderatableId: note.id,
          outcome: 'removed',
          reason: 'Reviewed',
          staffMemberId: 1,
          ...stamp
        });
    };
    const alicePinWithRemovedNote = await pinOnCafe('Alice removed');
    const carolPinWithRemovedNotes = await pinOnCafe('Carol removed');

    await removedNote(alicePinWithRemovedNote.id, ids.alice);
    await removedNote(carolPinWithRemovedNotes.id, ids.alice);
    await removedNote(carolPinWithRemovedNotes.id, ids.bob);
    fixture.alicePinWithRemovedNote = alicePinWithRemovedNote.id;
    fixture.carolPinWithRemovedNotes = carolPinWithRemovedNotes.id;
    const aliceRevisionOfLatte = await db()
      .insert(pinRevisions)
      .values({
        pinId: ids.latte,
        userId: ids.alice,
        name: 'Matcha Latte',
        latitude: 35.7,
        longitude: 139.7,
        ...stamp
      })
      .returning({ id: pinRevisions.id })
      .get();
    const cafeProperty = await db()
      .insert(pinProperties)
      .values({ mapId: ids.cafe, name: 'Mood', ...stamp })
      .returning({ id: pinProperties.id })
      .get();
    const cafeOption = await db()
      .insert(pinPropertyOptions)
      .values({ pinPropertyId: cafeProperty.id, name: 'Calm', ...stamp })
      .returning({ id: pinPropertyOptions.id })
      .get();

    fixture.aliceRevisionOfLatte = aliceRevisionOfLatte.id;
    fixture.cafeOption = cafeOption.id;

    await db()
      .insert(pinRevisionPropertyOptions)
      .values({
        pinRevisionId: aliceRevisionOfLatte.id,
        pinPropertyOptionId: cafeOption.id,
        ...stamp
      });
    await db()
      .insert(mapRevisions)
      .values({
        mapId: ids.cafe,
        userId: ids.alice,
        name: 'Kyoto Cafe',
        description: 'Edited by Alice',
        latitude: 35,
        longitude: 135.5,
        ...stamp
      });
    await db()
      .insert(comments)
      .values({
        commentableType: 'Note',
        commentableId: await pinNoteOf(ids.latte),
        userId: ids.alice,
        body: 'Nice',
        ...stamp
      });
    await db()
      .insert(comments)
      .values({
        commentableType: 'Note',
        commentableId: ids.shoyuNote,
        userId: ids.bob,
        body: 'On the note',
        ...stamp
      });
    await db()
      .insert(notifications)
      .values({
        key: 'liked',
        notifiableType: 'Note',
        notifiableId: ids.shoyuNote,
        notifierType: 'User',
        notifierId: ids.bob,
        recipientType: 'User',
        recipientId: ids.carol,
        ...stamp
      });
    await db()
      .insert(pushRegistrations)
      .values({ userId: ids.alice, fid: 'cAliceAccount000000000', ...stamp });
    await db()
      .insert(userRevisions)
      .values({ userId: ids.alice, name: 'Alice', ...stamp });
    await db()
      .insert(reports)
      .values({
        category: 'spam',
        createdAt: at(30),
        locale: 'en',
        moderatableId: ids.latte,
        moderatableType: 'Pin',
        reporterId: ids.alice
      });
    await db()
      .update(moderationDecisions)
      .set({ authorId: ids.alice })
      .where(eq(moderationDecisions.id, 4));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  type Answers = {
    identityPlatform?: () => Response;
    images?: () => Response;
  };

  function mockServices(answers: Answers = {}) {
    const identityRequests: {
      method: string;
      authorization: string | null;
      body: unknown;
    }[] = [];
    const imageRequests: Request[] = [];
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const request = new Request(input, init);

        if (request.url === GOOGLE_TOKEN_URL) {
          return Response.json({
            access_token: ACCESS_TOKEN,
            expires_in: 3599
          });
        }

        if (request.url === DELETE_ACCOUNT_URL) {
          identityRequests.push({
            method: request.method,
            authorization: request.headers.get('authorization'),
            body: await request.json()
          });
          return answers.identityPlatform?.() ?? Response.json({});
        }

        expect(request.url.startsWith(IMAGES_URL)).toBe(true);
        imageRequests.push(request);
        return answers.images?.() ?? Response.json({ success: true });
      });

    return { fetch, identityRequests, imageRequests };
  }

  async function imagesOf(userId: number) {
    return (
      await db()
        .select({ id: images.id, url: images.url })
        .from(images)
        .where(eq(images.userId, userId))
    ).sort((left, right) => left.id - right.id);
  }

  async function imageDeletionsOf(userId: number) {
    const deletions = (await imagesOf(userId)).map(({ url }) => [
      'DELETE',
      `${IMAGES_URL}${url.slice(DELIVERY_BASE.length, url.lastIndexOf('/'))}`
    ]);

    expect(deletions.length).toBeGreaterThan(0);

    return deletions.sort();
  }

  function sentDeletions(requests: readonly Request[]) {
    return requests.map((request) => [request.method, request.url]).sort();
  }

  async function aliceRows() {
    const [rows] = await db().batch([
      db().select({ id: users.id }).from(users).where(eq(users.id, ids.alice)),
      db().select({ id: maps.id }).from(maps).where(eq(maps.userId, ids.alice))
    ]);

    return rows;
  }

  async function foreignKeyViolations() {
    const { results } = await env.DB.prepare('PRAGMA foreign_key_check').all();

    return results;
  }

  async function deleteAccountOf(
    name: string,
    outcome: 'complete' | 'errored'
  ) {
    await using workflow = await introspectWorkflow(env.ACCOUNT_DELETION);
    await workflow.modifyAll(async (instance) => {
      await instance.disableRetryDelays();
    });

    expect(await send('DELETE', '/me/account', name)).toEqual({
      status: 204,
      body: null
    });

    const instances = await workflow.get();

    expect(instances).toHaveLength(1);
    await instances[0]?.waitForStatus(outcome);
  }

  it('answers 401 without a signed-in user and starts no deletion', async () => {
    await using workflow = await introspectWorkflow(env.ACCOUNT_DELETION);
    const { fetch } = mockServices();

    expect((await send('DELETE', '/me/account')).status).toBe(401);
    expect((await send('DELETE', '/me/account', 'stranger')).status).toBe(401);
    expect(await workflow.get()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('deletes the account and everything it owns, keeping what others own', async () => {
    const expectedDeletions = await imageDeletionsOf(ids.alice);
    const { identityRequests, imageRequests } = mockServices();

    await deleteAccountOf('alice', 'complete');

    expect(identityRequests).toEqual([
      {
        method: 'POST',
        authorization: `Bearer ${ACCESS_TOKEN}`,
        body: { localId: 'alice', targetProjectId: env.GOOGLE_PROJECT_ID }
      }
    ]);
    expect(sentDeletions(imageRequests)).toEqual(expectedDeletions);

    expect(await foreignKeyViolations()).toEqual([]);
    expect(await aliceRows()).toEqual([]);

    const owned = await db().batch([
      db().select().from(notes).where(eq(notes.userId, ids.alice)),
      db().select().from(notes).where(eq(notes.pinId, fixture.bobPinOnRamen)),
      db().select().from(chapters).where(eq(chapters.userId, ids.alice)),
      db().select().from(comments).where(eq(comments.userId, ids.alice)),
      db().select().from(journeys).where(eq(journeys.userId, ids.alice)),
      db().select().from(journals).where(eq(journals.userId, ids.alice)),
      db().select().from(images).where(eq(images.userId, ids.alice)),
      db()
        .select()
        .from(pushRegistrations)
        .where(eq(pushRegistrations.userId, ids.alice)),
      db()
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, ids.alice)),
      db()
        .select()
        .from(userRevisions)
        .where(eq(userRevisions.userId, ids.alice)),
      db().select().from(bookmarks).where(eq(bookmarks.userId, ids.alice)),
      db()
        .select()
        .from(coauthorships)
        .where(eq(coauthorships.mapId, ids.ramen)),
      db()
        .select()
        .from(coauthorshipInvitations)
        .where(eq(coauthorshipInvitations.inviterId, ids.alice)),
      db()
        .select()
        .from(journalBookmarks)
        .where(eq(journalBookmarks.journalId, 1)),
      db().select().from(votes).where(eq(votes.voterId, ids.alice)),
      db()
        .select()
        .from(votes)
        .where(
          and(eq(votes.votableType, 'Note'), eq(votes.votableId, ids.shoyuNote))
        ),
      db()
        .select()
        .from(comments)
        .where(
          and(
            eq(comments.commentableType, 'Note'),
            eq(comments.commentableId, ids.shoyuNote)
          )
        ),
      db()
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.notifiableType, 'Note'),
            eq(notifications.notifiableId, ids.shoyuNote)
          )
        ),
      db()
        .select()
        .from(notifications)
        .where(eq(notifications.notifiableId, ids.ramen)),
      db()
        .select()
        .from(notifications)
        .where(
          or(
            and(
              eq(notifications.recipientType, 'User'),
              eq(notifications.recipientId, ids.alice)
            ),
            and(
              eq(notifications.notifierType, 'User'),
              eq(notifications.notifierId, ids.alice)
            )
          )
        )
    ]);

    expect(owned.map((rows) => rows.length)).toEqual(owned.map(() => 0));

    const [
      othersOnRamen,
      [bobJourney],
      [bobCheckin],
      [bobChapter],
      [aliceEditOfCafe],
      [aliceEditOfLatte],
      optionsOfAliceEdit,
      [aliceReport],
      [authoredDecision],
      bobsMaps,
      [bobsImage]
    ] = await db().batch([
      db()
        .select({ id: pins.id })
        .from(pins)
        .where(
          or(eq(pins.id, fixture.bobPinOnRamen), eq(pins.mapId, ids.ramen))
        ),
      db()
        .select({ mapId: journeys.mapId })
        .from(journeys)
        .where(eq(journeys.id, fixture.bobJourneyOnRamen)),
      db()
        .select({ pinId: journeyCheckins.pinId, name: journeyCheckins.name })
        .from(journeyCheckins)
        .where(eq(journeyCheckins.id, fixture.bobCheckinOnRamen)),
      db()
        .select({ mapId: chapters.mapId })
        .from(chapters)
        .where(eq(chapters.id, fixture.bobChapterOnRamen)),
      db()
        .select({ userId: mapRevisions.userId })
        .from(mapRevisions)
        .where(eq(mapRevisions.description, 'Edited by Alice')),
      db()
        .select({ userId: pinRevisions.userId })
        .from(pinRevisions)
        .where(eq(pinRevisions.id, fixture.aliceRevisionOfLatte)),
      db()
        .select({
          pinPropertyOptionId: pinRevisionPropertyOptions.pinPropertyOptionId
        })
        .from(pinRevisionPropertyOptions)
        .where(
          eq(
            pinRevisionPropertyOptions.pinRevisionId,
            fixture.aliceRevisionOfLatte
          )
        ),
      db()
        .select({ reporterId: reports.reporterId })
        .from(reports)
        .where(eq(reports.moderatableId, ids.latte)),
      db()
        .select({ authorId: moderationDecisions.authorId })
        .from(moderationDecisions)
        .where(eq(moderationDecisions.id, 4)),
      db().select({ id: maps.id }).from(maps).where(eq(maps.userId, ids.bob)),
      db()
        .select({ id: images.id })
        .from(images)
        .where(eq(images.id, fixture.bobImage))
    ]);

    expect(othersOnRamen).toEqual([]);
    expect(bobJourney).toEqual({ mapId: null });
    expect(bobCheckin).toEqual({ pinId: null, name: 'Bob Stall' });
    expect(bobChapter).toEqual({ mapId: null });
    expect(aliceEditOfCafe).toEqual({ userId: null });
    expect(aliceEditOfLatte).toEqual({ userId: null });
    expect(optionsOfAliceEdit).toEqual([
      { pinPropertyOptionId: fixture.cafeOption }
    ]);
    expect(aliceReport).toEqual({ reporterId: null });
    expect(authoredDecision).toEqual({ authorId: null });
    expect(bobsMaps.map((map) => map.id).sort()).toEqual(
      [ids.removedMap, ids.cafe, ids.reinstatedMap].sort()
    );
    expect(bobsImage).toEqual({ id: fixture.bobImage });
    expect(
      await db()
        .select({ status: pins.status })
        .from(pins)
        .where(eq(pins.id, fixture.aliceDeletedPinOnCafe))
    ).toEqual([{ status: 'deleted' }]);

    const [pinsOnCafe, notesOnCafe, leftPinRevisions] = await db().batch([
      db()
        .select({ id: pins.id, status: pins.status })
        .from(pins)
        .where(inArray(pins.id, [ids.latte, fixture.bobPinLeftToAlice]))
        .orderBy(asc(pins.id)),
      db()
        .select({ pinId: notes.pinId, userId: notes.userId })
        .from(notes)
        .where(inArray(notes.pinId, [ids.latte, fixture.bobPinLeftToAlice]))
        .orderBy(asc(notes.id)),
      db()
        .select({ status: pinRevisions.status, userId: pinRevisions.userId })
        .from(pinRevisions)
        .where(eq(pinRevisions.pinId, fixture.bobPinLeftToAlice))
    ]);

    expect(pinsOnCafe).toEqual([
      { id: ids.latte, status: 'published' },
      { id: fixture.bobPinLeftToAlice, status: 'published' }
    ]);
    expect(notesOnCafe).toEqual([
      { pinId: ids.latte, userId: ids.bob },
      { pinId: fixture.bobPinLeftToAlice, userId: ids.bob }
    ]);
    expect(leftPinRevisions).toEqual([]);

    const [[alicePin], notesOnAlicePin, alicePinRevisions] = await db().batch([
      db()
        .select({ status: pins.status })
        .from(pins)
        .where(eq(pins.id, fixture.alicePinOnCafe)),
      db()
        .select({ userId: notes.userId, status: notes.status })
        .from(notes)
        .where(eq(notes.pinId, fixture.alicePinOnCafe))
        .orderBy(asc(notes.id)),
      db()
        .select({ id: pinRevisions.id })
        .from(pinRevisions)
        .where(eq(pinRevisions.pinId, fixture.alicePinOnCafe))
    ]);

    expect(alicePin).toEqual({ status: 'published' });
    expect(notesOnAlicePin).toEqual([
      { userId: ids.bob, status: 'deleted' },
      { userId: ids.carol, status: 'published' },
      { userId: ids.bob, status: 'published' }
    ]);
    expect(alicePinRevisions).toEqual([]);

    const [[lonePin], notesOnLonePin] = await db().batch([
      db()
        .select({ status: pins.status })
        .from(pins)
        .where(eq(pins.id, fixture.aliceLonePinOnCafe)),
      db()
        .select({ id: notes.id })
        .from(notes)
        .where(eq(notes.pinId, fixture.aliceLonePinOnCafe))
    ]);

    expect(lonePin).toEqual({ status: 'published' });
    expect(notesOnLonePin).toEqual([]);

    const removedNotePinIds = [
      fixture.alicePinWithRemovedNote,
      fixture.carolPinWithRemovedNotes
    ];
    const [pinsWithRemovedNotes, notesOnPinsWithRemovedNotes] =
      await db().batch([
        db()
          .select({ id: pins.id, status: pins.status })
          .from(pins)
          .where(inArray(pins.id, removedNotePinIds))
          .orderBy(pins.id),
        db()
          .select({ pinId: notes.pinId, userId: notes.userId })
          .from(notes)
          .where(inArray(notes.pinId, removedNotePinIds))
      ]);

    expect(pinsWithRemovedNotes).toEqual([
      { id: fixture.alicePinWithRemovedNote, status: 'published' },
      { id: fixture.carolPinWithRemovedNotes, status: 'published' }
    ]);
    expect(notesOnPinsWithRemovedNotes).toEqual([
      { pinId: fixture.carolPinWithRemovedNotes, userId: ids.bob }
    ]);
    expect((await send('GET', '/me/profile', 'alice')).status).toBe(401);
  });

  it('retries a failed image deletion and treats an account already gone from Identity Platform as deleted', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const expectedDeletions = await imageDeletionsOf(ids.bob);
    let imageFailures = 1;
    const { imageRequests } = mockServices({
      identityPlatform: () =>
        Response.json(
          { error: { code: 400, message: 'USER_NOT_FOUND' } },
          { status: 400 }
        ),
      images: () =>
        imageFailures-- > 0
          ? Response.json({ success: false }, { status: 500 })
          : Response.json({ success: true })
    });

    await deleteAccountOf('bob', 'complete');

    expect(imageRequests.length).toBeGreaterThan(expectedDeletions.length);
    expect([...new Set(sentDeletions(imageRequests).map(String))]).toEqual(
      expectedDeletions.map(String)
    );
    expect(warn).toHaveBeenCalledWith(
      'Identity Platform account bob was already deleted'
    );
    expect(await foreignKeyViolations()).toEqual([]);
    expect(
      await db()
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, ids.bob))
    ).toEqual([]);
  });

  it('keeps every record and image while Identity Platform refuses', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const carolImages = await imagesOf(ids.carol);
    const { identityRequests, imageRequests } = mockServices({
      identityPlatform: () =>
        Response.json(
          { error: { code: 403, message: 'PERMISSION_DENIED' } },
          { status: 403 }
        )
    });

    await deleteAccountOf('carol', 'errored');

    expect(identityRequests.length).toBeGreaterThan(1);
    expect(imageRequests).toEqual([]);
    expect(
      await db()
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, ids.carol))
    ).toEqual([{ id: ids.carol }]);
    expect(await imagesOf(ids.carol)).toEqual(carolImages);
  });
});
