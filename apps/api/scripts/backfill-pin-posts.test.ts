import { env } from 'cloudflare:test';
import { asc, eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import {
  pinRevisionImages,
  pinRevisions,
  pins,
  postRevisionImages,
  postRevisions,
  posts
} from '../src/db/schema.ts';
import { postsOf } from '../src/test/records.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, FEED_PIN_COUNT, ids, seedWorld } from '../src/test/world.ts';
import script from './backfill-pin-posts.sql?raw';

const db = () => database(env.DB);

async function allRows() {
  return db().batch([
    db().select().from(posts).orderBy(asc(posts.id)),
    db().select().from(postRevisions).orderBy(asc(postRevisions.id)),
    db().select().from(postRevisionImages).orderBy(asc(postRevisionImages.id))
  ]);
}

describe('backfill-pin-posts', () => {
  beforeAll(async () => {
    await seedWorld(env.DB);

    const revise = async (
      pinId: number,
      comment: string,
      day: number,
      imageIds: number[],
      editorId: number = ids.bob
    ) => {
      const stamp = { createdAt: at(day), updatedAt: at(day) };
      const revision = await db()
        .insert(pinRevisions)
        .values({
          pinId,
          userId: editorId,
          name: 'Pin',
          comment,
          latitude: 35.7,
          longitude: 139.7,
          ...stamp
        })
        .returning({ id: pinRevisions.id })
        .get();

      for (const imageId of imageIds) {
        await db()
          .insert(pinRevisionImages)
          .values({ pinRevisionId: revision.id, imageId, ...stamp });
      }
      await db()
        .update(pins)
        .set({ currentRevisionId: revision.id })
        .where(eq(pins.id, pinId));
    };

    await revise(
      ids.latte,
      'First sip',
      24,
      [ids.ramenImage, ids.shoyuImage],
      ids.alice
    );
    await revise(ids.feedPins, 'Notes on Feed 0', 25, [ids.chapterImage]);
    await revise(ids.latte, 'Notes on Matcha Latte', 26, [ids.ramenImage]);
  });

  it("gives every pin its author's post with the current words and images", async () => {
    const [shoyuBefore] = await postsOf(ids.shoyu);

    await runScript(script);

    const pinRows = await db().select().from(pins);
    const [latte] = await postsOf(ids.latte);
    const [deleted] = await postsOf(ids.deletedPin);

    expect(pinRows).toHaveLength(5 + FEED_PIN_COUNT);
    for (const pin of pinRows) {
      expect(await postsOf(pin.id)).toEqual([
        expect.objectContaining({
          userId: pin.userId,
          body: pin.comment,
          status: pin.status
        })
      ]);
    }
    expect(await postsOf(ids.shoyu)).toEqual([shoyuBefore]);
    expect(latte).toMatchObject({
      userId: ids.bob,
      body: 'Notes on Matcha Latte',
      status: 'published',
      createdAt: at(24),
      currentRevisionId: latte?.revisions[1]?.id,
      revisions: [
        {
          userId: ids.bob,
          body: 'First sip',
          status: 'published',
          createdAt: at(24),
          imageIds: [ids.ramenImage, ids.shoyuImage]
        },
        {
          userId: ids.bob,
          body: 'Notes on Matcha Latte',
          status: 'published',
          createdAt: at(26),
          imageIds: [ids.ramenImage]
        }
      ]
    });
    expect((await postsOf(ids.feedPins))[0]?.revisions).toMatchObject([
      { body: 'Notes on Feed 0', imageIds: [ids.chapterImage] }
    ]);
    expect(deleted).toMatchObject({
      status: 'deleted',
      currentRevisionId: deleted?.revisions[0]?.id,
      revisions: [{ status: 'deleted', imageIds: [] }]
    });
  });

  it('copies the images of a post that a pin edit made current before they were copied', async () => {
    await runScript(script);

    const [before] = await postsOf(ids.latte);
    const revisionIds = before?.revisions.map((revision) => revision.id) ?? [];

    await db()
      .delete(postRevisionImages)
      .where(inArray(postRevisionImages.postRevisionId, revisionIds));
    await runScript(script);

    expect(await postsOf(ids.latte)).toEqual([before]);
  });

  it('leaves the posts as they are when run again', async () => {
    await runScript(script);

    const before = await allRows();

    await runScript(script);

    expect(await allRows()).toEqual(before);
  });
});
