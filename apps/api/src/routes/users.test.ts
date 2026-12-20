import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client.ts';
import {
  blocks,
  bookmarks,
  coauthorshipInvitations,
  coauthorships,
  journalBookmarks,
  journalRevisions,
  mapRevisions,
  mutes,
  notes,
  pins
} from '../db/schema.ts';
import { get, idsOf, send, sendEmptyJson } from '../test/client.ts';
import { accountOf } from '../test/records.ts';
import { dave, seedDave, seedRelations } from '../test/relations.ts';
import { alice, notFound } from '../test/serialized.ts';
import { at, ids, seedWorld } from '../test/world.ts';

const ALICE_JOURNAL = 1;

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
});

const db = () => database(env.DB);

describe('POST /users', () => {
  it('creates the user with a revision, a private map and a journal', async () => {
    const { status, body } = await send(
      'POST',
      '/users',
      { sub: 'eve', name: 'Eve', email: 'eve@example.com' },
      undefined,
      'ja-JP'
    );
    const account = await accountOf('eve');

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: account?.user.id,
      uid: 'eve',
      name: 'Eve',
      biography: null,
      image: null,
      image_url: '',
      maps_count: 1,
      bookmarked_maps_count: 0,
      pins_count: 0,
      push_notification: {
        coauthor_invited: true,
        liked: true,
        comment: true,
        published: true
      }
    });
    expect(account?.user).toMatchObject({
      email: 'eve@example.com',
      locale: 'ja',
      currentRevisionId: account?.revisions[0]?.id
    });
    expect(account?.revisions).toMatchObject([
      { name: 'Eve', biography: null }
    ]);

    const [map] = account?.maps ?? [];
    const [mapRevision] = await db()
      .select()
      .from(mapRevisions)
      .where(eq(mapRevisions.mapId, map?.id ?? 0));

    expect(map).toMatchObject({
      name: "Eve's map",
      description: "Eve's map.",
      private: true,
      status: 'published',
      currentRevisionId: mapRevision?.id
    });
    expect(mapRevision).toMatchObject({
      name: "Eve's map",
      private: true,
      userId: account?.user.id
    });

    const [journal] = account?.journals ?? [];
    const [journalRevision] = await db()
      .select()
      .from(journalRevisions)
      .where(eq(journalRevisions.journalId, journal?.id ?? 0));

    expect(journal).toMatchObject({
      title: "Eve's journal",
      currentRevisionId: journalRevision?.id
    });
  });

  it('refreshes the email and locale of an existing user and nothing else', async () => {
    const before = await accountOf('eve');
    const { status, body } = await send('POST', '/users', {
      sub: 'eve',
      name: 'Renamed',
      email: 'eve@example.org'
    });
    const after = await accountOf('eve');

    expect(status).toBe(200);
    expect(body).toMatchObject({ id: before?.user.id, name: 'Eve' });
    expect(after?.user).toMatchObject({
      email: 'eve@example.org',
      locale: 'en'
    });
    expect(after?.revisions).toHaveLength(1);
    expect(after?.maps).toHaveLength(1);
  });

  it('keeps a display name of up to 50 characters whole', async () => {
    const name = 'Bartholomew Montgomery-Fitzgerald';
    const { status } = await send('POST', '/users', { sub: 'long', name });
    const account = await accountOf('long');

    expect(status).toBe(200);
    expect(account?.user.name).toBe(name);
    expect(account?.maps[0]?.name).toBe('Bartholomew Montgomery-Fitz...');
    expect(account?.journals[0]?.title).toBe(`${name}'s journal`);
  });

  it('cuts a longer display name to the 50 characters a profile name holds', async () => {
    const { status } = await send('POST', '/users', {
      sub: 'longer',
      name: 'Bartholomew Montgomery-Fitzgerald of Ravensworth Castle'
    });
    const account = await accountOf('longer');

    expect(status).toBe(200);
    expect(account?.user.name).toBe(
      'Bartholomew Montgomery-Fitzgerald of Ravensworth C'
    );
  });

  it('creates the user with the name the request chooses', async () => {
    const chosen = await send(
      'POST',
      '/users',
      { sub: 'frank' },
      {
        name: 'Frank'
      }
    );
    const overridden = await send(
      'POST',
      '/users',
      { sub: 'grace', name: 'Grace Google' },
      { name: 'Grace' }
    );

    expect(chosen).toMatchObject({ status: 200, body: { name: 'Frank' } });
    expect((await accountOf('frank'))?.maps[0]?.name).toBe("Frank's map");
    expect(overridden).toMatchObject({ status: 200, body: { name: 'Grace' } });
  });

  it('takes an empty JSON request body as choosing nothing', async () => {
    const { status, body } = await sendEmptyJson('POST', '/users', {
      sub: 'heidi',
      name: 'Heidi'
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Heidi' });
  });

  it('keeps the name of an existing user whatever the request chooses', async () => {
    const { status, body } = await send('POST', '/users', 'eve', {
      name: 'Renamed'
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Eve' });
    expect((await accountOf('eve'))?.revisions).toHaveLength(1);
  });

  it('answers 422 and creates nothing for a blank or long chosen name', async () => {
    expect(
      await send('POST', '/users', { sub: 'blank' }, { name: '  ' })
    ).toEqual({
      status: 422,
      body: {
        title: 'Name is required.',
        status: 422,
        detail: 'Name is required.',
        type: 'tag:qoodish.com,2026:user_name_required'
      }
    });
    expect(
      await send('POST', '/users', { sub: 'blank' }, { name: 'a'.repeat(51) })
    ).toEqual({
      status: 422,
      body: {
        title: 'Name is too long. (Max: 50)',
        status: 422,
        detail: 'Name is too long. (Max: 50)',
        type: 'tag:qoodish.com,2026:user_name_exceed'
      }
    });
    expect(await accountOf('blank')).toBeUndefined();
  });

  it('answers 422 and creates nothing without a name', async () => {
    const { status, body } = await send('POST', '/users', {
      sub: 'nameless',
      name: undefined
    });

    expect(status).toBe(422);
    expect(body).toEqual({
      title: 'Name is required.',
      status: 422,
      detail: 'Name is required.',
      type: 'tag:qoodish.com,2026:user_name_required'
    });
    expect(await accountOf('nameless')).toBeUndefined();
  });
});

describe('POST/DELETE /users/:userId/block', () => {
  it('blocks a user once and drops what ties the two together', async () => {
    await send('POST', `/journals/${ALICE_JOURNAL}/bookmark`, 'bob');
    await db()
      .insert(coauthorships)
      .values({
        mapId: ids.cafe,
        userId: ids.alice,
        createdAt: at(30),
        updatedAt: at(30)
      });
    await db()
      .insert(coauthorshipInvitations)
      .values([
        {
          id: 1,
          mapId: ids.ramen,
          inviterId: ids.alice,
          inviteeId: ids.bob,
          createdAt: at(30),
          updatedAt: at(30)
        },
        {
          id: 2,
          mapId: ids.ramen,
          inviterId: ids.carol,
          inviteeId: ids.bob,
          createdAt: at(30),
          updatedAt: at(30)
        }
      ]);

    const blocked = await send('POST', `/users/${ids.bob}/block`, 'alice');
    const again = await send('POST', `/users/${ids.bob}/block`, 'alice');
    const remaining = await db().select().from(bookmarks);
    const invitations = await db()
      .select({ status: coauthorshipInvitations.status })
      .from(coauthorshipInvitations);

    expect(blocked).toMatchObject({
      status: 200,
      body: { id: ids.bob, blocking: true, blocked_by: false, muting: false }
    });
    expect(again.body.blocking).toBe(true);
    expect(
      await db()
        .select()
        .from(blocks)
        .where(
          and(eq(blocks.blockerId, ids.alice), eq(blocks.blockedId, ids.bob))
        )
    ).toHaveLength(1);
    expect(
      remaining.map(({ mapId, userId }) => ({ mapId, userId }))
    ).not.toContainEqual({ mapId: ids.ramen, userId: ids.bob });
    expect(
      remaining.map(({ mapId, userId }) => ({ mapId, userId }))
    ).not.toContainEqual({ mapId: ids.cafe, userId: ids.alice });
    expect(
      remaining.map(({ mapId, userId }) => ({ mapId, userId }))
    ).toContainEqual({ mapId: ids.cafe, userId: ids.carol });
    expect(await db().select().from(journalBookmarks)).toEqual([]);
    expect(
      await db()
        .select()
        .from(coauthorships)
        .where(eq(coauthorships.mapId, ids.cafe))
    ).toEqual([]);
    expect(invitations.map(({ status }) => status)).toEqual([2, 2]);
  });

  it('keeps the blocked user from bookmarking', async () => {
    const map = await send('POST', `/maps/${ids.ramen}/bookmark`, 'bob');
    const journal = await send(
      'POST',
      `/journals/${ALICE_JOURNAL}/bookmark`,
      'bob'
    );

    expect(map).toMatchObject({
      status: 422,
      body: {
        detail:
          'You cannot bookmark a map by an account you have blocked or that has blocked you.'
      }
    });
    expect(journal.body.detail).toBe(
      'You cannot bookmark the journal of an account you have blocked or that has blocked you.'
    );
  });

  it('keeps the blocker from bookmarking either', async () => {
    const map = await send('POST', `/maps/${ids.cafe}/bookmark`, 'alice');

    expect(map).toMatchObject({
      status: 422,
      body: {
        detail:
          'You cannot bookmark a map by an account you have blocked or that has blocked you.'
      }
    });
  });

  it('lifts the block by deleting it', async () => {
    const lifted = await send('DELETE', `/users/${ids.bob}/block`, 'alice');
    const again = await send('DELETE', `/users/${ids.bob}/block`, 'alice');
    const never = await send('DELETE', `/users/${ids.carol}/block`, 'alice');

    expect(lifted).toMatchObject({ status: 200, body: { blocking: false } });
    expect(again.body.blocking).toBe(false);
    expect(never).toMatchObject({ status: 200, body: { blocking: false } });
    expect(
      await db()
        .select()
        .from(blocks)
        .where(
          and(eq(blocks.blockerId, ids.alice), eq(blocks.blockedId, ids.bob))
        )
    ).toEqual([]);
  });

  it('keeps one block when the same pair is blocked at once', async () => {
    const answers = await Promise.all([
      send('POST', `/users/${ids.carol}/block`, 'alice'),
      send('POST', `/users/${ids.carol}/block`, 'alice')
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(
      await db()
        .select()
        .from(blocks)
        .where(
          and(eq(blocks.blockerId, ids.alice), eq(blocks.blockedId, ids.carol))
        )
    ).toHaveLength(1);

    await send('DELETE', `/users/${ids.carol}/block`, 'alice');
  });

  it('answers 422 on the user themselves and 404 on an unknown user', async () => {
    const self = await send('POST', `/users/${ids.alice}/block`, 'alice');

    expect(self).toMatchObject({
      status: 422,
      body: { detail: 'Account is your own and cannot be blocked.' }
    });
    expect((await send('POST', '/users/999/block', 'alice')).status).toBe(404);
  });
});

describe('POST/DELETE /users/:userId/mute', () => {
  it('mutes a user once and lifts the mute by deleting it', async () => {
    const muted = await send('POST', `/users/${ids.bob}/mute`, 'carol');

    await send('POST', `/users/${ids.bob}/mute`, 'carol');

    const mutesWhileMuted = await db().select().from(mutes);
    const lifted = await send('DELETE', `/users/${ids.bob}/mute`, 'carol');
    const self = await send('POST', `/users/${ids.carol}/mute`, 'carol');

    expect(muted).toMatchObject({ status: 200, body: { muting: true } });
    expect(mutesWhileMuted).toHaveLength(1);
    expect(lifted.body.muting).toBe(false);
    expect(await db().select().from(mutes)).toEqual([]);
    expect(self).toMatchObject({
      status: 422,
      body: { detail: 'Account is your own and cannot be muted.' }
    });
    expect((await send('POST', '/users/999/mute', 'carol')).status).toBe(404);
  });

  it('keeps one mute when the same pair is muted at once', async () => {
    const answers = await Promise.all([
      send('POST', `/users/${ids.alice}/mute`, 'carol'),
      send('POST', `/users/${ids.alice}/mute`, 'carol')
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(
      await db()
        .select()
        .from(mutes)
        .where(and(eq(mutes.muterId, ids.carol), eq(mutes.mutedId, ids.alice)))
    ).toHaveLength(1);

    await send('DELETE', `/users/${ids.alice}/mute`, 'carol');
  });
});

describe('users', () => {
  beforeAll(async () => {
    await seedRelations(env.DB);
  });

  it('serializes the profile with the viewer relation', async () => {
    expect(await get(`/users/${dave.id}`, 'alice')).toEqual({
      status: 200,
      body: {
        id: dave.id,
        uid: 'dave',
        name: 'Dave',
        biography: null,
        image: null,
        image_url: '',
        maps_count: 1,
        bookmarked_maps_count: 0,
        pins_count: 1,
        blocking: false,
        blocked_by: true,
        muting: false
      }
    });
    expect((await get(`/users/${ids.bob}`, 'alice')).body).toMatchObject({
      blocking: false,
      blocked_by: false,
      muting: true
    });
  });

  it('counts the visible pins the user has a published note on', async () => {
    const db = database(env.DB);
    const added = await db
      .insert(notes)
      .values(
        [
          { pinId: ids.shoyu, status: 'published' },
          { pinId: ids.latte, status: 'deleted' },
          { pinId: ids.deletedPin, status: 'published' },
          { pinId: ids.removedPin, status: 'published' }
        ].map(({ pinId, status }) => ({
          pinId,
          userId: dave.id,
          body: 'Dave was here',
          status,
          createdAt: at(40),
          updatedAt: at(40)
        }))
      )
      .returning({ id: notes.id });

    try {
      expect((await get(`/users/${dave.id}`, 'bob')).body).toMatchObject({
        pins_count: 2
      });
    } finally {
      await db.delete(notes).where(
        inArray(
          notes.id,
          added.map(({ id }) => id)
        )
      );
    }
  });

  it('searches users except those who block the viewer', async () => {
    expect(await get('/users?q=Dave', 'bob')).toEqual({
      status: 200,
      body: [{ id: dave.id, name: 'Dave', image: null, image_url: '' }]
    });
    expect(await get('/users?q=Dave', 'alice')).toEqual({
      status: 200,
      body: []
    });
    expect(await get('/users', 'alice')).toEqual({ status: 200, body: [] });
  });

  it('searches users by the first non-blank q only', async () => {
    expect(await idsOf('/users?q=Dave&q=zzzz', 'bob')).toEqual([dave.id]);
    for (const query of ['?q=zzzz&q=Dave', '?q=', '?q=%20', '?other=Dave']) {
      expect(await get(`/users${query}`, 'bob')).toEqual({
        status: 200,
        body: []
      });
    }
  });

  it('lists the maps and chapters of a user the viewer may see', async () => {
    expect(await idsOf(`/users/${ids.alice}/maps`, 'bob')).toEqual([ids.ramen]);
    expect(await idsOf(`/users/${ids.alice}/maps`, 'alice')).toEqual([
      ids.secret,
      ids.ramen
    ]);
    expect(await idsOf(`/users/${dave.id}/chapters`, 'alice')).toEqual([]);
    expect(await idsOf(`/users/${dave.id}/chapters`, 'bob')).toEqual([
      dave.chapter
    ]);
    expect(await get('/users/999/maps', 'bob')).toEqual({
      status: 404,
      body: notFound
    });
  });

  it('serializes a journal unless its author blocks the viewer', async () => {
    expect(await get(`/users/${ids.alice}/journal`, 'bob')).toEqual({
      status: 200,
      body: {
        id: 1,
        title: "Alice's journal",
        description: null,
        author: alice,
        chapters_count: 2,
        editable: false,
        bookmarking: true,
        created_at: at(1),
        updated_at: at(1)
      }
    });
    expect((await get('/journals/1', 'alice')).body).toMatchObject({
      editable: true,
      bookmarking: false
    });
    expect((await get(`/journals/${dave.journal}`, 'alice')).status).toBe(404);
    expect((await get(`/users/${dave.id}/journal`, 'alice')).status).toBe(404);
  });
});

describe('GET /users/:userId/notes', () => {
  async function allNoteIds(path: string): Promise<number[]> {
    const noteIds: number[] = [];
    let cursor: string | null = '';

    do {
      const { status, body } = await get(`${path}?cursor=${cursor}`, 'carol');

      expect(status).toBe(200);
      noteIds.push(...body.data.map(({ id }: { id: number }) => id));
      cursor = body.next_cursor;
    } while (cursor);

    return noteIds;
  }

  it('lists the notes of a user on pins the viewer may see, newest first', async () => {
    const path = `/users/${ids.bob}/notes`;
    const before = await allNoteIds(path);
    const added = await db()
      .insert(notes)
      .values(
        [
          { pinId: ids.shoyu, minute: 40, status: 'published' },
          { pinId: ids.secretPin, minute: 41, status: 'published' },
          { pinId: ids.removedPin, minute: 42, status: 'published' },
          { pinId: ids.shoyu, minute: 43, status: 'deleted' }
        ].map(({ pinId, minute, status }) => ({
          pinId,
          userId: ids.bob,
          body: `Note ${minute}`,
          status,
          createdAt: at(minute),
          updatedAt: at(minute)
        }))
      )
      .returning({ id: notes.id });

    try {
      expect(before.length).toBeGreaterThan(12);
      expect(await allNoteIds(path)).toEqual([added[0]?.id, ...before]);
      expect((await get(path, 'carol')).body.data[0]).toMatchObject({
        id: added[0]?.id,
        body: 'Note 40',
        author: { id: ids.bob },
        editable: false,
        pin: { id: ids.shoyu, name: 'Shoyu Ramen', map: { id: ids.ramen } }
      });
    } finally {
      await db()
        .delete(notes)
        .where(
          inArray(
            notes.id,
            added.map(({ id }) => id)
          )
        );
    }
  });

  it('leaves out the notes on maps of owners the viewer blocks, but not on their own profile', async () => {
    const [pin] = await db()
      .insert(pins)
      .values({
        mapId: ids.cafe,
        name: 'Tantanmen',
        latitude: 35,
        longitude: 139,
        status: 'published',
        createdAt: at(40),
        updatedAt: at(40)
      })
      .returning({ id: pins.id });
    const [carolNote, bobNote] = await db()
      .insert(notes)
      .values(
        [ids.carol, ids.bob].map((userId, index) => ({
          pinId: pin?.id ?? 0,
          userId,
          body: 'Sesame and chili',
          createdAt: at(41 + index),
          updatedAt: at(41 + index)
        }))
      )
      .returning({ id: notes.id });

    await db()
      .insert(blocks)
      .values({ blockerId: ids.alice, blockedId: ids.bob, createdAt: at(2) });

    try {
      expect((await idsOf(`/users/${ids.carol}/notes`, 'carol'))[0]).toBe(
        carolNote?.id
      );
      expect(await idsOf(`/users/${ids.carol}/notes`, 'alice')).not.toContain(
        carolNote?.id
      );
      expect((await idsOf(`/users/${ids.bob}/notes`, 'alice'))[0]).toBe(
        bobNote?.id
      );
    } finally {
      await db()
        .delete(blocks)
        .where(
          and(eq(blocks.blockerId, ids.alice), eq(blocks.blockedId, ids.bob))
        );
      await db()
        .delete(notes)
        .where(eq(notes.pinId, pin?.id ?? 0));
      await db()
        .delete(pins)
        .where(eq(pins.id, pin?.id ?? 0));
    }
  });

  it('lists no notes of a user who blocks the viewer', async () => {
    const [added] = await db()
      .insert(notes)
      .values({
        pinId: ids.shoyu,
        userId: ids.bob,
        body: 'Bob was here',
        createdAt: at(40),
        updatedAt: at(40)
      })
      .returning({ id: notes.id });

    await db()
      .insert(blocks)
      .values({ blockerId: ids.bob, blockedId: ids.carol, createdAt: at(2) });

    try {
      expect((await idsOf(`/users/${ids.bob}/notes`, 'alice'))[0]).toBe(
        added?.id
      );
      expect(await idsOf(`/users/${ids.bob}/notes`, 'carol')).toEqual([]);
    } finally {
      await db()
        .delete(blocks)
        .where(
          and(eq(blocks.blockerId, ids.bob), eq(blocks.blockedId, ids.carol))
        );
      await db()
        .delete(notes)
        .where(eq(notes.id, added?.id ?? 0));
    }
  });

  it('lists the notes of a user the viewer mutes or blocks', async () => {
    const [added] = await db()
      .insert(notes)
      .values({
        pinId: ids.shoyu,
        userId: ids.bob,
        body: 'Bob was here',
        createdAt: at(40),
        updatedAt: at(40)
      })
      .returning({ id: notes.id });
    const path = `/users/${ids.bob}/notes`;
    const relations = [
      db()
        .insert(mutes)
        .values({
          muterId: ids.carol,
          mutedId: ids.bob,
          createdAt: at(2)
        }),
      db()
        .insert(blocks)
        .values({
          blockerId: ids.carol,
          blockedId: ids.bob,
          createdAt: at(2)
        })
    ];

    try {
      for (const relation of relations) {
        await relation;

        expect((await idsOf(path, 'carol'))[0]).toBe(added?.id);
      }
    } finally {
      await db()
        .delete(mutes)
        .where(and(eq(mutes.muterId, ids.carol), eq(mutes.mutedId, ids.bob)));
      await db()
        .delete(blocks)
        .where(
          and(eq(blocks.blockerId, ids.carol), eq(blocks.blockedId, ids.bob))
        );
      await db()
        .delete(notes)
        .where(eq(notes.id, added?.id ?? 0));
    }
  });

  it('reads the first of repeated cursors and rejects a malformed one', async () => {
    const path = `/users/${ids.alice}/notes`;
    const first = await get(path, 'bob');

    expect(first.status).toBe(200);
    for (const query of ['?cursor=', '?cursor=&cursor=%25', '?other=%25']) {
      expect(await get(`${path}${query}`, 'bob')).toEqual(first);
    }
    for (const query of ['?cursor=%25', '?cursor=%25&cursor=']) {
      expect((await get(`${path}${query}`, 'bob')).status).toBe(400);
    }
  });

  it('answers 404 for an unknown user before reading the cursor', async () => {
    expect((await get('/users/999/notes?cursor=%25', 'bob')).status).toBe(404);
  });
});
