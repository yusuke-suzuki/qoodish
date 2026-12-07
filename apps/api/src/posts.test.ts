import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { currentTimestamp, database } from './db/client.ts';
import { blocks, coauthorships, pins, posts } from './db/schema.ts';
import { createPost } from './posts.ts';
import { ids, seedWorld } from './test/world.ts';

const db = () => database(env.DB);

beforeAll(async () => {
  await seedWorld(env.DB);
});

describe('createPost', () => {
  it('writes no post on a pin deleted before the post lands', async () => {
    await expect(
      createPost(db(), {
        pinId: ids.deletedPin,
        authorId: ids.carol,
        body: 'Too late',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(
      await db().$count(
        posts,
        and(eq(posts.pinId, ids.deletedPin), eq(posts.userId, ids.carol))
      )
    ).toBe(0);
  });

  it('writes no post of someone who cannot edit the map', async () => {
    await expect(
      createPost(db(), {
        pinId: ids.shoyu,
        authorId: ids.bob,
        body: 'Not an editor',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(
      await db().$count(
        posts,
        and(eq(posts.pinId, ids.shoyu), eq(posts.userId, ids.bob))
      )
    ).toBe(0);
  });

  it('writes no post on a pin removed by moderation', async () => {
    await expect(
      createPost(db(), {
        pinId: ids.removedPin,
        authorId: ids.carol,
        body: 'Removed already',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(
      await db().$count(
        posts,
        and(eq(posts.pinId, ids.removedPin), eq(posts.userId, ids.carol))
      )
    ).toBe(0);
  });

  it('writes no post of the pin owner, whose post mirrors the pin', async () => {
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

    await expect(
      createPost(db(), {
        pinId,
        authorId: ids.carol,
        body: 'Owner',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(await db().$count(posts, eq(posts.pinId, pinId))).toBe(0);
  });

  it('writes no post of someone the pin owner has blocked', async () => {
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

    await createPost(db(), {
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
      createPost(db(), {
        pinId: blockedPinId,
        authorId: ids.carol,
        body: 'Blocked',
        imageIds: []
      })
    ).rejects.toThrow();
    expect(await db().$count(posts, eq(posts.pinId, openPinId))).toBe(1);
    expect(await db().$count(posts, eq(posts.pinId, blockedPinId))).toBe(0);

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
