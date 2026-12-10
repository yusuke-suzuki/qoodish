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

  it('writes the note of the pin owner like any other', async () => {
    const now = currentTimestamp();
    const { id: pinId } = await db()
      .insert(pins)
      .values({
        mapId: ids.ramen,
        userId: ids.carol,
        name: 'Owned by Carol',
        comment: '',
        latitude: 35,
        longitude: 139,
        createdAt: now,
        updatedAt: now
      })
      .returning({ id: pins.id })
      .get();

    await createNote(db(), {
      pinId,
      authorId: ids.carol,
      body: 'Owner',
      imageIds: []
    });

    expect(
      await db().select().from(notes).where(eq(notes.pinId, pinId))
    ).toMatchObject([{ userId: ids.carol, body: 'Owner' }]);
  });

  it('writes no note of someone the pin owner has blocked', async () => {
    const now = currentTimestamp();
    const editors = await db()
      .insert(coauthorships)
      .values([
        { mapId: ids.cafe, userId: ids.alice, createdAt: now, updatedAt: now },
        { mapId: ids.cafe, userId: ids.carol, createdAt: now, updatedAt: now }
      ])
      .returning({ id: coauthorships.id });
    const pinByAlice = async (name: string) =>
      (
        await db()
          .insert(pins)
          .values({
            mapId: ids.cafe,
            userId: ids.alice,
            name,
            comment: 'By Alice',
            latitude: 35,
            longitude: 135.5,
            createdAt: now,
            updatedAt: now
          })
          .returning({ id: pins.id })
          .get()
      ).id;
    const openPinId = await pinByAlice('Open to Carol');
    const blockedPinId = await pinByAlice('Blocked from Carol');

    await createNote(db(), {
      pinId: openPinId,
      authorId: ids.carol,
      body: 'Before the block',
      imageIds: []
    });

    const block = await db()
      .insert(blocks)
      .values({ blockerId: ids.alice, blockedId: ids.carol, createdAt: now })
      .returning({ id: blocks.id })
      .get();

    await expect(
      createNote(db(), {
        pinId: blockedPinId,
        authorId: ids.carol,
        body: 'Blocked',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(await db().$count(notes, eq(notes.pinId, openPinId))).toBe(1);
    expect(await db().$count(notes, eq(notes.pinId, blockedPinId))).toBe(0);

    await db().delete(blocks).where(eq(blocks.id, block.id));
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
