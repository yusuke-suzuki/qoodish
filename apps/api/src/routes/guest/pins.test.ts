import { env } from 'cloudflare:test';
import { eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../../db/client.ts';
import { moderationDecisions, notes, votes } from '../../db/schema.ts';
import { get, idsOf } from '../../test/client.ts';
import { pinNoteOf, withEmptyPin } from '../../test/records.ts';
import { alice, bob, variants } from '../../test/serialized.ts';
import { at, IMAGE_BASE, ids, seedWorld } from '../../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
});

const pinComments = [
  {
    id: ids.pinComment,
    author: bob,
    body: `Comment ${ids.pinComment}`,
    likes_count: 1,
    created_at: at(26, ids.pinComment),
    updated_at: at(26, ids.pinComment),
    pin_id: ids.shoyu
  }
];

const shoyuImages = [
  {
    id: ids.shoyuImage,
    url: `${IMAGE_BASE}/shoyu/public`,
    ...withoutUrl(variants('shoyu'))
  },
  {
    id: ids.shoyuSecondImage,
    url: `${IMAGE_BASE}/shoyu-2/public`,
    ...withoutUrl(variants('shoyu-2'))
  }
];

const shoyuPin = {
  id: ids.shoyu,
  name: 'Shoyu Ramen',
  latitude: 35.7,
  longitude: 139.7,
  google_place_id: null,
  property_option_ids: [ids.salty, ids.sweet],
  map: { id: ids.ramen, name: 'Tokyo Ramen', private: false },
  notes: [
    {
      id: ids.shoyuNote,
      author: alice,
      body: 'Notes on Shoyu Ramen',
      images: shoyuImages,
      comments: pinComments,
      likes_count: 2,
      created_at: at(20),
      updated_at: at(20)
    }
  ],
  created_at: at(20),
  updated_at: at(20)
};

function withoutUrl({ url: _url, ...rest }: ReturnType<typeof variants>) {
  return rest;
}

describe('GET /guest/pins', () => {
  it('serializes a public pin with its visible comments', async () => {
    const { status, body } = await get(`/guest/pins/${ids.shoyu}`);

    expect(status).toBe(200);
    expect(JSON.stringify(body)).toBe(JSON.stringify(shoyuPin));
  });

  it('hides deleted, removed and private pins', async () => {
    for (const id of [ids.deletedPin, ids.removedPin, ids.secretPin]) {
      expect((await get(`/guest/pins/${id}`)).status).toBe(404);
    }
  });

  it('lists the eight most recent pins', async () => {
    expect(await idsOf('/guest/pins?recent=true')).toEqual([
      112, 111, 110, 109, 108, 107, 106, 105
    ]);
  });

  it('shows a pin without notes but leaves it out of the recent pins', async () => {
    await withEmptyPin({ mapId: ids.cafe }, async (pinId) => {
      expect(await get(`/guest/pins/${pinId}`)).toMatchObject({
        status: 200,
        body: { id: pinId, notes: [] }
      });
      expect(await idsOf('/guest/pins?recent=true')).toEqual([
        112, 111, 110, 109, 108, 107, 106, 105
      ]);
    });
  });

  it('orders popular pins by likes', async () => {
    expect(await idsOf('/guest/pins?popular=true')).toEqual([
      ids.shoyu,
      ids.latte
    ]);
  });

  it('ranks a pin by the likes on every note on it', async () => {
    const db = database(env.DB);
    const [other] = await db
      .insert(notes)
      .values({
        pinId: ids.latte,
        userId: ids.carol,
        body: 'Carol on Latte',
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: notes.id });
    const likes = await db
      .insert(votes)
      .values(
        [ids.alice, ids.bob].map((voterId) => ({
          votableType: 'Note',
          votableId: other?.id ?? 0,
          voterType: 'User',
          voterId,
          voteFlag: true,
          createdAt: at(31),
          updatedAt: at(31)
        }))
      )
      .returning({ id: votes.id });

    try {
      expect(await idsOf('/guest/pins?popular=true')).toEqual([
        ids.latte,
        ids.shoyu
      ]);
    } finally {
      await db.delete(votes).where(
        inArray(
          votes.id,
          likes.map(({ id }) => id)
        )
      );
      await db.delete(notes).where(eq(notes.id, other?.id ?? 0));
    }
  });

  it('does not rank a pin by the likes on a removed note', async () => {
    const db = database(env.DB);
    const latteNote = await pinNoteOf(ids.latte);
    const [other] = await db
      .insert(notes)
      .values({
        pinId: ids.latte,
        userId: ids.carol,
        body: 'Carol on Latte',
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: notes.id });
    const [decision] = await db
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Note',
        moderatableId: latteNote,
        outcome: 'removed',
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: at(30)
      })
      .returning({ id: moderationDecisions.id });

    try {
      expect(await idsOf('/guest/pins?popular=true')).toEqual([ids.shoyu]);
      expect((await get(`/guest/pins/${ids.latte}`)).status).toBe(200);
    } finally {
      await db
        .delete(moderationDecisions)
        .where(eq(moderationDecisions.id, decision?.id ?? 0));
      await db.delete(notes).where(eq(notes.id, other?.id ?? 0));
    }
  });

  it('ranks pins by the likes on their notes', async () => {
    const db = database(env.DB);
    const latteNote = await pinNoteOf(ids.latte);
    const added = await db
      .insert(votes)
      .values(
        [ids.bob, ids.carol].map((voterId) => ({
          votableType: 'Note',
          votableId: latteNote,
          voterType: 'User',
          voterId,
          createdAt: at(30),
          updatedAt: at(30)
        }))
      )
      .returning({ id: votes.id });

    try {
      const { body } = await get('/guest/pins?popular=true');

      expect(
        body.map(
          ({
            id,
            notes
          }: {
            id: number;
            notes: { likes_count: number }[];
          }) => ({
            id,
            likes: notes.map(({ likes_count }) => likes_count)
          })
        )
      ).toEqual([
        { id: ids.latte, likes: [3] },
        { id: ids.shoyu, likes: [2] }
      ]);
    } finally {
      await db.delete(votes).where(
        inArray(
          votes.id,
          added.map(({ id }) => id)
        )
      );
    }
  });

  it('answers 400 without a listing parameter', async () => {
    expect((await get('/guest/pins')).status).toBe(400);
  });

  it('answers 400 for a blank search and an unknown key alone', async () => {
    for (const query of ['?input=', '?input=%20&input=x', '?other=1']) {
      expect((await get(`/guest/pins${query}`)).status).toBe(400);
    }
  });

  it('lists by the first value of each parameter, blank or not', async () => {
    const recent = [112, 111, 110, 109, 108, 107, 106, 105];

    expect(await idsOf('/guest/pins?recent=')).toEqual(recent);
    expect(await idsOf('/guest/pins?popular&recent')).toEqual(recent);
    expect(await idsOf('/guest/pins?input=&input=zzzz&recent=1')).toEqual(
      recent
    );
    expect(await idsOf('/guest/pins?input=zzzz&input=&recent=1')).toEqual([]);
    expect(await idsOf('/guest/pins?input=&popular=&popular=x')).toEqual([
      ids.shoyu,
      ids.latte
    ]);
  });
});
