import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from './db/client.ts';
import {
  chapters,
  maps,
  moderationDecisions,
  notes,
  pins
} from './db/schema.ts';
import { get, idsOf } from './test/client.ts';
import { variants } from './test/serialized.ts';
import { at, ids, seedWorld } from './test/world.ts';

const stamp = { createdAt: at(30), updatedAt: at(30) };

beforeAll(async () => {
  await seedWorld(env.DB);
});

describe('search', () => {
  it('matches terms of three or more characters through the index', async () => {
    expect(await idsOf('/guest/maps?input=ramen')).toEqual([ids.ramen]);
    expect(await idsOf('/guest/maps?input=Tokyo%20Ramen')).toEqual([ids.ramen]);
  });

  it('matches two-character terms by substring, ignoring ASCII case', async () => {
    expect(await idsOf('/guest/maps?input=ca')).toEqual([ids.cafe]);
    expect(await idsOf('/guest/maps?input=KY')).toEqual([ids.cafe, ids.ramen]);
  });

  it('requires every term to match', async () => {
    expect(await idsOf('/guest/maps?input=Tokyo%20Cafe')).toEqual([]);
  });

  it('finds nothing when no term is long enough for the full-text index', async () => {
    expect(await idsOf('/guest/maps?input=a')).toEqual([]);
  });

  it('accepts up to ten terms and rejects more', async () => {
    const terms = (count: number) =>
      encodeURIComponent(
        Array.from({ length: count }, (_, i) => `x${i}`).join(' ')
      );

    for (const path of ['/guest/pins', '/guest/maps', '/guest/chapters']) {
      expect(await get(`${path}?input=${terms(10)}`)).toEqual({
        status: 200,
        body: []
      });
      expect((await get(`${path}?input=${terms(11)}`)).status).toBe(400);
    }
  });

  it('treats LIKE wildcards in a term as text', async () => {
    expect(await idsOf('/guest/maps?input=%25%25')).toEqual([]);
  });

  it('searches pins and chapters', async () => {
    expect(await idsOf('/guest/pins?input=shoyu')).toEqual([ids.shoyu]);
    expect(await get('/guest/chapters?input=noodles')).toEqual({
      status: 200,
      body: [
        {
          id: ids.cafeStory,
          title: 'Cafe Story',
          image: null,
          map: { id: ids.cafe, name: 'Kyoto Cafe' }
        },
        {
          id: ids.noodleStory,
          title: 'Noodle Story',
          image: variants('story'),
          map: { id: ids.ramen, name: 'Tokyo Ramen' }
        }
      ]
    });
    expect(await idsOf('/guest/chapters?input=noodle%20cafe')).toEqual([
      ids.cafeStory
    ]);
  });
});

describe('search indexes', () => {
  it('reindexes the text of a chapter when its content changes', async () => {
    await database(env.DB)
      .update(chapters)
      .set({
        content: JSON.stringify({
          root: {
            children: [{ children: [{ text: 'Dumplings at dawn' }] }],
            type: 'root'
          }
        })
      })
      .where(eq(chapters.id, ids.noodleStory));

    expect(await idsOf('/guest/chapters?input=dumplings')).toEqual([
      ids.noodleStory
    ]);
    expect(await idsOf('/guest/chapters?input=river')).not.toContain(
      ids.noodleStory
    );
    expect(await idsOf('/guest/chapters?input=at')).toContain(ids.noodleStory);
  });

  it('matches pins by their name or the bodies of their visible notes', async () => {
    const db = database(env.DB);

    await db.insert(notes).values([
      {
        id: 9001,
        pinId: ids.shoyu,
        userId: ids.bob,
        body: 'Tonkotsu broth',
        ...stamp
      },
      {
        id: 9002,
        pinId: ids.latte,
        userId: ids.alice,
        body: 'Tonkotsu withdrawn',
        status: 'deleted',
        ...stamp
      },
      {
        id: 9003,
        pinId: ids.latte,
        userId: ids.carol,
        body: 'Tonkotsu removed',
        ...stamp
      }
    ]);
    await db.insert(moderationDecisions).values({
      moderatableType: 'Note',
      moderatableId: 9003,
      outcome: 'removed',
      reason: 'Reviewed',
      staffMemberId: 1,
      createdAt: at(30)
    });
    await db
      .update(pins)
      .set({ comment: 'Stale miso' })
      .where(eq(pins.id, ids.shoyu));

    expect(await idsOf('/guest/pins?input=tonkotsu')).toEqual([ids.shoyu]);
    expect(await idsOf('/guest/pins?input=shoyu%20broth')).toEqual([ids.shoyu]);
    expect(await idsOf('/guest/pins?input=latte%20tonkotsu')).toEqual([]);
    expect(await idsOf('/guest/pins?input=miso')).toEqual([]);

    await db
      .update(notes)
      .set({ body: 'Miso broth' })
      .where(eq(notes.id, 9001));

    expect(await idsOf('/guest/pins?input=tonkotsu')).toEqual([]);
    expect(await idsOf('/guest/pins?input=miso')).toEqual([ids.shoyu]);

    await db.delete(notes).where(eq(notes.id, 9001));

    expect(await idsOf('/guest/pins?input=miso')).toEqual([]);
  });

  it('ignores diacritics in terms looked up through the index', async () => {
    await database(env.DB)
      .update(maps)
      .set({ name: 'Crème Café' })
      .where(eq(maps.id, ids.cafe));

    expect(await idsOf('/guest/maps?input=creme')).toEqual([ids.cafe]);
  });
});
