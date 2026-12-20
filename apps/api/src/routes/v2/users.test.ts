import { env } from 'cloudflare:test';
import { eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../../db/client.ts';
import { notes } from '../../db/schema.ts';
import { get } from '../../test/client.ts';
import { dave, seedDave, seedRelations } from '../../test/relations.ts';
import { at, ids, seedWorld } from '../../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
  await seedRelations(env.DB);
});

async function allPinIds(path: string): Promise<number[]> {
  const pinIds: number[] = [];
  let cursor: string | null = '';

  do {
    const { status, body } = await get(`${path}?cursor=${cursor}`, 'carol');

    expect(status).toBe(200);
    pinIds.push(...body.data.map(({ id }: { id: number }) => id));
    cursor = body.next_cursor;
  } while (cursor);

  return pinIds;
}

describe('GET /v2/users/:userId/pins', () => {
  it('lists the pins of a user the viewer may see', async () => {
    expect(
      (await get(`/v2/users/${ids.alice}/pins`, 'bob')).body
    ).toMatchObject({ data: [{ id: ids.shoyu }], next_cursor: null });
    expect((await get('/v2/users/999/pins', 'bob')).status).toBe(404);
  });

  it('lists the pins a user wrote notes on that the viewer may see, newest note first', async () => {
    const path = `/v2/users/${ids.bob}/pins`;
    const before = await allPinIds(path);
    const db = database(env.DB);
    const added = await db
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
      expect(await allPinIds(path)).toEqual([ids.shoyu, ...before]);
    } finally {
      await db.delete(notes).where(
        inArray(
          notes.id,
          added.map(({ id }) => id)
        )
      );
    }
  });

  it('leaves out the pins on maps of owners the viewer blocks', async () => {
    const db = database(env.DB);
    const [added] = await db
      .insert(notes)
      .values({
        pinId: ids.shoyu,
        userId: ids.bob,
        body: 'Bob was here',
        createdAt: at(40),
        updatedAt: at(40)
      })
      .returning({ id: notes.id });

    try {
      const path = `/v2/users/${ids.bob}/pins`;
      const first = async (caller: 'carol' | 'dave') =>
        (await get(path, caller)).body.data[0].id;

      expect(await first('carol')).toBe(ids.shoyu);
      expect(await first('dave')).not.toBe(ids.shoyu);
      expect(
        (await get(`/v2/users/${dave.id}/pins`, 'dave')).body
      ).toMatchObject({ data: [{ id: dave.pin }] });
    } finally {
      await db.delete(notes).where(eq(notes.id, added?.id ?? 0));
    }
  });

  it('reads the first of repeated cursors and rejects a malformed one', async () => {
    const path = `/v2/users/${ids.alice}/pins`;
    const first = await get(path, 'bob');

    for (const query of ['?cursor=', '?cursor=&cursor=%25', '?other=%25']) {
      expect(await get(`${path}${query}`, 'bob')).toEqual(first);
    }
    for (const query of ['?cursor=%25', '?cursor=%25&cursor=']) {
      expect((await get(`${path}${query}`, 'bob')).status).toBe(400);
    }
  });

  it('answers 404 for an unknown user before reading the cursor', async () => {
    expect((await get('/v2/users/999/pins?cursor=%25', 'bob')).status).toBe(
      404
    );
  });
});
