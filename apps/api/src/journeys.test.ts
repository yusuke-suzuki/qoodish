import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from './db/client.ts';
import {
  journeyCheckinDeletions,
  journeyCheckinRestorations,
  journeyDeletions,
  journeyRestorations,
  milestoneDeletions,
  milestoneRestorations
} from './db/schema.ts';
import { seedMe } from './test/me.ts';
import { at, seedWorld } from './test/world.ts';

const db = () => database(env.DB);

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedMe(env.DB);
});

describe('deletions', () => {
  it('allow one unrestored deletion of a journey at a time', async () => {
    const [deletion] = await db()
      .insert(journeyDeletions)
      .values({ journeyId: 1, createdAt: at(10) })
      .returning();

    await expect(
      db()
        .insert(journeyDeletions)
        .values({ journeyId: 1, createdAt: at(11) })
    ).rejects.toThrow();

    await db()
      .insert(journeyRestorations)
      .values({ journeyDeletionId: deletion?.id ?? 0, createdAt: at(12) });

    await expect(
      db()
        .insert(journeyDeletions)
        .values({ journeyId: 1, createdAt: at(13) })
    ).resolves.toBeDefined();
  });

  it('allow one unrestored deletion of a milestone at a time', async () => {
    const [deletion] = await db()
      .insert(milestoneDeletions)
      .values({ milestoneId: 1, createdAt: at(10) })
      .returning();

    await expect(
      db()
        .insert(milestoneDeletions)
        .values({ milestoneId: 1, createdAt: at(11) })
    ).rejects.toThrow();

    await db()
      .insert(milestoneRestorations)
      .values({ milestoneDeletionId: deletion?.id ?? 0, createdAt: at(12) });

    await expect(
      db()
        .insert(milestoneDeletions)
        .values({ milestoneId: 1, createdAt: at(13) })
    ).resolves.toBeDefined();
  });

  it('allow one unrestored deletion of a checkin at a time', async () => {
    const [deletion] = await db()
      .insert(journeyCheckinDeletions)
      .values({ journeyCheckinId: 1, createdAt: at(10) })
      .returning();

    await expect(
      db()
        .insert(journeyCheckinDeletions)
        .values({ journeyCheckinId: 1, createdAt: at(11) })
    ).rejects.toThrow();

    await db()
      .insert(journeyCheckinRestorations)
      .values({
        journeyCheckinDeletionId: deletion?.id ?? 0,
        createdAt: at(12)
      });

    await expect(
      db()
        .insert(journeyCheckinDeletions)
        .values({ journeyCheckinId: 1, createdAt: at(13) })
    ).resolves.toBeDefined();
  });
});
