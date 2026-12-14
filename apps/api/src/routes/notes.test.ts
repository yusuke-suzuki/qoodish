import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor } from '../cursor.ts';
import { database } from '../db/client.ts';
import { blocks, notes } from '../db/schema.ts';
import { get, send } from '../test/client.ts';
import { dave, seedDave, seedRelations } from '../test/relations.ts';
import { at, FEED_PIN_COUNT, ids, seedWorld } from '../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
  await seedRelations(env.DB);
});

const db = () => database(env.DB);

async function noteOn(pinId: number): Promise<number> {
  const [note] = await db()
    .select({ id: notes.id })
    .from(notes)
    .where(eq(notes.pinId, pinId));

  return note?.id ?? 0;
}

type FeedPage = {
  data: { id: number; created_at: string; pin: { id: number } }[];
  next_cursor: string | null;
};

async function feedPinIds(user: 'alice' | 'carol'): Promise<number[]> {
  return ((await get('/notes', user)).body as FeedPage).data.map(
    ({ pin }) => pin.id
  );
}

describe('GET /notes', () => {
  it('pages the notes on pins of related maps without muted authors', async () => {
    expect(await get('/notes', 'alice')).toMatchObject({
      status: 200,
      body: {
        data: [
          { pin: { id: ids.secretPin, name: 'Secret Shoyu' } },
          {
            id: ids.shoyuNote,
            body: 'Notes on Shoyu Ramen',
            liked: false,
            likes_count: 2,
            pin: { id: ids.shoyu, name: 'Shoyu Ramen', map: { id: ids.ramen } }
          }
        ],
        next_cursor: null
      }
    });
  });

  it('puts a new note on an older pin first', async () => {
    const posted = await send('POST', `/pins/${ids.shoyu}/notes`, 'carol', {
      body: 'Second visit'
    });
    const carolNote = posted.body.notes.find(
      (note: { author: { id: number } }) => note.author.id === ids.carol
    ).id as number;

    try {
      const page = (await get('/notes', 'alice')).body as FeedPage;

      expect(page.data.map(({ id, pin }) => [id, pin.id])).toEqual([
        [carolNote, ids.shoyu],
        [await noteOn(ids.secretPin), ids.secretPin],
        [ids.shoyuNote, ids.shoyu]
      ]);
    } finally {
      await send('DELETE', `/pins/${ids.shoyu}/notes/${carolNote}`, 'carol');
    }
  });

  it("leaves out the viewer's own note on a pin whose author blocks the viewer", async () => {
    const created = await send('POST', `/maps/${ids.ramen}/pins`, 'carol', {
      name: 'Tantanmen',
      comment: 'Sesame and chili',
      latitude: 35.6,
      longitude: 139.6
    });
    const posted = await send(
      'POST',
      `/pins/${created.body.id}/notes`,
      'alice',
      {
        body: 'Too spicy'
      }
    );

    expect(posted.status).toBe(200);

    await db()
      .insert(blocks)
      .values({ blockerId: ids.carol, blockedId: ids.alice, createdAt: at(2) });

    try {
      expect(await feedPinIds('alice')).not.toContain(created.body.id);
      expect(await feedPinIds('carol')).toContain(created.body.id);
    } finally {
      await db()
        .delete(blocks)
        .where(
          and(eq(blocks.blockerId, ids.carol), eq(blocks.blockedId, ids.alice))
        );
      await send(
        'DELETE',
        `/pins/${created.body.id}/notes/${posted.body.notes.at(-1)?.id}`,
        'alice'
      );
      await send(
        'DELETE',
        `/pins/${created.body.id}/notes/${posted.body.notes[0]?.id}`,
        'carol'
      );
      await send('DELETE', `/pins/${created.body.id}`, 'carol');
    }
  });

  it('continues from the cursor', async () => {
    const page = (await get('/notes', 'bob')).body as FeedPage;
    const last = page.data[11];

    expect(page.data).toHaveLength(12);
    expect(page.next_cursor).toBe(
      encodeCursor({ createdAt: last?.created_at ?? '', id: last?.id ?? 0 })
    );

    const rest = (await get(`/notes?cursor=${page.next_cursor}`, 'bob'))
      .body as FeedPage;

    expect(rest.data).toHaveLength(FEED_PIN_COUNT + 2 - 12);
    expect(rest.data.at(-1)?.id).toBe(ids.shoyuNote);
    expect(rest.next_cursor).toBeNull();
  });

  it('rejects a malformed cursor', async () => {
    expect((await get('/notes?cursor=%25', 'bob')).status).toBe(400);
  });
});

describe('GET /notes/:id', () => {
  it('serializes a note with the viewer state and its pin', async () => {
    expect(await get(`/notes/${ids.shoyuNote}`, 'carol')).toMatchObject({
      status: 200,
      body: {
        id: ids.shoyuNote,
        author: { id: ids.alice, blocking: false, muting: false },
        body: 'Notes on Shoyu Ramen',
        images: [{ id: ids.shoyuImage }, { id: ids.shoyuSecondImage }],
        comments: [{ id: ids.pinComment, pin_id: ids.shoyu }],
        editable: false,
        liked: true,
        likes_count: 2,
        pin: {
          id: ids.shoyu,
          name: 'Shoyu Ramen',
          latitude: 35.7,
          longitude: 139.7,
          property_option_ids: [ids.sweet, ids.salty].sort((a, b) => a - b),
          map: { id: ids.ramen, name: 'Tokyo Ramen', private: false }
        }
      }
    });
  });

  it('answers 404 for a note withdrawn from a pin that is still shown', async () => {
    const [withdrawn] = await db()
      .insert(notes)
      .values({
        pinId: ids.shoyu,
        userId: ids.carol,
        body: 'Withdrawn',
        status: 'deleted',
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: notes.id });

    try {
      expect((await get(`/notes/${withdrawn?.id}`, 'alice')).status).toBe(404);
    } finally {
      await db()
        .delete(notes)
        .where(eq(notes.id, withdrawn?.id ?? 0));
    }
  });

  it('answers 404 for a note the viewer may not see', async () => {
    const [deleted, removed, secret, blocked] = await Promise.all(
      [
        [await noteOn(ids.deletedPin), 'alice'],
        [await noteOn(ids.removedPin), 'alice'],
        [await noteOn(ids.secretPin), 'bob'],
        [await noteOn(dave.pin), 'alice']
      ].map(([noteId, user]) =>
        get(`/notes/${noteId}`, user as 'alice' | 'bob')
      )
    );

    expect(
      [deleted, removed, secret, blocked].map(({ status }) => status)
    ).toEqual([404, 404, 404, 404]);
  });

  it('opens a note of a muted user for the muter', async () => {
    expect(
      (await get(`/notes/${await noteOn(ids.latte)}`, 'alice')).status
    ).toBe(200);
  });
});
