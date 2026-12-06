import { env } from 'cloudflare:test';
import { asc } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import { comments, notifications, pins, votes } from '../src/db/schema.ts';
import { pinAuthorPostsQuery } from '../src/posts.ts';
import { get } from '../src/test/client.ts';
import { seedMe } from '../src/test/me.ts';
import { pinPostOf } from '../src/test/records.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, ids, seedWorld } from '../src/test/world.ts';
import script from './move-pin-reactions-to-posts.sql?raw';

const db = () => database(env.DB);
const missingPin = 9000;
const stamp = { createdAt: at(29), updatedAt: at(29) };

async function allRows() {
  return db().batch([
    db().select().from(votes).orderBy(asc(votes.id)),
    db().select().from(comments).orderBy(asc(comments.id)),
    db().select().from(notifications).orderBy(asc(notifications.id))
  ]);
}

async function responses() {
  return Promise.all([
    get(`/pins/${ids.shoyu}`, 'alice'),
    get(`/pins/${ids.latte}`, 'alice'),
    get('/v2/me/notifications', 'alice')
  ]);
}

describe('move-pin-reactions-to-posts', () => {
  let lattePost: number;
  let before: Awaited<ReturnType<typeof allRows>>;
  let answered: Awaited<ReturnType<typeof responses>>;

  beforeAll(async () => {
    await seedWorld(env.DB);
    await seedMe(env.DB);

    lattePost = await pinPostOf(ids.latte);

    await db()
      .insert(votes)
      .values([
        {
          votableType: 'Post',
          votableId: lattePost,
          voterType: 'User',
          voterId: ids.alice,
          ...stamp
        },
        {
          votableType: 'Pin',
          votableId: missingPin,
          voterType: 'User',
          voterId: ids.bob,
          ...stamp
        }
      ]);
    await db()
      .insert(comments)
      .values({
        commentableType: 'Pin',
        commentableId: missingPin,
        userId: ids.bob,
        body: 'On a pin long gone',
        ...stamp
      });
    await db()
      .insert(notifications)
      .values({
        key: 'liked',
        notifiableType: 'Pin',
        notifiableId: missingPin,
        notifierType: 'User',
        notifierId: ids.bob,
        recipientType: 'User',
        recipientId: ids.alice,
        read: false,
        ...stamp
      });

    before = await allRows();
    answered = await responses();
    await runScript(script);
  });

  it('moves the likes, comments and notifications on a pin to its author post', async () => {
    const [movedVotes, movedComments, movedNotifications] = await allRows();
    const [votesBefore, commentsBefore, notificationsBefore] = before;
    const pinIds = await db().select({ id: pins.id }).from(pins);
    const postOf = new Map(
      (
        await pinAuthorPostsQuery(
          db(),
          pinIds.map(({ id }) => id)
        )
      ).map((post) => [post.pinId, post.id])
    );
    const moved = (type: string, id: number) =>
      id === missingPin
        ? { type, id }
        : type === 'Pin'
          ? { type: 'Post', id: postOf.get(id) }
          : { type, id };

    expect(
      movedComments.map(({ commentableType, commentableId, ...row }) => ({
        ...row,
        ...moved(commentableType, commentableId)
      }))
    ).toEqual(
      commentsBefore.map(({ commentableType, commentableId, ...row }) => ({
        ...row,
        ...moved(commentableType, commentableId)
      }))
    );
    expect(
      movedNotifications.map(({ notifiableType, notifiableId, ...row }) => ({
        ...row,
        ...moved(notifiableType ?? '', notifiableId ?? 0)
      }))
    ).toEqual(
      notificationsBefore.map(({ notifiableType, notifiableId, ...row }) => ({
        ...row,
        ...moved(notifiableType ?? '', notifiableId ?? 0)
      }))
    );
    expect(
      movedVotes.map(({ votableType, votableId, ...row }) => ({
        ...row,
        ...moved(votableType ?? '', votableId ?? 0)
      }))
    ).toEqual(
      votesBefore
        .filter(
          (row) =>
            !(
              row.votableType === 'Pin' &&
              row.votableId === ids.latte &&
              row.voterId === ids.alice
            )
        )
        .map(({ votableType, votableId, ...row }) => ({
          ...row,
          ...moved(votableType ?? '', votableId ?? 0)
        }))
    );
  });

  it('leaves the rows on a pin that no longer exists', async () => {
    const [movedVotes, movedComments, movedNotifications] = await allRows();
    const onPin = (rows: { type: string | null }[]) =>
      rows.filter(({ type }) => type === 'Pin');

    expect(
      onPin(movedVotes.map((row) => ({ type: row.votableType })))
    ).toHaveLength(1);
    expect(
      onPin(movedComments.map((row) => ({ type: row.commentableType })))
    ).toHaveLength(1);
    expect(
      onPin(movedNotifications.map((row) => ({ type: row.notifiableType })))
    ).toHaveLength(1);
  });

  it('keeps what the API answers', async () => {
    expect(await responses()).toEqual(answered);
  });

  it('changes nothing when run again', async () => {
    const moved = await allRows();

    await runScript(script);

    expect(await allRows()).toEqual(moved);
  });
});
