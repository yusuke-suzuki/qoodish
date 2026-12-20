import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { currentTimestamp, database } from './db/client.ts';
import { blocks, coauthorships, notes, pins } from './db/schema.ts';
import { createNote } from './notes.ts';
import { ids, seedWorld } from './test/world.ts';

const db = () => database(env.DB);

beforeAll(async () => {
  await seedWorld(env.DB);
});

describe('createPost', () => {
  it('writes no note on a pin deleted before the note lands', async () => {
    await expect(
      createNote(db(), {
        pinId: ids.deletedPin,
        authorId: ids.carol,
        body: 'Too late',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(
      await db().$count(
        notes,
        and(eq(notes.pinId, ids.deletedPin), eq(notes.userId, ids.carol))
      )
    ).toBe(0);
  });

  it('writes no note of someone who cannot edit the map', async () => {
    await expect(
      createNote(db(), {
        pinId: ids.shoyu,
        authorId: ids.bob,
        body: 'Not an editor',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(
      await db().$count(
        notes,
        and(eq(notes.pinId, ids.shoyu), eq(notes.userId, ids.bob))
      )
    ).toBe(0);
  });

  it('writes no note on a pin removed by moderation', async () => {
    await expect(
      createNote(db(), {
        pinId: ids.removedPin,
        authorId: ids.carol,
        body: 'Removed already',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(
      await db().$count(
        notes,
        and(eq(notes.pinId, ids.removedPin), eq(notes.userId, ids.carol))
      )
    ).toBe(0);
  });

  it("follows the map owner's block, not that of whoever placed the pin", async () => {
    const now = currentTimestamp();
    const editors = await db()
      .insert(coauthorships)
      .values([
        { mapId: ids.cafe, userId: ids.alice, createdAt: now, updatedAt: now },
        { mapId: ids.cafe, userId: ids.carol, createdAt: now, updatedAt: now }
      ])
      .returning({ id: coauthorships.id });
    const { id: pinId } = await db()
      .insert(pins)
      .values({
        mapId: ids.cafe,
        name: 'Placed by Alice',
        latitude: 35,
        longitude: 135.5,
        createdAt: now,
        updatedAt: now
      })
      .returning({ id: pins.id })
      .get();
    const write = (body: string) =>
      createNote(db(), { pinId, authorId: ids.carol, body, imageIds: [] });

    const coauthorBlock = await db()
      .insert(blocks)
      .values({ blockerId: ids.alice, blockedId: ids.carol, createdAt: now })
      .returning({ id: blocks.id })
      .get();

    await write('Despite a coauthor');

    const ownerBlock = await db()
      .insert(blocks)
      .values({ blockerId: ids.bob, blockedId: ids.carol, createdAt: now })
      .returning({ id: blocks.id })
      .get();

    await expect(write('Blocked by the owner')).rejects.toThrow();
    expect(
      await db()
        .select({ body: notes.body })
        .from(notes)
        .where(eq(notes.pinId, pinId))
    ).toEqual([{ body: 'Despite a coauthor' }]);

    await db()
      .delete(blocks)
      .where(inArray(blocks.id, [coauthorBlock.id, ownerBlock.id]));
    await db()
      .delete(coauthorships)
      .where(
        inArray(
          coauthorships.id,
          editors.map(({ id }) => id)
        )
      );
  });
});
