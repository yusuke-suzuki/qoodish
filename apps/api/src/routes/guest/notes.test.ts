import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor } from '../../cursor.ts';
import { database } from '../../db/client.ts';
import { notes } from '../../db/schema.ts';
import { get } from '../../test/client.ts';
import { at, FEED_PIN_COUNT, ids, seedWorld } from '../../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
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

describe('GET /guest/posts', () => {
  it('leaves out a withdrawn post without shortening the page', async () => {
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
      const page = (await get('/guest/posts')).body as FeedPage;

      expect(page.data).toHaveLength(12);
      expect(page.data.map(({ id }) => id)).not.toContain(withdrawn?.id);
    } finally {
      await db()
        .delete(notes)
        .where(eq(notes.id, withdrawn?.id ?? 0));
    }
  });

  it('pages the posts on public pins, newest first', async () => {
    const first = (await get('/guest/posts')).body as FeedPage;
    const lastPinId = ids.feedPins + FEED_PIN_COUNT - 1;

    expect(first.data).toHaveLength(12);
    expect(first.data[0]?.pin.id).toBe(lastPinId);
    expect(first.data[0]).not.toHaveProperty('liked');
    expect(first.next_cursor).toBe(
      encodeCursor({
        createdAt: first.data[11]?.created_at ?? '',
        id: first.data[11]?.id ?? 0
      })
    );

    const rest = (await get(`/guest/posts?cursor=${first.next_cursor}`))
      .body as FeedPage;

    expect(rest).toMatchObject({ next_cursor: null });
    expect(rest.data.map(({ pin }) => pin.id)).toEqual([
      ids.feedPins,
      ids.latte,
      ids.shoyu
    ]);
  });
});

describe('GET /guest/posts/:id', () => {
  it('serializes a public post with its pin', async () => {
    expect(await get(`/guest/posts/${ids.shoyuNote}`)).toMatchObject({
      status: 200,
      body: {
        id: ids.shoyuNote,
        author: { id: ids.alice },
        body: 'Notes on Shoyu Ramen',
        likes_count: 2,
        pin: { id: ids.shoyu, name: 'Shoyu Ramen', map: { id: ids.ramen } }
      }
    });
  });

  it('answers 404 for a post that is not public', async () => {
    const statuses = await Promise.all(
      [ids.deletedPin, ids.removedPin, ids.secretPin].map(async (pinId) => {
        return (await get(`/guest/posts/${await noteOn(pinId)}`)).status;
      })
    );

    expect(statuses).toEqual([404, 404, 404]);
  });
});
