import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor } from '../../cursor.ts';
import { database } from '../../db/client.ts';
import { notes } from '../../db/schema.ts';
import { get, idsOf } from '../../test/client.ts';
import { withEmptyPin } from '../../test/records.ts';
import { seedDave, seedRelations } from '../../test/relations.ts';
import { at, FEED_PIN_COUNT, ids, seedWorld } from '../../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
  await seedRelations(env.DB);
});

describe('GET /v2/pins', () => {
  it('pages the pins of related maps without muted authors', async () => {
    expect(await get('/v2/pins', 'alice')).toMatchObject({
      status: 200,
      body: {
        data: [{ id: ids.secretPin }, { id: ids.shoyu }],
        next_cursor: null
      }
    });
  });

  it('shows a pin once a writer the viewer does not mute has a note on it', async () => {
    const db = database(env.DB);

    expect(await idsOf('/v2/pins', 'alice')).not.toContain(ids.latte);

    const [note] = await db
      .insert(notes)
      .values({
        pinId: ids.latte,
        userId: ids.carol,
        body: 'Carol on Latte',
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: notes.id });

    try {
      expect(await idsOf('/v2/pins', 'alice')).toContain(ids.latte);
    } finally {
      await db.delete(notes).where(eq(notes.id, note?.id ?? 0));
    }
  });

  it('leaves out a pin without notes', async () => {
    await withEmptyPin({ mapId: ids.ramen }, async () => {
      expect(await idsOf('/v2/pins', 'alice')).toEqual([
        ids.secretPin,
        ids.shoyu
      ]);
    });
  });

  it('continues from the cursor', async () => {
    const first = await get('/v2/pins', 'bob');
    const page = first.body as {
      data: { id: number; created_at: string }[];
      next_cursor: string;
    };

    expect(page.data).toHaveLength(12);
    expect(page.next_cursor).toBe(
      encodeCursor({
        createdAt: page.data[11].created_at,
        id: page.data[11].id
      })
    );

    const rest = await get(`/v2/pins?cursor=${page.next_cursor}`, 'bob');
    const restIds = (rest.body as { data: { id: number }[] }).data.map(
      (pin) => pin.id
    );

    expect(restIds).toHaveLength(FEED_PIN_COUNT + 2 - 12);
    expect(restIds.at(-1)).toBe(ids.shoyu);
  });

  it('reads the first of repeated cursors and rejects a malformed one', async () => {
    const first = await get('/v2/pins', 'bob');
    const cursor = (first.body as { next_cursor: string }).next_cursor;

    expect(await get(`/v2/pins?cursor=${cursor}&cursor=%25`, 'bob')).toEqual(
      await get(`/v2/pins?cursor=${cursor}`, 'bob')
    );
    for (const query of ['?cursor=', '?cursor=&cursor=%25', '?other=%25']) {
      expect(await get(`/v2/pins${query}`, 'bob')).toEqual(first);
    }
    for (const query of ['?cursor=%25', `?cursor=%25&cursor=${cursor}`]) {
      expect((await get(`/v2/pins${query}`, 'bob')).status).toBe(400);
    }
  });
});
