import { env } from 'cloudflare:test';
import { inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../../db/client.ts';
import { posts } from '../../db/schema.ts';
import { get, idsOf } from '../../test/client.ts';
import { notFound, variants } from '../../test/serialized.ts';
import { at, IMAGE_BASE, ids, seedWorld } from '../../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
});

describe('GET /guest/users', () => {
  it('counts what a user has published, bookmarked and liked', async () => {
    const { status, body } = await get(`/guest/users/${ids.alice}`);

    expect(status).toBe(200);
    expect(JSON.stringify(body)).toBe(
      JSON.stringify({
        id: ids.alice,
        name: 'Alice',
        biography: 'Ramen walker',
        image: variants('alice'),
        image_url: `${IMAGE_BASE}/alice/public`,
        maps_count: 2,
        bookmarked_maps_count: 1,
        pins_count: 2,
        likes_count: 3
      })
    );
  });

  it('answers 404 for an unknown user', async () => {
    expect(await get('/guest/users/999')).toEqual({
      status: 404,
      body: notFound
    });
  });

  it('answers 404 for an id that is not a plain positive integer', async () => {
    for (const path of [
      `/guest/users/${ids.alice}abc`,
      `/guest/users/0x${ids.alice.toString(16)}`,
      `/guest/users/${ids.alice}e0`,
      `/guest/users/%20${ids.alice}`,
      '/guest/users/9007199254740993',
      `/guest/users/${'9'.repeat(400)}`
    ]) {
      expect(await get(path)).toEqual({ status: 404, body: notFound });
    }
  });

  it("lists a user's public maps and chapters", async () => {
    expect(await idsOf(`/guest/users/${ids.alice}/maps`)).toEqual([ids.ramen]);
    expect(await idsOf(`/guest/users/${ids.alice}/chapters`)).toEqual([
      ids.noodleStory
    ]);
  });
});

describe('GET /guest/users/:userId/posts', () => {
  it('pages the posts of a user on public pins, newest first', async () => {
    const path = `/guest/users/${ids.bob}/posts`;
    const db = database(env.DB);
    const added = await db
      .insert(posts)
      .values(
        [ids.shoyu, ids.secretPin].map((pinId, index) => ({
          pinId,
          userId: ids.bob,
          body: 'Bob was here',
          createdAt: at(40 + index),
          updatedAt: at(40 + index)
        }))
      )
      .returning({ id: posts.id });

    try {
      const { body } = await get(path);
      const second = (await get(`${path}?cursor=${body.next_cursor}`)).body;

      expect(body.data).toHaveLength(12);
      expect(body.data[0]).toMatchObject({
        id: added[0]?.id,
        body: 'Bob was here',
        author: { id: ids.bob },
        pin: { id: ids.shoyu, name: 'Shoyu Ramen', map: { id: ids.ramen } }
      });
      expect(body.data[0]).not.toHaveProperty('editable');
      expect(
        second.data.map(({ pin }: { pin: { id: number } }) => pin.id)
      ).toEqual([101, 100, ids.latte]);
      expect(second.next_cursor).toBeNull();
    } finally {
      await db.delete(posts).where(
        inArray(
          posts.id,
          added.map(({ id }) => id)
        )
      );
    }
  });

  it('reads the first of repeated cursors and rejects a malformed one', async () => {
    const path = `/guest/users/${ids.bob}/posts`;
    const firstPage = await get(path);
    const cursor = (firstPage.body as { next_cursor: string }).next_cursor;

    expect(await get(`${path}?cursor=&cursor=${cursor}`)).toEqual(firstPage);
    expect(await get(`${path}?other=%25`)).toEqual(firstPage);
    expect(await get(`${path}?cursor=${cursor}&cursor=%25`)).toEqual(
      await get(`${path}?cursor=${cursor}`)
    );
    expect((await get(`${path}?cursor=%25&cursor=${cursor}`)).status).toBe(400);
  });

  it('answers 404 for an invalid user id before reading the cursor', async () => {
    expect((await get('/guest/users/abc/posts?cursor=%25')).status).toBe(404);
  });
});
