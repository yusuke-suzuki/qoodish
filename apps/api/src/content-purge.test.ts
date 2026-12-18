import { env } from 'cloudflare:test';
import { and, eq, gte, inArray } from 'drizzle-orm';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';
import {
  completeImageDeletions,
  deleteImagesAtCloudflare,
  planPurge,
  purgeRecords,
  queuedImages
} from './content-purge.ts';
import { database, timestampAgo } from './db/client.ts';
import {
  bookmarks,
  chapterRevisionImages,
  chapterRevisions,
  chapters,
  coauthorshipInvitations,
  coauthorships,
  commentRevisions,
  comments,
  featuredMaps,
  imageDeletions,
  images,
  journeyCheckinDeletions,
  journeyCheckinImages,
  journeyCheckins,
  journeyDeletions,
  journeys,
  mapRevisionImages,
  mapRevisions,
  maps,
  milestoneDeletions,
  milestoneRestorations,
  milestones,
  moderationDecisions,
  moderationObjections,
  noteRevisionImages,
  noteRevisions,
  notes,
  notifications,
  pinProperties,
  pinPropertyOptions,
  pinRevisionPropertyOptions,
  pinRevisions,
  pins,
  reports,
  votes
} from './db/schema.ts';
import { checkinImage, seedMe } from './test/me.ts';
import {
  at,
  CHAPTER_CONTENT,
  IMAGE_BASE,
  ids,
  seedWorld
} from './test/world.ts';

const db = () => database(env.DB);
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const IMAGES_URL =
  'https://api.cloudflare.com/client/v4/accounts/test-account/images/v1/qoodish/';

const AFTER_OBJECTIONS_TO_EARLIER_DECISIONS = Date.parse(
  '2028-01-01T00:00:00Z'
);

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedMe(env.DB);
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AFTER_OBJECTIONS_TO_EARLIER_DECISIONS);
});

afterEach(() => {
  vi.useRealTimers();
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

async function decideOnComment(
  commentId: number,
  decidedAt: string,
  outcome: 'kept' | 'removed' = 'removed'
) {
  await db().insert(moderationDecisions).values({
    moderatableType: 'Comment',
    moderatableId: commentId,
    outcome,
    reason: 'Fine.',
    createdAt: decidedAt
  });
}

async function objectTo(commentId: number, objectedAt: string) {
  const [objected] = await db()
    .select({ id: moderationDecisions.id })
    .from(moderationDecisions)
    .where(
      and(
        eq(moderationDecisions.moderatableType, 'Comment'),
        eq(moderationDecisions.moderatableId, commentId)
      )
    );

  await db().insert(moderationObjections).values({
    decisionId: objected.id,
    details: 'Please review again',
    staffMemberId: 1,
    createdAt: objectedAt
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

    const kept = await deletedComment(
      'Kept on report',
      timestampAgo(DAY_MS + HOUR_MS)
    );

    await reportComment(longDecided, timestampAgo(230 * DAY_MS));
    await decideOnComment(longDecided, timestampAgo(220 * DAY_MS));
    await reportComment(kept, timestampAgo(30 * DAY_MS));
    await decideOnComment(kept, timestampAgo(20 * DAY_MS), 'kept');

    const upheld = await deletedComment(
      'Removal upheld long after it was made',
      timestampAgo(DAY_MS + HOUR_MS)
    );
    await reportComment(upheld, timestampAgo(230 * DAY_MS));
    await decideOnComment(upheld, timestampAgo(220 * DAY_MS));
    await objectTo(upheld, timestampAgo(40 * DAY_MS));
    await decideOnComment(upheld, timestampAgo(10 * DAY_MS));

    const { planned } = await purge();

    expect(planned.commentIds).toEqual([expired, longDecided, kept, upheld]);
    expect(await leftOf([expired, recent, longDecided, kept, upheld])).toEqual({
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

  it('keeps a deleted comment while a report on it awaits a decision or its decision can be objected to', async () => {
    const pending = await deletedComment(
      'Pending report',
      timestampAgo(DAY_MS + HOUR_MS)
    );
    const objectable = await deletedComment(
      'Objectable',
      timestampAgo(DAY_MS + HOUR_MS)
    );

    const unreported = await deletedComment(
      'Removed without a report',
      timestampAgo(DAY_MS + HOUR_MS)
    );

    await reportComment(pending, timestampAgo(2 * DAY_MS));
    await reportComment(objectable, timestampAgo(30 * DAY_MS));
    await decideOnComment(objectable, timestampAgo(20 * DAY_MS));
    await decideOnComment(unreported, timestampAgo(20 * DAY_MS));

    const upheld = await deletedComment(
      'Removal upheld on objection',
      timestampAgo(DAY_MS + HOUR_MS)
    );
    await reportComment(upheld, timestampAgo(30 * DAY_MS));
    await decideOnComment(upheld, timestampAgo(20 * DAY_MS));
    await objectTo(upheld, timestampAgo(15 * DAY_MS));
    await decideOnComment(upheld, timestampAgo(10 * DAY_MS));

    const { planned } = await purge();

    expect(planned.commentIds).toEqual([]);
    expect(
      (await leftOf([pending, objectable, unreported, upheld])).comments
    ).toEqual([pending, objectable, unreported, upheld].sort());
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

function reportOn(
  type: 'Map' | 'Pin' | 'Note' | 'Chapter' | 'Comment',
  id: number,
  reportedAt: string
) {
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

async function deletedPin(
  name: string,
  deletedAt: string,
  {
    mapId = ids.ramen,
    optionId = ids.salty
  }: { mapId?: number; optionId?: number } = {}
) {
  const [pin] = await db()
    .insert(pins)
    .values({
      mapId,
      userId: ids.alice,
      name,
      latitude: 35.7,
      longitude: 139.7,
      status: 'deleted',
      createdAt: at(1),
      updatedAt: deletedAt
    })
    .returning({ id: pins.id });
  const pinId = pin?.id ?? 0;
  const revisions = await db()
    .insert(pinRevisions)
    .values([
      {
        pinId,
        userId: ids.alice,
        name,
        latitude: 35.7,
        longitude: 139.7,
        createdAt: at(1),
        updatedAt: at(1)
      },
      {
        pinId,
        userId: ids.alice,
        name,
        latitude: 35.7,
        longitude: 139.7,
        status: 'deleted',
        createdAt: deletedAt,
        updatedAt: deletedAt
      }
    ])
    .returning({ id: pinRevisions.id });

  await db()
    .insert(pinRevisionPropertyOptions)
    .values({
      pinRevisionId: revisions[0]?.id ?? 0,
      pinPropertyOptionId: optionId,
      createdAt: at(1),
      updatedAt: at(1)
    });
  await db()
    .update(pins)
    .set({ currentRevisionId: revisions[1]?.id ?? 0 })
    .where(eq(pins.id, pinId));

  return pinId;
}

async function notesOnPin(pinId: number, imageId: number) {
  const hidden = await deletedNote(`Hidden on ${pinId}`, at(2), [imageId]);
  const deletedFirst = await deletedNote(`Deleted on ${pinId}`, at(2));

  await db()
    .update(notes)
    .set({ pinId, status: 'published' })
    .where(eq(notes.id, hidden.noteId));
  await db()
    .update(notes)
    .set({ pinId })
    .where(eq(notes.id, deletedFirst.noteId));

  return [hidden, deletedFirst];
}

async function leftOfPins(pinIds: number[]) {
  const [pinRows, revisionRows, noteRows] = await db().batch([
    db().select({ id: pins.id }).from(pins).where(inArray(pins.id, pinIds)),
    db()
      .select({ id: pinRevisions.pinId })
      .from(pinRevisions)
      .where(inArray(pinRevisions.pinId, pinIds)),
    db()
      .select({ id: notes.pinId })
      .from(notes)
      .where(inArray(notes.pinId, pinIds))
  ]);
  const distinct = (rows: { id: number | null }[]) =>
    [...new Set(rows.map(({ id }) => id))].sort();

  return {
    pins: distinct(pinRows),
    revisions: distinct(revisionRows),
    notes: distinct(noteRows)
  };
}

async function legacyOnPin(pinId: number) {
  const [comment] = await db()
    .insert(comments)
    .values({
      body: `On pin ${pinId}`,
      commentableType: 'Pin',
      commentableId: pinId,
      userId: ids.carol,
      createdAt: at(2),
      updatedAt: at(2)
    })
    .returning({ id: comments.id });
  const commentId = comment?.id ?? 0;
  const [revision] = await db()
    .insert(commentRevisions)
    .values({
      body: `On pin ${pinId}`,
      commentId,
      userId: ids.carol,
      createdAt: at(2),
      updatedAt: at(2)
    })
    .returning({ id: commentRevisions.id });

  await db()
    .update(comments)
    .set({ currentRevisionId: revision?.id ?? 0 })
    .where(eq(comments.id, commentId));
  await db()
    .insert(notifications)
    .values({
      key: 'comment',
      notifiableType: 'Pin',
      notifiableId: pinId,
      notifierType: 'User',
      notifierId: ids.carol,
      recipientType: 'User',
      recipientId: ids.alice,
      createdAt: at(2),
      updatedAt: at(2)
    });

  return commentId;
}

async function leftOnPins(pinIds: number[]) {
  const [commentRows, notificationRows] = await db().batch([
    db()
      .select({ id: comments.commentableId })
      .from(comments)
      .where(
        and(
          eq(comments.commentableType, 'Pin'),
          inArray(comments.commentableId, pinIds)
        )
      ),
    db()
      .select({ id: notifications.notifiableId })
      .from(notifications)
      .where(
        and(
          eq(notifications.notifiableType, 'Pin'),
          inArray(notifications.notifiableId, pinIds)
        )
      )
  ]);

  return {
    comments: commentRows.map(({ id }) => id),
    notifications: notificationRows.map(({ id }) => id)
  };
}

describe('purging deleted pins', () => {
  it('purges a pin deleted more than 30 days ago with every note on it and what those notes had', async () => {
    const deleteImages = mockImageDeletions();
    const expired = await deletedPin(
      'Expired pin',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );
    const recent = await deletedPin('Recent pin', timestampAgo(29 * DAY_MS));
    const photo = await noteImage('only-on-expired-pin');
    const expiredNotes = await notesOnPin(expired, photo);
    const recentNotes = await notesOnPin(recent, await noteImage('on-recent'));
    await legacyOnPin(expired);
    await legacyOnPin(recent);
    const [journey] = await db()
      .insert(journeys)
      .values({
        userId: ids.alice,
        startedAt: at(5),
        createdAt: at(4),
        updatedAt: at(4)
      })
      .returning({ id: journeys.id });
    const [milestone] = await db()
      .insert(milestones)
      .values({
        journeyId: journey?.id ?? 0,
        pinId: expired,
        name: 'Expired pin',
        latitude: 35.7,
        longitude: 139.7,
        position: 3,
        createdAt: at(2),
        updatedAt: at(2)
      })
      .returning({ id: milestones.id });

    const { planned } = await purge();

    expect(planned.pinIds).toEqual([expired]);
    expect(await leftOfPins([expired, recent])).toEqual({
      pins: [recent],
      revisions: [recent],
      notes: [recent]
    });
    expect(await leftOfNotes(expiredNotes.map(({ noteId }) => noteId))).toEqual(
      {
        notes: [],
        revisions: [],
        votes: [],
        notifications: [],
        comments: []
      }
    );
    expect(
      (await leftOfNotes(recentNotes.map(({ noteId }) => noteId))).notes
    ).toEqual([recentNotes[0]?.noteId]);
    expect(await leftOnPins([expired, recent])).toEqual({
      comments: [recent],
      notifications: [recent]
    });
    expect(
      await db()
        .select({ pinId: milestones.pinId })
        .from(milestones)
        .where(eq(milestones.id, milestone?.id ?? 0))
    ).toEqual([{ pinId: null }]);
    expect(await remainingImages([photo])).toEqual([]);
    expect(deleteImages()).toContainEqual(['DELETE', 'only-on-expired-pin']);
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('keeps a deleted pin while a report on it, a note on it or a comment on either can still be acted on', async () => {
    const reportedPin = await deletedPin(
      'Reported pin',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );
    const withReportedNote = await deletedPin(
      'Pin with a reported note',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );
    const withReportedComment = await deletedPin(
      'Pin with a reported comment',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );
    const withReportedPinComment = await deletedPin(
      'Pin with a reported comment on it',
      timestampAgo(30 * DAY_MS + HOUR_MS)
    );
    const [note] = await notesOnPin(withReportedNote, await noteImage('a'));
    const [, commented] = await notesOnPin(
      withReportedComment,
      await noteImage('b')
    );

    await db()
      .insert(reports)
      .values({
        category: 'spam',
        locale: 'en',
        moderatableType: 'Pin',
        moderatableId: reportedPin,
        reporterId: ids.carol,
        createdAt: timestampAgo(31 * DAY_MS)
      });
    await reportOn('Note', note?.noteId ?? 0, timestampAgo(31 * DAY_MS));
    await reportOn(
      'Comment',
      commented?.commentId ?? 0,
      timestampAgo(31 * DAY_MS)
    );
    await reportOn(
      'Comment',
      await legacyOnPin(withReportedPinComment),
      timestampAgo(31 * DAY_MS)
    );

    const { planned } = await purge();

    expect(planned.pinIds).toEqual([]);
    expect(
      (
        await leftOfPins([
          reportedPin,
          withReportedNote,
          withReportedComment,
          withReportedPinComment
        ])
      ).pins
    ).toEqual(
      [
        reportedPin,
        withReportedNote,
        withReportedComment,
        withReportedPinComment
      ].sort()
    );
  });
});

async function deletedMap(name: string, deletedAt: string, imageId?: number) {
  const [map] = await db()
    .insert(maps)
    .values({
      userId: ids.alice,
      name,
      description: name,
      status: 'deleted',
      createdAt: at(1),
      updatedAt: deletedAt
    })
    .returning({ id: maps.id });
  const mapId = map?.id ?? 0;
  const content = { mapId, userId: ids.alice, name, description: name };
  const revisions = await db()
    .insert(mapRevisions)
    .values([
      {
        ...content,
        latitude: 35.7,
        longitude: 139.7,
        createdAt: at(1),
        updatedAt: at(1)
      },
      {
        ...content,
        latitude: 35.7,
        longitude: 139.7,
        status: 'deleted',
        createdAt: deletedAt,
        updatedAt: deletedAt
      }
    ])
    .returning({ id: mapRevisions.id });

  if (imageId) {
    await db()
      .insert(mapRevisionImages)
      .values(
        revisions.map(({ id }) => ({
          mapRevisionId: id,
          imageId,
          createdAt: at(1),
          updatedAt: at(1)
        }))
      );
  }

  await db()
    .update(maps)
    .set({ currentRevisionId: revisions[1]?.id ?? 0 })
    .where(eq(maps.id, mapId));

  return mapId;
}

async function propertyOption(mapId: number) {
  const [property] = await db()
    .insert(pinProperties)
    .values({ mapId, name: 'Taste', createdAt: at(1), updatedAt: at(1) })
    .returning({ id: pinProperties.id });
  const [option] = await db()
    .insert(pinPropertyOptions)
    .values({
      pinPropertyId: property?.id ?? 0,
      name: 'Rich',
      createdAt: at(1),
      updatedAt: at(1)
    })
    .returning({ id: pinPropertyOptions.id });

  return option?.id ?? 0;
}

async function onMap(mapId: number) {
  const stamp = { createdAt: at(2), updatedAt: at(2) };
  const optionId = await propertyOption(mapId);
  const deletedPinId = await deletedPin(`Deleted on map ${mapId}`, at(3), {
    mapId,
    optionId
  });
  const shownPinId = await deletedPin(`Shown on map ${mapId}`, at(3), {
    mapId,
    optionId
  });

  await db()
    .update(pins)
    .set({ status: 'published' })
    .where(eq(pins.id, shownPinId));

  const pinNotes = await notesOnPin(
    shownPinId,
    await noteImage(`on-map-${mapId}`)
  );

  await legacyOnPin(deletedPinId);
  await db().batch([
    db()
      .insert(bookmarks)
      .values({ mapId, userId: ids.bob, ...stamp }),
    db()
      .insert(coauthorships)
      .values({ mapId, userId: ids.carol, ...stamp }),
    db()
      .insert(coauthorshipInvitations)
      .values({ mapId, inviterId: ids.alice, inviteeId: ids.bob, ...stamp }),
    db()
      .insert(featuredMaps)
      .values({ mapId, ...stamp }),
    db()
      .insert(votes)
      .values({
        votableType: 'Map',
        votableId: mapId,
        voterType: 'User',
        voterId: ids.bob,
        voteFlag: true,
        ...stamp
      }),
    db()
      .insert(notifications)
      .values({
        key: 'liked',
        notifiableType: 'Map',
        notifiableId: mapId,
        notifierType: 'User',
        notifierId: ids.bob,
        recipientType: 'User',
        recipientId: ids.alice,
        ...stamp
      })
  ]);

  const [journey] = await db()
    .insert(journeys)
    .values({ userId: ids.alice, mapId, startedAt: at(5), ...stamp })
    .returning({ id: journeys.id });
  const [chapter] = await db()
    .insert(chapters)
    .values({
      userId: ids.alice,
      mapId,
      title: `Chapter on map ${mapId}`,
      content: JSON.stringify(CHAPTER_CONTENT),
      mapFeatures: '[]',
      ...stamp
    })
    .returning({ id: chapters.id });

  return {
    pinIds: [deletedPinId, shownPinId],
    noteIds: pinNotes.map(({ noteId }) => noteId),
    journeyId: journey?.id ?? 0,
    chapterId: chapter?.id ?? 0
  };
}

async function leftOfMap(mapId: number) {
  const [
    mapCount,
    revisionCount,
    pinCount,
    propertyCount,
    bookmarkCount,
    coauthorshipCount,
    invitationCount,
    featuredCount,
    voteCount,
    notificationCount
  ] = await Promise.all([
    db().$count(maps, eq(maps.id, mapId)),
    db().$count(mapRevisions, eq(mapRevisions.mapId, mapId)),
    db().$count(pins, eq(pins.mapId, mapId)),
    db().$count(pinProperties, eq(pinProperties.mapId, mapId)),
    db().$count(bookmarks, eq(bookmarks.mapId, mapId)),
    db().$count(coauthorships, eq(coauthorships.mapId, mapId)),
    db().$count(
      coauthorshipInvitations,
      eq(coauthorshipInvitations.mapId, mapId)
    ),
    db().$count(featuredMaps, eq(featuredMaps.mapId, mapId)),
    db().$count(
      votes,
      and(eq(votes.votableType, 'Map'), eq(votes.votableId, mapId))
    ),
    db().$count(
      notifications,
      and(
        eq(notifications.notifiableType, 'Map'),
        eq(notifications.notifiableId, mapId)
      )
    )
  ]);

  return {
    maps: mapCount,
    revisions: revisionCount,
    pins: pinCount,
    properties: propertyCount,
    bookmarks: bookmarkCount,
    coauthorships: coauthorshipCount,
    invitations: invitationCount,
    featured: featuredCount,
    votes: voteCount,
    notifications: notificationCount
  };
}

describe('purging deleted maps', () => {
  it('purges a map deleted more than 30 days ago with everything on it, including what others added', async () => {
    const deleteImages = mockImageDeletions();
    const cover = await noteImage('only-on-expired-map');
    const expired = await deletedMap(
      'Expired map',
      timestampAgo(30 * DAY_MS + HOUR_MS),
      cover
    );
    const recent = await deletedMap('Recent map', timestampAgo(29 * DAY_MS));
    const onExpired = await onMap(expired);
    const onRecent = await onMap(recent);

    const { planned } = await purge();

    expect(planned.mapIds).toEqual([expired]);
    expect(await leftOfMap(expired)).toEqual({
      maps: 0,
      revisions: 0,
      pins: 0,
      properties: 0,
      bookmarks: 0,
      coauthorships: 0,
      invitations: 0,
      featured: 0,
      votes: 0,
      notifications: 0
    });
    expect(await leftOfMap(recent)).toMatchObject({
      maps: 1,
      revisions: 2,
      pins: 1,
      properties: 1,
      bookmarks: 1
    });
    expect((await leftOfNotes(onExpired.noteIds)).notes).toEqual([]);
    expect(await leftOnPins(onExpired.pinIds)).toEqual({
      comments: [],
      notifications: []
    });
    expect((await leftOfNotes(onRecent.noteIds)).notes).toHaveLength(1);
    expect(
      await db()
        .select({ mapId: journeys.mapId })
        .from(journeys)
        .where(eq(journeys.id, onExpired.journeyId))
    ).toEqual([{ mapId: null }]);
    expect(
      await db()
        .select({ mapId: chapters.mapId })
        .from(chapters)
        .where(eq(chapters.id, onExpired.chapterId))
    ).toEqual([{ mapId: null }]);
    expect(await remainingImages([cover])).toEqual([]);
    expect(deleteImages()).toContainEqual(['DELETE', 'only-on-expired-map']);
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('keeps a deleted map while a report on it or on anything on it can still be acted on', async () => {
    const deletedAt = timestampAgo(30 * DAY_MS + HOUR_MS);
    const reportedAt = timestampAgo(31 * DAY_MS);
    const reportedMap = await deletedMap('Reported map', deletedAt);
    const withReportedPin = await deletedMap(
      'Map with a reported pin',
      deletedAt
    );
    const withReportedNote = await deletedMap(
      'Map with a reported note',
      deletedAt
    );
    const onReportedPin = await onMap(withReportedPin);
    const onReportedNote = await onMap(withReportedNote);

    await reportOn('Map', reportedMap, reportedAt);
    await reportOn('Pin', onReportedPin.pinIds[0] ?? 0, reportedAt);
    await reportOn('Note', onReportedNote.noteIds[0] ?? 0, reportedAt);

    const { planned } = await purge();

    expect(planned.mapIds).toEqual([]);

    for (const mapId of [reportedMap, withReportedPin, withReportedNote]) {
      expect((await leftOfMap(mapId)).maps).toBe(1);
    }
  });
});

function chapterContent(...imageNames: string[]) {
  return JSON.stringify({
    root: {
      type: 'root',
      children: imageNames.map((name) => ({
        type: 'image',
        url: `${IMAGE_BASE}/${name}/public`
      }))
    }
  });
}

async function deletedChapter(
  title: string,
  deletedAt: string,
  { coverId, inline = [] }: { coverId?: number; inline?: string[] } = {}
) {
  const content = {
    userId: ids.bob,
    title,
    mapFeatures: '[]'
  };
  const [chapter] = await db()
    .insert(chapters)
    .values({
      ...content,
      content: chapterContent(...inline.slice(-1)),
      status: 'deleted',
      createdAt: at(1),
      updatedAt: deletedAt
    })
    .returning({ id: chapters.id });
  const chapterId = chapter?.id ?? 0;
  const revisions = await db()
    .insert(chapterRevisions)
    .values([
      {
        ...content,
        chapterId,
        content: chapterContent(...inline.slice(0, 1)),
        status: 'published',
        createdAt: at(1),
        updatedAt: at(1)
      },
      {
        ...content,
        chapterId,
        content: chapterContent(...inline.slice(-1)),
        status: 'deleted',
        createdAt: deletedAt,
        updatedAt: deletedAt
      }
    ])
    .returning({ id: chapterRevisions.id });

  if (coverId) {
    await db()
      .insert(chapterRevisionImages)
      .values({
        chapterRevisionId: revisions[0]?.id ?? 0,
        imageId: coverId,
        createdAt: at(1),
        updatedAt: at(1)
      });
  }

  await db()
    .update(chapters)
    .set({ currentRevisionId: revisions[1]?.id ?? 0 })
    .where(eq(chapters.id, chapterId));

  const [comment] = await db()
    .insert(comments)
    .values({
      body: `On ${title}`,
      commentableType: 'Chapter',
      commentableId: chapterId,
      userId: ids.carol,
      createdAt: at(2),
      updatedAt: at(2)
    })
    .returning({ id: comments.id });
  const commentId = comment?.id ?? 0;
  const stamp = { createdAt: at(2), updatedAt: at(2) };

  await db().batch([
    db()
      .insert(commentRevisions)
      .values({ body: `On ${title}`, commentId, userId: ids.carol, ...stamp }),
    db()
      .insert(votes)
      .values({
        votableType: 'Chapter',
        votableId: chapterId,
        voterType: 'User',
        voterId: ids.alice,
        voteFlag: true,
        ...stamp
      }),
    db()
      .insert(notifications)
      .values({
        key: 'comment',
        notifiableType: 'Chapter',
        notifiableId: chapterId,
        notifierType: 'User',
        notifierId: ids.carol,
        recipientType: 'User',
        recipientId: ids.bob,
        ...stamp
      })
  ]);

  return { chapterId, commentId };
}

async function leftOfChapter(chapterId: number) {
  const [
    chapterCount,
    revisionCount,
    commentCount,
    voteCount,
    notificationCount
  ] = await Promise.all([
    db().$count(chapters, eq(chapters.id, chapterId)),
    db().$count(chapterRevisions, eq(chapterRevisions.chapterId, chapterId)),
    db().$count(
      comments,
      and(
        eq(comments.commentableType, 'Chapter'),
        eq(comments.commentableId, chapterId)
      )
    ),
    db().$count(
      votes,
      and(eq(votes.votableType, 'Chapter'), eq(votes.votableId, chapterId))
    ),
    db().$count(
      notifications,
      and(
        eq(notifications.notifiableType, 'Chapter'),
        eq(notifications.notifiableId, chapterId)
      )
    )
  ]);

  return {
    chapters: chapterCount,
    revisions: revisionCount,
    comments: commentCount,
    votes: voteCount,
    notifications: notificationCount
  };
}

describe('purging deleted chapters', () => {
  it('purges a chapter deleted more than 30 days ago with its revisions, photos, comments, likes and notices', async () => {
    const deleteImages = mockImageDeletions();
    const cover = await noteImage('chapter-cover');
    const firstInline = await noteImage('chapter-first-inline');
    const lastInline = await noteImage('chapter-last-inline');
    const shared = await noteImage('chapter-shared-inline');
    const expired = await deletedChapter(
      'Expired chapter',
      timestampAgo(30 * DAY_MS + HOUR_MS),
      {
        coverId: cover,
        inline: ['chapter-first-inline', 'chapter-last-inline']
      }
    );
    const recent = await deletedChapter(
      'Recent chapter',
      timestampAgo(29 * DAY_MS),
      { inline: ['chapter-shared-inline'] }
    );

    const { planned } = await purge();

    expect(planned.chapterIds).toEqual([expired.chapterId]);
    expect(await leftOfChapter(expired.chapterId)).toEqual({
      chapters: 0,
      revisions: 0,
      comments: 0,
      votes: 0,
      notifications: 0
    });
    expect(await leftOfChapter(recent.chapterId)).toEqual({
      chapters: 1,
      revisions: 2,
      comments: 1,
      votes: 1,
      notifications: 1
    });
    expect(
      await remainingImages([cover, firstInline, lastInline, shared])
    ).toEqual([shared]);
    expect(deleteImages()).toEqual(
      expect.arrayContaining([
        ['DELETE', 'chapter-cover'],
        ['DELETE', 'chapter-first-inline'],
        ['DELETE', 'chapter-last-inline']
      ])
    );
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('keeps a deleted chapter while a report on it or on a comment on it can still be acted on', async () => {
    const deletedAt = timestampAgo(30 * DAY_MS + HOUR_MS);
    const reportedAt = timestampAgo(31 * DAY_MS);
    const reported = await deletedChapter('Reported chapter', deletedAt);
    const withReportedComment = await deletedChapter(
      'Chapter with a reported comment',
      deletedAt
    );

    await reportOn('Chapter', reported.chapterId, reportedAt);
    await reportOn('Comment', withReportedComment.commentId, reportedAt);

    const { planned } = await purge();

    expect(planned.chapterIds).toEqual([]);
    expect((await leftOfChapter(reported.chapterId)).chapters).toBe(1);
    expect((await leftOfChapter(withReportedComment.chapterId)).chapters).toBe(
      1
    );
  });
});

async function tag(
  name: string,
  { deletedAt, propertyId }: { deletedAt?: string; propertyId?: number } = {}
) {
  const status = deletedAt ? 'deleted' : 'published';
  const stamp = { createdAt: at(1), updatedAt: deletedAt ?? at(1) };

  if (propertyId) {
    const [option] = await db()
      .insert(pinPropertyOptions)
      .values({ pinPropertyId: propertyId, name, status, ...stamp })
      .returning({ id: pinPropertyOptions.id });

    return option?.id ?? 0;
  }

  const [property] = await db()
    .insert(pinProperties)
    .values({ mapId: ids.ramen, name, status, ...stamp })
    .returning({ id: pinProperties.id });

  return property?.id ?? 0;
}

async function shownByPin(optionId: number) {
  const [revision] = await db()
    .select({ id: pinRevisions.id })
    .from(pinRevisions)
    .where(eq(pinRevisions.pinId, ids.shoyu))
    .limit(1);

  await db()
    .insert(pinRevisionPropertyOptions)
    .values({
      pinRevisionId: revision?.id ?? 0,
      pinPropertyOptionId: optionId,
      createdAt: at(1),
      updatedAt: at(1)
    });
}

describe('purging deleted tags', () => {
  it('purges a tag group or a tag deleted more than a day ago unless a pin revision shows it', async () => {
    const longAgo = timestampAgo(DAY_MS + HOUR_MS);
    const expiredGroup = await tag('Expired group', { deletedAt: longAgo });
    const inExpiredGroup = await tag('In expired group', {
      propertyId: expiredGroup
    });
    const liveGroup = await tag('Live group');
    const expiredTag = await tag('Expired tag', {
      propertyId: liveGroup,
      deletedAt: longAgo
    });
    const shownTag = await tag('Shown tag', {
      propertyId: liveGroup,
      deletedAt: longAgo
    });
    const shownGroup = await tag('Shown group', { deletedAt: longAgo });
    const inShownGroup = await tag('In shown group', {
      propertyId: shownGroup
    });
    const recentGroup = await tag('Recent group', {
      deletedAt: timestampAgo(HOUR_MS)
    });

    await shownByPin(shownTag);
    await shownByPin(inShownGroup);

    const { planned } = await purge();

    expect(planned.propertyIds).toEqual([expiredGroup]);
    expect(planned.optionIds).toEqual([expiredTag]);
    expect(
      (
        await db()
          .select({ id: pinProperties.id })
          .from(pinProperties)
          .where(
            inArray(pinProperties.id, [
              expiredGroup,
              liveGroup,
              shownGroup,
              recentGroup
            ])
          )
      ).map(({ id }) => id)
    ).toEqual([liveGroup, shownGroup, recentGroup]);
    expect(
      (
        await db()
          .select({ id: pinPropertyOptions.id })
          .from(pinPropertyOptions)
          .where(
            inArray(pinPropertyOptions.id, [
              inExpiredGroup,
              expiredTag,
              shownTag,
              inShownGroup
            ])
          )
      ).map(({ id }) => id)
    ).toEqual([shownTag, inShownGroup]);
    expect(await foreignKeyViolations()).toEqual([]);
  });
});

function decideOn(
  type: 'Map' | 'Pin' | 'Note' | 'Chapter' | 'Comment',
  id: number,
  outcome: 'removed' | 'kept',
  decidedAt: string
) {
  return db().insert(moderationDecisions).values({
    moderatableType: type,
    moderatableId: id,
    outcome,
    reason: 'Reviewed.',
    createdAt: decidedAt
  });
}

async function removedNote(body: string, decidedAt: string) {
  const { noteId, commentId } = await deletedNote(body, at(1));

  await db()
    .update(notes)
    .set({ status: 'published' })
    .where(eq(notes.id, noteId));
  await reportOn('Note', noteId, timestampAgo(DAY_MS, Date.parse(decidedAt)));
  await decideOn('Note', noteId, 'removed', decidedAt);

  return { noteId, commentId };
}

describe('purging content removed by moderation', () => {
  it('purges what a decision removed once the decision can no longer be objected to, with everything in it', async () => {
    const longAgo = timestampAgo(200 * DAY_MS);
    const note = await removedNote('Removed note', longAgo);
    const comment = await deletedComment('Removed comment', at(1));
    const pinId = await deletedPin('Removed pin', at(1));
    const mapId = await deletedMap('Removed map', at(1));
    const pinOnMap = await deletedPin('Pin on the removed map', at(1), {
      mapId
    });
    const { chapterId } = await deletedChapter('Removed chapter', at(1));

    await db()
      .update(comments)
      .set({ status: 'published' })
      .where(eq(comments.id, comment));
    await db()
      .update(pins)
      .set({ status: 'published' })
      .where(inArray(pins.id, [pinId, pinOnMap]));
    await db()
      .update(maps)
      .set({ status: 'published' })
      .where(eq(maps.id, mapId));
    await db()
      .update(chapters)
      .set({ status: 'published' })
      .where(eq(chapters.id, chapterId));
    await decideOn('Comment', comment, 'removed', longAgo);
    await decideOn('Pin', pinId, 'removed', longAgo);
    await decideOn('Map', mapId, 'removed', longAgo);
    await decideOn('Chapter', chapterId, 'removed', longAgo);

    const { planned } = await purge();

    expect(planned.noteIds).toContain(note.noteId);
    expect(planned.commentIds).toContain(comment);
    expect(planned.pinIds).toContain(pinId);
    expect(planned.mapIds).toContain(mapId);
    expect(planned.chapterIds).toContain(chapterId);
    expect(await leftOfNotes([note.noteId])).toEqual({
      notes: [],
      revisions: [],
      votes: [],
      notifications: [],
      comments: []
    });
    expect((await leftOf([comment])).comments).toEqual([]);
    expect(
      await db()
        .select({ id: pins.id })
        .from(pins)
        .where(inArray(pins.id, [pinId, pinOnMap]))
    ).toEqual([]);
    expect(
      await db().select({ id: maps.id }).from(maps).where(eq(maps.id, mapId))
    ).toEqual([]);
    expect(
      await db()
        .select({ id: chapters.id })
        .from(chapters)
        .where(eq(chapters.id, chapterId))
    ).toEqual([]);
    expect(
      await db()
        .select({ id: moderationDecisions.id })
        .from(moderationDecisions)
        .where(eq(moderationDecisions.moderatableId, note.noteId))
    ).not.toEqual([]);
    expect(await foreignKeyViolations()).toEqual([]);
  });

  it('keeps planned content that a report or a decision came to hold before the purge ran', async () => {
    const longAgo = timestampAgo(200 * DAY_MS);
    const reported = await removedNote('Reported after planning', longAgo);
    const redecided = await removedNote(
      'Decided again after planning',
      longAgo
    );
    const planned = await planPurge(env, Date.now());

    await reportOn('Note', reported.noteId, timestampAgo(0));
    await decideOn('Note', redecided.noteId, 'removed', timestampAgo(0));
    await purgeRecords(env, planned);

    const held = [reported.noteId, redecided.noteId];

    expect(planned.noteIds).toEqual(expect.arrayContaining(held));
    expect((await leftOfNotes(held)).notes).toEqual(held.sort());
  });

  it('keeps removed content while the decision can be objected to or a report on it awaits one, and content a later decision kept', async () => {
    const objectable = await removedNote(
      'Objectable',
      timestampAgo(150 * DAY_MS)
    );
    const reported = await removedNote(
      'Reported again',
      timestampAgo(200 * DAY_MS)
    );
    const reinstated = await removedNote(
      'Reinstated',
      timestampAgo(220 * DAY_MS)
    );

    await reportOn('Note', reported.noteId, timestampAgo(DAY_MS));
    await decideOn(
      'Note',
      reinstated.noteId,
      'kept',
      timestampAgo(200 * DAY_MS)
    );

    const { planned } = await purge();
    const kept = [objectable.noteId, reported.noteId, reinstated.noteId];

    expect(planned.noteIds).toEqual([]);
    expect((await leftOfNotes(kept)).notes).toEqual(kept.sort());
  });
  it('keeps removed content while an objection to its decision awaits a new one', async () => {
    const objected = await removedNote(
      'Objected to in time',
      timestampAgo(200 * DAY_MS)
    );
    const [decision] = await db()
      .select({ id: moderationDecisions.id })
      .from(moderationDecisions)
      .where(
        and(
          eq(moderationDecisions.moderatableType, 'Note'),
          eq(moderationDecisions.moderatableId, objected.noteId)
        )
      );

    await db()
      .insert(moderationObjections)
      .values({
        decisionId: decision?.id ?? 0,
        details: 'It was mine.',
        staffMemberId: 1,
        createdAt: timestampAgo(190 * DAY_MS)
      });

    const { planned } = await purge();

    expect(planned.noteIds).not.toContain(objected.noteId);
    expect((await leftOfNotes([objected.noteId])).notes).toEqual([
      objected.noteId
    ]);
  });

  it('leaves planned content to a later run when a report arrived since it checked the holds', async () => {
    const note = await removedNote('Removed', timestampAgo(200 * DAY_MS));
    const planned = await planPurge(env, Date.now());

    await reportOn('Comment', 999_999, timestampAgo(0));
    await purgeRecords(env, planned);

    expect((await leftOfNotes([note.noteId])).notes).toEqual([note.noteId]);

    for (const table of [reports, moderationDecisions, moderationObjections]) {
      await db()
        .update(table)
        .set({ createdAt: timestampAgo(DAY_MS) })
        .where(gte(table.createdAt, timestampAgo(10 * 60 * 1000)));
    }
    await purgeRecords(env, await planPurge(env, Date.now()));

    expect((await leftOfNotes([note.noteId])).notes).toEqual([]);
  });
});
