import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client.ts';
import { blocks } from '../db/schema.ts';
import { get, send } from '../test/client.ts';
import { dave, seedDave } from '../test/relations.ts';
import { at, ids, seedWorld } from '../test/world.ts';

const ALICE_JOURNAL = 1;

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
});

describe('GET /journals/:id', () => {
  it('answers 404 across a block, whichever user blocked the other', async () => {
    const db = database(env.DB);
    const block = and(
      eq(blocks.blockerId, ids.alice),
      eq(blocks.blockedId, dave.id)
    );

    await db
      .insert(blocks)
      .values({ blockerId: ids.alice, blockedId: dave.id, createdAt: at(30) });
    try {
      expect((await get(`/journals/${dave.journal}`, 'alice')).status).toBe(
        404
      );
      expect((await get(`/journals/${ALICE_JOURNAL}`, 'dave')).status).toBe(
        404
      );
      expect((await get(`/journals/${ALICE_JOURNAL}`, 'bob')).status).toBe(200);
    } finally {
      await db.delete(blocks).where(block);
    }
    expect((await get(`/journals/${dave.journal}`, 'alice')).status).toBe(200);
  });
});

describe('POST/DELETE /journals/:journalId/bookmark', () => {
  it('bookmarks the journal of someone else, once', async () => {
    const path = `/journals/${ALICE_JOURNAL}/bookmark`;
    const added = await send('POST', path, 'bob');
    const duplicate = await send('POST', path, 'bob');
    const removed = await send('DELETE', path, 'bob');
    const missing = await send('DELETE', path, 'bob');

    expect(added).toMatchObject({
      status: 200,
      body: { id: ALICE_JOURNAL, bookmarking: true }
    });
    expect(duplicate).toMatchObject({
      status: 409,
      body: { detail: 'The journal is already bookmarked.' }
    });
    expect(removed.body).toMatchObject({ bookmarking: false });
    expect(missing.status).toBe(404);
  });

  it('answers 403 on the own journal and 404 on an unknown one', async () => {
    expect(
      (await send('POST', `/journals/${ALICE_JOURNAL}/bookmark`, 'alice'))
        .status
    ).toBe(403);
    expect((await send('POST', '/journals/999/bookmark', 'bob')).status).toBe(
      404
    );
  });
});
