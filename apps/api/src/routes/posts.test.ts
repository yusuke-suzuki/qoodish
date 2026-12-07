import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor } from '../cursor.ts';
import { database } from '../db/client.ts';
import { blocks, posts } from '../db/schema.ts';
import { get, send } from '../test/client.ts';
import { dave, seedDave, seedRelations } from '../test/relations.ts';
import { at, FEED_PIN_COUNT, ids, seedWorld } from '../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
  await seedRelations(env.DB);
});

const db = () => database(env.DB);

async function postOn(pinId: number): Promise<number> {
  const [post] = await db()
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.pinId, pinId));

  return post?.id ?? 0;
}

type FeedPage = {
  data: { id: number; created_at: string; pin: { id: number } }[];
  next_cursor: string | null;
};

async function feedPinIds(user: 'alice' | 'carol'): Promise<number[]> {
  return ((await get('/posts', user)).body as FeedPage).data.map(
    ({ pin }) => pin.id
  );
}

describe('GET /posts', () => {
  it('pages the posts on pins of related maps without muted authors', async () => {
    expect(await get('/posts', 'alice')).toMatchObject({
      status: 200,
      body: {
        data: [
          { pin: { id: ids.secretPin, name: 'Secret Shoyu' } },
          {
            id: ids.shoyuPost,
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

  it('puts a new post on an older pin first', async () => {
    const posted = await send('POST', `/pins/${ids.shoyu}/posts`, 'carol', {
      body: 'Second visit'
    });
    const carolPost = posted.body.posts.find(
      (post: { author: { id: number } }) => post.author.id === ids.carol
    ).id as number;

    try {
      const page = (await get('/posts', 'alice')).body as FeedPage;

      expect(page.data.map(({ id, pin }) => [id, pin.id])).toEqual([
        [carolPost, ids.shoyu],
        [await postOn(ids.secretPin), ids.secretPin],
        [ids.shoyuPost, ids.shoyu]
      ]);
    } finally {
      await send('DELETE', `/pins/${ids.shoyu}/posts/${carolPost}`, 'carol');
    }
  });

  it("leaves out the viewer's own post on a pin whose author blocks the viewer", async () => {
    const created = await send('POST', `/maps/${ids.ramen}/pins`, 'carol', {
      name: 'Tantanmen',
      comment: 'Sesame and chili',
      latitude: 35.6,
      longitude: 139.6
    });
    const posted = await send(
      'POST',
      `/pins/${created.body.id}/posts`,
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
        `/pins/${created.body.id}/posts/${posted.body.posts.at(-1)?.id}`,
        'alice'
      );
      await send('DELETE', `/me/pins/${created.body.id}`, 'carol');
    }
  });

  it('continues from the cursor', async () => {
    const page = (await get('/posts', 'bob')).body as FeedPage;
    const last = page.data[11];

    expect(page.data).toHaveLength(12);
    expect(page.next_cursor).toBe(
      encodeCursor({ createdAt: last?.created_at ?? '', id: last?.id ?? 0 })
    );

    const rest = (await get(`/posts?cursor=${page.next_cursor}`, 'bob'))
      .body as FeedPage;

    expect(rest.data).toHaveLength(FEED_PIN_COUNT + 2 - 12);
    expect(rest.data.at(-1)?.id).toBe(ids.shoyuPost);
    expect(rest.next_cursor).toBeNull();
  });

  it('rejects a malformed cursor', async () => {
    expect((await get('/posts?cursor=%25', 'bob')).status).toBe(400);
  });
});

describe('GET /posts/:id', () => {
  it('serializes a post with the viewer state and its pin', async () => {
    expect(await get(`/posts/${ids.shoyuPost}`, 'carol')).toMatchObject({
      status: 200,
      body: {
        id: ids.shoyuPost,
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

  it('answers 404 for a post withdrawn from a pin that is still shown', async () => {
    const [withdrawn] = await db()
      .insert(posts)
      .values({
        pinId: ids.shoyu,
        userId: ids.carol,
        body: 'Withdrawn',
        status: 'deleted',
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: posts.id });

    try {
      expect((await get(`/posts/${withdrawn?.id}`, 'alice')).status).toBe(404);
    } finally {
      await db()
        .delete(posts)
        .where(eq(posts.id, withdrawn?.id ?? 0));
    }
  });

  it('answers 404 for a post the viewer may not see', async () => {
    const [deleted, removed, secret, blocked, muted] = await Promise.all(
      [
        [await postOn(ids.deletedPin), 'alice'],
        [await postOn(ids.removedPin), 'alice'],
        [await postOn(ids.secretPin), 'bob'],
        [await postOn(dave.pin), 'alice'],
        [await postOn(ids.latte), 'alice']
      ].map(([postId, user]) =>
        get(`/posts/${postId}`, user as 'alice' | 'bob')
      )
    );

    expect(
      [deleted, removed, secret, blocked, muted].map(({ status }) => status)
    ).toEqual([404, 404, 404, 404, 404]);
    expect(
      (await get(`/posts/${await postOn(ids.latte)}`, 'carol')).status
    ).toBe(200);
  });
});
