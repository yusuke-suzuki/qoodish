import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  completeImageDeletions,
  deleteImagesAtCloudflare,
  planPurge,
  purgeRecords,
  queuedImages
} from './content-purge.ts';
import { database, timestampAgo } from './db/client.ts';
import {
  chapterRevisionImages,
  chapterRevisions,
  chapters,
  commentRevisions,
  comments,
  imageDeletions,
  images,
  journeyCheckinDeletions,
  journeyCheckinImages,
  journeyCheckins,
  journeyDeletions,
  journeys,
  milestoneDeletions,
  milestoneRestorations,
  milestones,
  moderationDecisions,
  noteRevisionImages,
  noteRevisions,
  notes,
  notifications,
  reports,
  votes
} from './db/schema.ts';
import { checkinImage, seedMe } from './test/me.ts';
import { at, IMAGE_BASE, ids, seedWorld } from './test/world.ts';

const db = () => database(env.DB);
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const IMAGES_URL =
  'https://api.cloudflare.com/client/v4/accounts/test-account/images/v1/qoodish/';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedMe(env.DB);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mockImageDeletions() {
  const requests: Request[] = [];

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    requests.push(new Request(input, init));
    return Response.json({ success: true });
  });

  return () =>
    requests.map(({ method, url }) => [method, url.slice(IMAGES_URL.length)]);
}

async function purge(purgedAt = Date.now()) {
  const planned = await planPurge(env, purgedAt);

  await purgeRecords(env, planned);

  const queued = await queuedImages(env);

  await completeImageDeletions(
    env,
    await deleteImagesAtCloudflare(env, queued)
  );

  return { planned, deleted: queued.map(({ url }) => url) };
}

async function foreignKeyViolations() {
  const { results } = await env.DB.prepare('PRAGMA foreign_key_check').all();

  return results;
}

async function idsOf(table: typeof milestones | typeof journeyCheckins) {
  const rows = await db().select({ id: table.id }).from(table);

  return rows.map(({ id }) => id).sort();
}

async function checkinIdsOfJourney(journeyId: number) {
  const rows = await db()
    .select({ id: journeyCheckins.id })
    .from(journeyCheckins)
    .where(eq(journeyCheckins.journeyId, journeyId));

  return rows.map(({ id }) => id).sort();
}

async function remainingImages(imageIds: number[]) {
  const rows = await db()
    .select({ id: images.id })
    .from(images)
    .where(inArray(images.id, imageIds));

  return rows.map(({ id }) => id).sort();
}

async function addImage(name: string, journeyCheckinIds: number[]) {
  const [image] = await db()
    .insert(images)
    .values({
      userId: ids.alice,
      url: `${IMAGE_BASE}/${name}/public`,
      createdAt: at(1),
      updatedAt: at(1)
    })
    .returning({ id: images.id });
  const imageId = image?.id ?? 0;

  if (journeyCheckinIds.length > 0) {
    await db()
      .insert(journeyCheckinImages)
      .values(
        journeyCheckinIds.map((journeyCheckinId) => ({
          journeyCheckinId,
          imageId,
          createdAt: at(1)
        }))
      );
  }

  return imageId;
}

describe('purging deleted journeys', () => {
  it('keeps what was still restorable when it started', async () => {
    await db()
      .insert(milestoneDeletions)
      .values({ milestoneId: 2, createdAt: timestampAgo(DAY_MS + HOUR_MS) });
    const [discarded] = await db()
      .insert(journeyCheckins)
      .values({
        journeyId: 2,
        name: 'Discarded',
        latitude: 35.5,
        longitude: 139.5,
        checkedInAt: at(8),
        createdAt: at(8),
        updatedAt: at(8)
      })
      .returning({ id: journeyCheckins.id });
    await db()
      .insert(journeyCheckinDeletions)
      .values({
        journeyCheckinId: discarded?.id ?? 0,
        createdAt: timestampAgo(DAY_MS + HOUR_MS)
      });

    const { planned, deleted } = await purge(Date.now() - 2 * HOUR_MS);

    expect(planned).toMatchObject({ milestoneIds: [], checkinIds: [2] });
    expect(deleted).toEqual([]);
    expect(await idsOf(milestones)).toEqual([1, 2]);
    expect(await idsOf(journeyCheckins)).toEqual([1, 3, discarded?.id]);

    await db()
      .delete(journeyCheckinDeletions)
      .where(eq(journeyCheckinDeletions.journeyCheckinId, discarded?.id ?? 0));
    await db()
      .delete(journeyCheckins)
      .where(eq(journeyCheckins.id, discarded?.id ?? 0));
  });

  it('purges checkins and milestones deleted more than a day ago with their photos, keeping the rest', async () => {
    const [undone] = await db()
      .insert(milestoneDeletions)
      .values({ milestoneId: 1, createdAt: timestampAgo(DAY_MS + HOUR_MS) })
      .returning();
    await db()
      .insert(milestoneRestorations)
      .values({
        milestoneDeletionId: undone?.id ?? 0,
        createdAt: timestampAgo(DAY_MS)
      });
    await db()
      .insert(journeyCheckinDeletions)
      .values([
        { journeyCheckinId: 1, createdAt: timestampAgo(DAY_MS - HOUR_MS) },
        { journeyCheckinId: 3, createdAt: timestampAgo(DAY_MS + HOUR_MS) }
      ]);
    await db()
      .insert(journeyDeletions)
      .values({ journeyId: 2, createdAt: timestampAgo(29 * DAY_MS) });
    const sentDeletions = mockImageDeletions();

    const { planned, deleted } = await purge();

    expect(planned).toMatchObject({ milestoneIds: [2], checkinIds: [3] });
    expect(deleted).toEqual([`${IMAGE_BASE}/spot/public`]);
    expect(sentDeletions()).toEqual([['DELETE', 'spot']]);
    expect(await remainingImages([checkinImage])).toEqual([]);
    expect(await idsOf(milestones)).toEqual([1]);
    expect(await checkinIdsOfJourney(1)).toEqual([1]);
    expect(
      await db()
        .select({ id: journeyCheckinDeletions.journeyCheckinId })
        .from(journeyCheckinDeletions)
        .where(inArray(journeyCheckinDeletions.journeyCheckinId, [1, 3]))
    ).toEqual([{ id: 1 }]);
    expect(
      await db().select({ id: journeys.id }).from(journeys)
    ).toContainEqual({ id: 2 });
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('purges a journey deleted more than 30 days ago with everything in it, keeping photos shown elsewhere', async () => {
    const [kept] = await db()
      .insert(journeyCheckins)
      .values({
        journeyId: 2,
        name: 'Kept',
        latitude: 35.5,
        longitude: 139.5,
        checkedInAt: at(8),
        createdAt: at(8),
        updatedAt: at(8)
      })
      .returning({ id: journeyCheckins.id });
    const onlyHere = await addImage('only-here', [1]);
    const inContent = await addImage('in-content', [1]);
    const asCover = await addImage('as-cover', [1]);
    const inCurrent = await addImage('in-current', [1]);
    const alsoKept = await addImage('also-kept', [1, kept?.id ?? 0]);
    const [revision] = await db()
      .select({ id: chapterRevisions.id })
      .from(chapterRevisions)
      .where(eq(chapterRevisions.chapterId, ids.noodleStory));

    await db()
      .update(chapterRevisions)
      .set({
        content: JSON.stringify({
          root: {
            type: 'root',
            children: [{ type: 'image', hero: `${IMAGE_BASE}/in-content/hero` }]
          }
        })
      })
      .where(eq(chapterRevisions.id, revision?.id ?? 0));
    await db()
      .update(chapters)
      .set({
        content: JSON.stringify({
          root: {
            type: 'root',
            children: [
              { type: 'image', url: `${IMAGE_BASE}/in-current/public` }
            ]
          }
        })
      })
      .where(eq(chapters.id, ids.noodleStory));
    await db()
      .insert(chapterRevisionImages)
      .values({
        chapterRevisionId: revision?.id ?? 0,
        imageId: asCover,
        createdAt: at(9),
        updatedAt: at(9)
      });
    await db()
      .insert(journeyDeletions)
      .values({ journeyId: 1, createdAt: timestampAgo(31 * DAY_MS) });
    const sentDeletions = mockImageDeletions();

    const { planned, deleted } = await purge();

    expect(planned.journeyIds).toEqual([1]);
    expect(deleted).toEqual([`${IMAGE_BASE}/only-here/public`]);
    expect(sentDeletions()).toEqual([['DELETE', 'only-here']]);
    expect(
      await remainingImages([onlyHere, inContent, inCurrent, asCover, alsoKept])
    ).toEqual([inContent, inCurrent, asCover, alsoKept].sort());
    expect(
      await db()
        .select({ id: journeys.id })
        .from(journeys)
        .where(inArray(journeys.id, [1, 2]))
    ).toEqual([{ id: 2 }]);
    expect(await idsOf(milestones)).toEqual([]);
    expect(await checkinIdsOfJourney(1)).toEqual([]);
    expect(await checkinIdsOfJourney(2)).toContain(kept?.id);
    expect(
      await db()
        .select({ journeyId: journeyDeletions.journeyId })
        .from(journeyDeletions)
    ).toEqual([{ journeyId: 2 }]);
    expect(
      await db()
        .select({ journeyId: chapters.journeyId })
        .from(chapters)
        .where(eq(chapters.id, ids.noodleStory))
    ).toEqual([{ journeyId: null }]);
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('keeps a photo queued until Cloudflare Images deletes it, without holding up the others', async () => {
    await db()
      .insert(imageDeletions)
      .values(
        ['failing', 'queued'].map((name, index) => ({
          imageId: 9000 + index,
          url: `${IMAGE_BASE}/${name}/public`,
          createdAt: timestampAgo(HOUR_MS)
        }))
      );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
      new Request(input, init).url.endsWith('/failing')
        ? Response.json({ success: false }, { status: 500 })
        : Response.json({ success: true })
    );
    const { deleted } = await purge();

    expect(deleted.toSorted()).toEqual([
      `${IMAGE_BASE}/failing/public`,
      `${IMAGE_BASE}/queued/public`
    ]);
    expect(
      await db().select({ url: imageDeletions.url }).from(imageDeletions)
    ).toEqual([{ url: `${IMAGE_BASE}/failing/public` }]);
    vi.restoreAllMocks();

    const sentDeletions = mockImageDeletions();

    await purge();

    expect(sentDeletions()).toEqual([['DELETE', 'failing']]);
    expect(await db().select().from(imageDeletions)).toEqual([]);
  });

  it('purges only the planned records, and a journey once none of its checkins is left', async () => {
    await db()
      .update(journeyDeletions)
      .set({ createdAt: timestampAgo(31 * DAY_MS) })
      .where(eq(journeyDeletions.journeyId, 2));
    await db()
      .insert(journeyCheckins)
      .values({
        journeyId: 2,
        name: 'Second stop',
        latitude: 35.5,
        longitude: 139.5,
        checkedInAt: at(8),
        createdAt: at(8),
        updatedAt: at(8)
      });
    const journeyTwo = async () =>
      db().select({ id: journeys.id }).from(journeys).where(eq(journeys.id, 2));
    const checkinsOfJourneyTwo = await checkinIdsOfJourney(2);
    const run = (checkinIds: number[]) =>
      purgeRecords(env, {
        purgedAt: Date.now(),
        journeyIds: [2],
        milestoneIds: [],
        checkinIds
      });

    expect(checkinsOfJourneyTwo).toHaveLength(2);

    await run([]);
    expect(await journeyTwo()).toEqual([{ id: 2 }]);

    await run(checkinsOfJourneyTwo.slice(0, 1));
    expect(await journeyTwo()).toEqual([{ id: 2 }]);
    expect(await idsOf(journeyCheckins)).not.toContain(checkinsOfJourneyTwo[0]);

    await run(checkinsOfJourneyTwo.slice(1));
    expect(await journeyTwo()).toEqual([]);
    expect(await foreignKeyViolations()).toEqual([]);
  });
});

async function deletedComment(body: string, deletedAt: string) {
  const [comment] = await db()
    .insert(comments)
    .values({
      body,
      commentableType: 'Note',
      commentableId: 1,
      userId: ids.bob,
      status: 'deleted',
      createdAt: at(1),
      updatedAt: deletedAt
    })
    .returning({ id: comments.id });
  const commentId = comment?.id ?? 0;
  const [, deletion] = await db()
    .insert(commentRevisions)
    .values([
      {
        body,
        commentId,
        userId: ids.bob,
        createdAt: at(1),
        updatedAt: at(1)
      },
      {
        body,
        commentId,
        userId: ids.bob,
        status: 'deleted',
        createdAt: deletedAt,
        updatedAt: deletedAt
      }
    ])
    .returning({ id: commentRevisions.id });

  await db()
    .update(comments)
    .set({ currentRevisionId: deletion?.id ?? 0 })
    .where(eq(comments.id, commentId));
  await db()
    .insert(votes)
    .values({
      votableType: 'Comment',
      votableId: commentId,
      voterType: 'User',
      voterId: ids.alice,
      voteFlag: true,
      createdAt: at(2),
      updatedAt: at(2)
    });
  await db()
    .insert(notifications)
    .values({
      key: 'liked',
      notifiableType: 'Comment',
      notifiableId: commentId,
      notifierType: 'User',
      notifierId: ids.alice,
      recipientType: 'User',
      recipientId: ids.bob,
      createdAt: at(2),
      updatedAt: at(2)
    });

  return commentId;
}

async function reportComment(commentId: number, reportedAt: string) {
  await db().insert(reports).values({
    category: 'spam',
    locale: 'en',
    moderatableType: 'Comment',
    moderatableId: commentId,
    reporterId: ids.carol,
    createdAt: reportedAt
  });
}

async function decideOnComment(commentId: number, decidedAt: string) {
  await db().insert(moderationDecisions).values({
    moderatableType: 'Comment',
    moderatableId: commentId,
    outcome: 'kept',
    reason: 'Fine.',
    createdAt: decidedAt
  });
}

async function leftOf(commentIds: number[]) {
  const [commentRows, revisionRows, voteRows, notificationRows] =
    await db().batch([
      db()
        .select({ id: comments.id })
        .from(comments)
        .where(inArray(comments.id, commentIds)),
      db()
        .select({ id: commentRevisions.commentId })
        .from(commentRevisions)
        .where(inArray(commentRevisions.commentId, commentIds)),
      db()
        .select({ id: votes.votableId })
        .from(votes)
        .where(
          and(
            eq(votes.votableType, 'Comment'),
            inArray(votes.votableId, commentIds)
          )
        ),
      db()
        .select({ id: notifications.notifiableId })
        .from(notifications)
        .where(
          and(
            eq(notifications.notifiableType, 'Comment'),
            inArray(notifications.notifiableId, commentIds)
          )
        )
    ]);
  const distinct = (rows: { id: number | null }[]) =>
    [...new Set(rows.map(({ id }) => id))].sort();

  return {
    comments: distinct(commentRows),
    revisions: distinct(revisionRows),
    votes: distinct(voteRows),
    notifications: distinct(notificationRows)
  };
}

describe('purging deleted comments', () => {
  it('purges a comment deleted more than a day ago with its revisions, likes and notices, keeping the reports on it', async () => {
    const expired = await deletedComment(
      'Expired',
      timestampAgo(DAY_MS + HOUR_MS)
    );
    const recent = await deletedComment('Recent', timestampAgo(HOUR_MS));
    const longDecided = await deletedComment(
      'Decided long ago',
      timestampAgo(DAY_MS + HOUR_MS)
    );

    await reportComment(longDecided, timestampAgo(200 * DAY_MS));
    await decideOnComment(longDecided, timestampAgo(190 * DAY_MS));

    const { planned } = await purge();

    expect(planned.commentIds).toEqual([expired, longDecided]);
    expect(await leftOf([expired, recent, longDecided])).toEqual({
      comments: [recent],
      revisions: [recent],
      votes: [recent],
      notifications: [recent]
    });
    expect(
      await db()
        .select({ id: reports.id })
        .from(reports)
        .where(eq(reports.moderatableId, longDecided))
    ).toHaveLength(1);
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('keeps a deleted comment while a report on it awaits a decision or its decision can be appealed', async () => {
    const pending = await deletedComment(
      'Pending report',
      timestampAgo(DAY_MS + HOUR_MS)
    );
    const appealable = await deletedComment(
      'Appealable',
      timestampAgo(DAY_MS + HOUR_MS)
    );

    await reportComment(pending, timestampAgo(2 * DAY_MS));
    await reportComment(appealable, timestampAgo(30 * DAY_MS));
    await decideOnComment(appealable, timestampAgo(20 * DAY_MS));

    const { planned } = await purge();

    expect(planned.commentIds).toEqual([]);
    expect((await leftOf([pending, appealable])).comments).toEqual(
      [pending, appealable].sort()
    );
  });

  it('keeps a planned comment that was restored before the purge ran', async () => {
    const restored = await deletedComment(
      'Restored',
      timestampAgo(DAY_MS + HOUR_MS)
    );
    const purgedAt = Date.now();
    const planned = await planPurge(env, purgedAt);
    const [revision] = await db()
      .insert(commentRevisions)
      .values({
        body: 'Restored',
        commentId: restored,
        userId: ids.bob,
        createdAt: timestampAgo(0),
        updatedAt: timestampAgo(0)
      })
      .returning({ id: commentRevisions.id });

    await db()
      .update(comments)
      .set({ status: 'published', currentRevisionId: revision?.id ?? 0 })
      .where(eq(comments.id, restored));
    await purgeRecords(env, planned);

    expect(planned.commentIds).toEqual([restored]);
    expect(await leftOf([restored])).toMatchObject({
      comments: [restored],
      votes: [restored],
      notifications: [restored]
    });
  });
});

async function deletedNote(
  body: string,
  deletedAt: string,
  imageIds: number[] = []
) {
  const [note] = await db()
    .insert(notes)
    .values({
      body,
      pinId: ids.shoyu,
      userId: ids.bob,
      status: 'deleted',
      createdAt: at(1),
      updatedAt: deletedAt
    })
    .returning({ id: notes.id });
  const noteId = note?.id ?? 0;
  const revisions = await db()
    .insert(noteRevisions)
    .values([
      { body, noteId, userId: ids.bob, createdAt: at(1), updatedAt: at(1) },
      {
        body,
        noteId,
        userId: ids.bob,
        status: 'deleted',
        createdAt: deletedAt,
        updatedAt: deletedAt
      }
    ])
    .returning({ id: noteRevisions.id });

  await db()
    .update(notes)
    .set({ currentRevisionId: revisions[1]?.id ?? 0 })
    .where(eq(notes.id, noteId));

  for (const imageId of imageIds) {
    await db()
      .insert(noteRevisionImages)
      .values(
        revisions.map(({ id }) => ({
          noteRevisionId: id,
          imageId,
          createdAt: at(1),
          updatedAt: at(1)
        }))
      );
  }

  await db()
    .insert(votes)
    .values({
      votableType: 'Note',
      votableId: noteId,
      voterType: 'User',
      voterId: ids.alice,
      voteFlag: true,
      createdAt: at(2),
      updatedAt: at(2)
    });
  await db().insert(notifications).values({
    key: 'note_deleted',
    notifiableType: 'Note',
    notifiableId: noteId,
    notifierType: 'User',
    notifierId: ids.alice,
    recipientType: 'User',
    recipientId: ids.bob,
    createdAt: deletedAt,
    updatedAt: deletedAt
  });

  const [comment] = await db()
    .insert(comments)
    .values({
      body: `On ${body}`,
      commentableType: 'Note',
      commentableId: noteId,
      userId: ids.carol,
      createdAt: at(2),
      updatedAt: at(2)
    })
    .returning({ id: comments.id });
  const commentId = comment?.id ?? 0;
  const [commentRevision] = await db()
    .insert(commentRevisions)
    .values({
      body: `On ${body}`,
      commentId,
      userId: ids.carol,
      createdAt: at(2),
      updatedAt: at(2)
    })
    .returning({ id: commentRevisions.id });

  await db()
    .update(comments)
    .set({ currentRevisionId: commentRevision?.id ?? 0 })
    .where(eq(comments.id, commentId));
  await db()
    .insert(votes)
    .values({
      votableType: 'Comment',
      votableId: commentId,
      voterType: 'User',
      voterId: ids.bob,
      voteFlag: true,
      createdAt: at(2),
      updatedAt: at(2)
    });

  return { noteId, commentId };
}

async function noteImage(name: string) {
  const [image] = await db()
    .insert(images)
    .values({
      userId: ids.bob,
      url: `${IMAGE_BASE}/${name}/public`,
      createdAt: at(1),
      updatedAt: at(1)
    })
    .returning({ id: images.id });

  return image?.id ?? 0;
}

async function leftOfNotes(noteIds: number[]) {
  const [noteRows, revisionRows, voteRows, notificationRows, commentRows] =
    await db().batch([
      db()
        .select({ id: notes.id })
        .from(notes)
        .where(inArray(notes.id, noteIds)),
      db()
        .select({ id: noteRevisions.noteId })
        .from(noteRevisions)
        .where(inArray(noteRevisions.noteId, noteIds)),
      db()
        .select({ id: votes.votableId })
        .from(votes)
        .where(
          and(eq(votes.votableType, 'Note'), inArray(votes.votableId, noteIds))
        ),
      db()
        .select({ id: notifications.notifiableId })
        .from(notifications)
        .where(
          and(
            eq(notifications.notifiableType, 'Note'),
            inArray(notifications.notifiableId, noteIds)
          )
        ),
      db()
        .select({ id: comments.commentableId })
        .from(comments)
        .where(
          and(
            eq(comments.commentableType, 'Note'),
            inArray(comments.commentableId, noteIds)
          )
        )
    ]);
  const distinct = (rows: { id: number | null }[]) =>
    [...new Set(rows.map(({ id }) => id))].sort();

  return {
    notes: distinct(noteRows),
    revisions: distinct(revisionRows),
    votes: distinct(voteRows),
    notifications: distinct(notificationRows),
    comments: distinct(commentRows)
  };
}

function reportOn(type: 'Note' | 'Comment', id: number, reportedAt: string) {
  return db().insert(reports).values({
    category: 'spam',
    locale: 'en',
    moderatableType: type,
    moderatableId: id,
    reporterId: ids.carol,
    createdAt: reportedAt
  });
}

describe('purging deleted notes', () => {
  it('purges a note deleted more than 30 days ago with its revisions, images, comments, likes and notices', async () => {
    const onlyHere = await noteImage('only-on-expired-note');
    const sharedWithRecent = await noteImage('also-on-recent-note');
    const deleteImages = mockImageDeletions();
    const expired = await deletedNote(
      'Expired note',
      timestampAgo(30 * DAY_MS + HOUR_MS),
      [onlyHere, sharedWithRecent]
    );
    const recent = await deletedNote('Recent note', timestampAgo(29 * DAY_MS), [
      sharedWithRecent
    ]);

    const { planned } = await purge();

    expect(planned.noteIds).toEqual([expired.noteId]);
    expect(await leftOfNotes([expired.noteId, recent.noteId])).toEqual({
      notes: [recent.noteId],
      revisions: [recent.noteId],
      votes: [recent.noteId],
      notifications: [recent.noteId],
      comments: [recent.noteId]
    });
    expect(
      await db()
        .select({ id: votes.votableId })
        .from(votes)
        .where(
          and(
            eq(votes.votableType, 'Comment'),
            eq(votes.votableId, expired.commentId)
          )
        )
    ).toEqual([]);
    expect(await remainingImages([onlyHere, sharedWithRecent])).toEqual([
      sharedWithRecent
    ]);
    expect(deleteImages()).toEqual([['DELETE', 'only-on-expired-note']]);
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('keeps a deleted note while a report on it or on a comment on it can still be acted on', async () => {
    const reported = await deletedNote(
      'Reported note',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );
    const reportedComment = await deletedNote(
      'Note with a reported comment',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );

    await reportOn('Note', reported.noteId, timestampAgo(31 * DAY_MS));
    await reportOn(
      'Comment',
      reportedComment.commentId,
      timestampAgo(31 * DAY_MS)
    );

    const { planned } = await purge();

    expect(planned.noteIds).toEqual([]);
    expect(
      (await leftOfNotes([reported.noteId, reportedComment.noteId])).notes
    ).toEqual([reported.noteId, reportedComment.noteId].sort());
  });

  it('keeps a planned note that was restored before the purge ran', async () => {
    const { noteId } = await deletedNote(
      'Restored note',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );
    const planned = await planPurge(env, Date.now());
    const [revision] = await db()
      .insert(noteRevisions)
      .values({
        body: 'Restored note',
        noteId,
        userId: ids.bob,
        createdAt: timestampAgo(0),
        updatedAt: timestampAgo(0)
      })
      .returning({ id: noteRevisions.id });

    await db()
      .update(notes)
      .set({ status: 'published', currentRevisionId: revision?.id ?? 0 })
      .where(eq(notes.id, noteId));
    await purgeRecords(env, planned);

    expect(planned.noteIds).toEqual([noteId]);
    expect(await leftOfNotes([noteId])).toEqual({
      notes: [noteId],
      revisions: [noteId],
      votes: [noteId],
      notifications: [noteId],
      comments: [noteId]
    });
  });
});
