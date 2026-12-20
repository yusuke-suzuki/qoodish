import { env } from 'cloudflare:test';
import { and, eq, or } from 'drizzle-orm';
import { beforeAll, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import {
  commentRevisions,
  comments,
  notifications,
  reports,
  votes
} from '../src/db/schema.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, ids, seedWorld } from '../src/test/world.ts';
import script from './delete-pin-comments.sql?raw';

const db = () => database(env.DB);
const legacyComment = 901;
const reportedComment = 902;
const stamp = { createdAt: at(1), updatedAt: at(1) };

beforeAll(async () => {
  await seedWorld(env.DB);
  await db()
    .insert(comments)
    .values({
      id: legacyComment,
      body: 'On the pin itself',
      commentableType: 'Pin',
      commentableId: ids.shoyu,
      userId: ids.bob,
      ...stamp
    });
  await db()
    .insert(comments)
    .values({
      id: reportedComment,
      body: 'Reported on the pin',
      commentableType: 'Pin',
      commentableId: ids.shoyu,
      userId: ids.carol,
      ...stamp
    });
  await db()
    .insert(reports)
    .values({
      category: 'spam',
      locale: 'en',
      moderatableType: 'Comment',
      moderatableId: reportedComment,
      reporterId: ids.alice,
      createdAt: at(2)
    });
  await db()
    .insert(commentRevisions)
    .values({
      commentId: legacyComment,
      body: 'On the pin itself',
      userId: ids.bob,
      ...stamp
    });
  await db()
    .insert(votes)
    .values({
      votableType: 'Comment',
      votableId: legacyComment,
      voterType: 'User',
      voterId: ids.alice,
      voteFlag: true,
      ...stamp
    });
  await db()
    .insert(notifications)
    .values([
      {
        key: 'comment',
        notifiableType: 'Comment',
        notifiableId: legacyComment,
        notifierType: 'User',
        notifierId: ids.bob,
        recipientType: 'User',
        recipientId: ids.alice,
        ...stamp
      },
      {
        key: 'liked',
        notifiableType: 'Pin',
        notifiableId: ids.shoyu,
        notifierType: 'User',
        notifierId: ids.carol,
        recipientType: 'User',
        recipientId: ids.alice,
        ...stamp
      }
    ]);
});

it('deletes the unreported comments left on pins with what hangs on them, and nothing else', async () => {
  const counts = () =>
    db().batch([
      db().select({ id: comments.id }).from(comments),
      db().select({ id: commentRevisions.id }).from(commentRevisions),
      db().select({ id: votes.id }).from(votes),
      db().select({ id: notifications.id }).from(notifications)
    ]);
  const [allComments, allRevisions, allVotes, allNotifications] =
    await counts();

  await runScript(script);
  await runScript(script);

  expect(
    await db()
      .select({ id: comments.id })
      .from(comments)
      .where(eq(comments.commentableType, 'Pin'))
  ).toEqual([{ id: reportedComment }]);
  expect(
    await db()
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        or(
          eq(notifications.notifiableType, 'Pin'),
          and(
            eq(notifications.notifiableType, 'Comment'),
            eq(notifications.notifiableId, legacyComment)
          )
        )
      )
  ).toEqual([]);

  const [leftComments, leftRevisions, leftVotes, leftNotifications] =
    await counts();

  expect(leftComments).toHaveLength(allComments.length - 1);
  expect(leftRevisions).toHaveLength(allRevisions.length - 1);
  expect(leftVotes).toHaveLength(allVotes.length - 1);
  expect(leftNotifications).toHaveLength(allNotifications.length - 2);
});
