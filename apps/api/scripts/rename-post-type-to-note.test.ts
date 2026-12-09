import { env } from 'cloudflare:test';
import { asc, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import {
  comments,
  moderationDecisions,
  notifications,
  reports,
  votes
} from '../src/db/schema.ts';
import { get } from '../src/test/client.ts';
import { seedMe } from '../src/test/me.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, ids, seedWorld } from '../src/test/world.ts';
import script from './rename-post-type-to-note.sql?raw';

const db = () => database(env.DB);

async function allRows() {
  return db().batch([
    db().select().from(comments).orderBy(asc(comments.id)),
    db().select().from(votes).orderBy(asc(votes.id)),
    db().select().from(notifications).orderBy(asc(notifications.id)),
    db().select().from(reports).orderBy(asc(reports.id)),
    db().select().from(moderationDecisions).orderBy(asc(moderationDecisions.id))
  ]);
}

async function responses() {
  return Promise.all([
    get(`/pins/${ids.shoyu}`, 'alice'),
    get('/v2/me/notifications', 'alice')
  ]);
}

describe('rename-post-type-to-note', () => {
  let renamed: Awaited<ReturnType<typeof allRows>>;
  let answered: Awaited<ReturnType<typeof responses>>;

  beforeAll(async () => {
    await seedWorld(env.DB);
    await seedMe(env.DB);
    await db().batch([
      db()
        .insert(reports)
        .values({
          category: 'spam',
          createdAt: at(29),
          locale: 'en',
          moderatableId: ids.shoyuNote,
          moderatableType: 'Note',
          reporterId: ids.bob
        }),
      db()
        .insert(moderationDecisions)
        .values({
          moderatableId: ids.shoyuNote,
          moderatableType: 'Note',
          outcome: 'kept',
          reason: 'Reviewed',
          staffMemberId: 1,
          createdAt: at(29)
        })
    ]);

    renamed = await allRows();
    answered = await responses();

    await db().batch([
      db()
        .update(comments)
        .set({ commentableType: 'Post' })
        .where(eq(comments.commentableType, 'Note')),
      db()
        .update(votes)
        .set({ votableType: 'Post' })
        .where(eq(votes.votableType, 'Note')),
      db()
        .update(notifications)
        .set({ notifiableType: 'Post' })
        .where(eq(notifications.notifiableType, 'Note')),
      db()
        .update(reports)
        .set({ moderatableType: 'Post' })
        .where(eq(reports.moderatableType, 'Note')),
      db()
        .update(moderationDecisions)
        .set({ moderatableType: 'Post' })
        .where(eq(moderationDecisions.moderatableType, 'Note'))
    ]);
  });

  it('types as Note every row recorded on a post', async () => {
    expect(await allRows()).not.toEqual(renamed);

    await runScript(script);

    expect(await allRows()).toEqual(renamed);
    expect(await responses()).toEqual(answered);
  });

  it('leaves the data as it found it when run again', async () => {
    await runScript(script);

    expect(await allRows()).toEqual(renamed);
  });
});
