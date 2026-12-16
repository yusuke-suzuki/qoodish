import { env } from 'cloudflare:test';
import { asc, eq } from 'drizzle-orm';
import { beforeAll, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import {
  journeyCheckinDeletions,
  journeyCheckinRestorations,
  journeyCheckins
} from '../src/db/schema.ts';
import { seedMe } from '../src/test/me.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, seedWorld } from '../src/test/world.ts';
import script from './record-checkin-deletions.sql?raw';

const db = () => database(env.DB);

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedMe(env.DB);
});

function recordCheckinDeletions() {
  return runScript(script);
}

function deletions() {
  return db()
    .select({
      journeyCheckinId: journeyCheckinDeletions.journeyCheckinId,
      createdAt: journeyCheckinDeletions.createdAt
    })
    .from(journeyCheckinDeletions)
    .orderBy(asc(journeyCheckinDeletions.id));
}

it('records a deletion for each discarded checkin once', async () => {
  await db()
    .update(journeyCheckins)
    .set({ updatedAt: at(7) })
    .where(eq(journeyCheckins.id, 2));

  await recordCheckinDeletions();

  expect(await deletions()).toEqual([
    { journeyCheckinId: 2, createdAt: at(7) }
  ]);

  await recordCheckinDeletions();

  expect(await deletions()).toHaveLength(1);
});

it('records a restoration for a checkin restored by status alone', async () => {
  await db()
    .update(journeyCheckins)
    .set({ status: 'recorded', updatedAt: at(8) })
    .where(eq(journeyCheckins.id, 2));

  await recordCheckinDeletions();
  await recordCheckinDeletions();

  expect(
    await db()
      .select({ createdAt: journeyCheckinRestorations.createdAt })
      .from(journeyCheckinRestorations)
  ).toEqual([{ createdAt: at(8) }]);
  expect(await deletions()).toHaveLength(1);
});
