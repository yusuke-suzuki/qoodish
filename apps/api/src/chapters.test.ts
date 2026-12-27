import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  chapterEtag,
  createChapter,
  discardChapter,
  restoreChapter,
  reviseChapter
} from './chapters.ts';
import { database } from './db/client.ts';
import { blocks, chapters, maps, notifications, users } from './db/schema.ts';
import { loadViewer } from './middleware/authenticate-user.ts';
import { first } from './routing.ts';
import { publishedNotifications } from './test/records.ts';
import {
  at,
  CHAPTER_CONTENT,
  ids,
  MAP_FEATURES,
  seedWorld
} from './test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
});

const db = () => database(env.DB);

afterEach(() => {
  vi.restoreAllMocks();
});

function draft(userId: number, mapId: number) {
  return createChapter(db(), {
    userId,
    mapId,
    journey: null,
    changes: { title: 'A walk', content: CHAPTER_CONTENT }
  });
}

async function editor(userId: number) {
  const [user] = await db()
    .select({ uid: users.uid })
    .from(users)
    .where(eq(users.id, userId));
  const viewer = await loadViewer(db(), user.uid);

  if (!viewer) {
    throw new Error(`No viewer for user ${userId}`);
  }

  return viewer;
}

async function revise(
  chapterId: number,
  editorId: number,
  changes: { status?: 'draft' | 'published'; title?: string },
  connection = db()
) {
  return reviseChapter(
    connection,
    env.WEB_PUSH_QUEUE,
    async () =>
      first(
        await db().select().from(chapters).where(eq(chapters.id, chapterId))
      ),
    { editor: await editor(editorId), changes }
  );
}

async function publishedNotificationIds(chapterId: number) {
  const rows = await db()
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.key, 'published'),
        eq(notifications.notifiableType, 'Chapter'),
        eq(notifications.notifiableId, chapterId)
      )
    );

  return rows.map((row) => row.id);
}

describe('reviseChapter', () => {
  it('notifies the map author and coauthors when a draft is published and enqueues their web pushes', async () => {
    const chapterId = await draft(ids.bob, ids.ramen);
    const sendBatch = vi.spyOn(env.WEB_PUSH_QUEUE, 'sendBatch');

    const etag = await revise(chapterId, ids.bob, { status: 'published' });

    const [chapter] = await db()
      .select()
      .from(chapters)
      .where(eq(chapters.id, chapterId));
    const notificationIds = await publishedNotificationIds(chapterId);

    expect(etag).toBe(chapterEtag(chapter));
    expect(await publishedNotifications(chapterId)).toEqual([
      { notifierId: ids.bob, recipientId: ids.alice },
      { notifierId: ids.bob, recipientId: ids.carol }
    ]);
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith(
      notificationIds.map((notificationId) => ({ body: { notificationId } }))
    );
  });

  it('notifies once however often the chapter is published again', async () => {
    const chapterId = await draft(ids.bob, ids.ramen);

    await revise(chapterId, ids.bob, { status: 'published' });
    await revise(chapterId, ids.bob, { status: 'draft' });

    const sendBatch = vi.spyOn(env.WEB_PUSH_QUEUE, 'sendBatch');

    await revise(chapterId, ids.bob, { status: 'published' });

    expect(await publishedNotifications(chapterId)).toHaveLength(2);
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it('notifies nobody for an edit or a chapter without a map, and never its writer', async () => {
    const edited = await draft(ids.bob, ids.ramen);
    const own = await draft(ids.alice, ids.ramen);
    const [mapless] = await db()
      .insert(chapters)
      .values({
        userId: ids.bob,
        mapId: null,
        title: 'Mapless',
        status: 'draft',
        content: JSON.stringify(CHAPTER_CONTENT),
        mapFeatures: JSON.stringify(MAP_FEATURES),
        createdAt: at(1),
        updatedAt: at(1)
      })
      .returning({ id: chapters.id });
    const sendBatch = vi.spyOn(env.WEB_PUSH_QUEUE, 'sendBatch');

    await revise(edited, ids.bob, { title: 'Renamed walk' });
    await revise(own, ids.alice, { status: 'published' });
    await expect(
      revise(mapless.id, ids.bob, { status: 'published' })
    ).rejects.toMatchObject({ status: 422 });

    expect(await publishedNotifications(edited)).toEqual([]);
    expect(await publishedNotifications(own)).toEqual([
      { notifierId: ids.alice, recipientId: ids.carol }
    ]);
    expect(await publishedNotifications(mapless.id)).toEqual([]);
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith(
      (await publishedNotificationIds(own)).map((notificationId) => ({
        body: { notificationId }
      }))
    );
  });

  it('refuses to publish on the map of an author who blocks the editor', async () => {
    const chapterId = await draft(ids.carol, ids.ramen);
    const [block] = await db()
      .insert(blocks)
      .values({ blockerId: ids.alice, blockedId: ids.carol, createdAt: at(2) })
      .returning({ id: blocks.id });
    const sendBatch = vi.spyOn(env.WEB_PUSH_QUEUE, 'sendBatch');

    await expect(
      revise(chapterId, ids.carol, { status: 'published' })
    ).rejects.toMatchObject({ status: 422 });
    await db().delete(blocks).where(eq(blocks.id, block.id));

    expect(await publishedNotifications(chapterId)).toEqual([]);
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it('refuses to publish on the map of an author who blocks the editor before the write commits', async () => {
    const chapterId = await draft(ids.carol, ids.ramen);
    const connection = db();
    const batch = connection.batch.bind(connection);

    vi.spyOn(connection, 'batch').mockImplementationOnce(async (queries) => {
      await db()
        .insert(blocks)
        .values({
          blockerId: ids.alice,
          blockedId: ids.carol,
          createdAt: at(2)
        });

      return batch(queries);
    });

    await expect(
      revise(chapterId, ids.carol, { status: 'published' }, connection)
    ).rejects.toMatchObject({ status: 422 });
    await db()
      .delete(blocks)
      .where(
        and(eq(blocks.blockerId, ids.alice), eq(blocks.blockedId, ids.carol))
      );

    const [stored] = await db()
      .select({ status: chapters.status })
      .from(chapters)
      .where(eq(chapters.id, chapterId));

    expect(stored.status).toBe('draft');
    expect(await publishedNotifications(chapterId)).toEqual([]);
  });

  it('refuses to publish on a map that turns private before the write commits', async () => {
    const [map] = await db()
      .insert(maps)
      .values({
        userId: ids.alice,
        name: 'Closing Soon',
        description: 'About Closing Soon',
        latitude: 35.681382,
        longitude: 139.766084,
        private: false,
        status: 'published',
        createdAt: at(1),
        updatedAt: at(1)
      })
      .returning({ id: maps.id });
    const chapterId = await draft(ids.bob, map.id);
    const connection = db();
    const batch = connection.batch.bind(connection);

    vi.spyOn(connection, 'batch').mockImplementationOnce(async (queries) => {
      await db().update(maps).set({ private: true }).where(eq(maps.id, map.id));

      return batch(queries);
    });

    await expect(
      revise(chapterId, ids.bob, { status: 'published' }, connection)
    ).rejects.toMatchObject({ status: 422 });

    const [stored] = await db()
      .select({ status: chapters.status })
      .from(chapters)
      .where(eq(chapters.id, chapterId));

    expect(stored.status).toBe('draft');
    expect(await publishedNotifications(chapterId)).toEqual([]);
  });

  it('rebuilds the search entry only when the title or content changes', async () => {
    const chapterId = await draft(ids.bob, ids.cafe);
    const searchEntry = () =>
      env.DB.prepare('SELECT title, body FROM chapters_fts WHERE rowid = ?')
        .bind(chapterId)
        .first();

    await env.DB.prepare(
      "UPDATE chapters_fts SET body = 'stale' WHERE rowid = ?"
    )
      .bind(chapterId)
      .run();
    await revise(chapterId, ids.bob, { status: 'published' });

    expect(await searchEntry()).toEqual({ title: 'A walk', body: 'stale' });

    await revise(chapterId, ids.bob, { title: 'A long walk' });

    expect(await searchEntry()).toEqual({
      title: 'A long walk',
      body: 'Noodles by the river'
    });
  });
});

describe('restoreChapter', () => {
  const read = (chapterId: number) => async () =>
    first(await db().select().from(chapters).where(eq(chapters.id, chapterId)));

  it('brings back a published chapter as a draft once its author cannot read the map', async () => {
    const chapterId = await draft(ids.bob, ids.ramen);

    await revise(chapterId, ids.bob, { status: 'published' });
    await discardChapter(db(), read(chapterId), ids.bob);

    const block = await db()
      .insert(blocks)
      .values({ blockerId: ids.alice, blockedId: ids.bob, createdAt: at(40) })
      .returning({ id: blocks.id })
      .get();

    try {
      await restoreChapter(db(), read(chapterId), await editor(ids.bob));
    } finally {
      await db().delete(blocks).where(eq(blocks.id, block.id));
    }

    expect(await read(chapterId)()).toMatchObject({ status: 'draft' });
  });

  it('brings back a published chapter as published while its author can read the map', async () => {
    const chapterId = await draft(ids.bob, ids.ramen);

    await revise(chapterId, ids.bob, { status: 'published' });
    await discardChapter(db(), read(chapterId), ids.bob);
    await restoreChapter(db(), read(chapterId), await editor(ids.bob));

    expect(await read(chapterId)()).toMatchObject({ status: 'published' });
  });
});
