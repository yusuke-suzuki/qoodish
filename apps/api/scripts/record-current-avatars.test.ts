import { env } from 'cloudflare:test';
import { asc, eq } from 'drizzle-orm';
import { beforeAll, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import { userRevisions, users } from '../src/db/schema.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, ids, seedWorld } from '../src/test/world.ts';
import script from './record-current-avatars.sql?raw';

const db = () => database(env.DB);

beforeAll(async () => {
  await seedWorld(env.DB);
  await db()
    .insert(userRevisions)
    .values([
      {
        id: 901,
        userId: ids.alice,
        name: 'Al',
        createdAt: at(1),
        updatedAt: at(1)
      },
      {
        id: 902,
        userId: ids.alice,
        name: 'Alice',
        createdAt: at(2),
        updatedAt: at(2)
      },
      {
        id: 903,
        userId: ids.bob,
        name: 'Bob',
        createdAt: at(1),
        updatedAt: at(1)
      }
    ]);
  await db()
    .update(users)
    .set({ currentRevisionId: 902 })
    .where(eq(users.id, ids.alice));
  await db()
    .update(users)
    .set({ currentRevisionId: 903 })
    .where(eq(users.id, ids.bob));
});

it("records each user's avatar on their current revision only", async () => {
  await runScript(script);
  await runScript(script);

  expect(
    await db()
      .select({ id: userRevisions.id, imageId: userRevisions.imageId })
      .from(userRevisions)
      .orderBy(asc(userRevisions.id))
  ).toEqual([
    { id: 901, imageId: null },
    { id: 902, imageId: ids.aliceImage },
    { id: 903, imageId: null }
  ]);
});
