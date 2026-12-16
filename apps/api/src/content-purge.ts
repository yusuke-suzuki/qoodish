import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep
} from 'cloudflare:workers';
import {
  and,
  asc,
  eq,
  exists,
  isNull,
  lte,
  not,
  notExists,
  type SQLWrapper
} from 'drizzle-orm';
import {
  cloudflareImageId,
  deleteCloudflareImage
} from './cloudflare-images.ts';
import {
  COMMENT_RETENTION_MS,
  commentRevisionsDeletion,
  commentsDeletion,
  commentsOn
} from './comments.ts';
import {
  chunks,
  type Database,
  database,
  inIds,
  timestampAgo
} from './db/client.ts';
import {
  commentRevisions,
  comments,
  noteRevisions,
  notes
} from './db/schema.ts';
import type { Env } from './env.ts';
import {
  imageDeletionsCompletion,
  photosOfCheckinsQueueing,
  photosOfNotesQueueing,
  queuedImageDeletionsQuery,
  queuedImagesDeletion
} from './images.ts';
import {
  type ExpiredRecords,
  expiredRecordIds,
  expiredRecordsPurge,
  purgedCheckinIdsQuery
} from './journeys.ts';
import {
  NOTE_RETENTION_MS,
  noteRevisionsDeletion,
  notesDeletion
} from './notes.ts';
import { notificationsOnDeletion } from './notifications.ts';
import { underModeration } from './reports.ts';
import { votesOnDeletion } from './votes.ts';

const IMAGES_PER_PURGE = 50;
const IMAGE_DELETION_CONCURRENCY = 6;
const EXPIRED_COMMENTS_PER_PURGE = 200;
const EXPIRED_NOTES_PER_PURGE = 100;

export type Purge = ExpiredRecords & {
  commentIds?: number[];
  noteIds?: number[];
  purgedAt: number;
};

export type QueuedImage = { id: number; url: string };

function expiredComment(db: Database, purgedAt: number) {
  return and(
    eq(comments.status, 'deleted'),
    exists(
      db
        .select({ id: commentRevisions.id })
        .from(commentRevisions)
        .where(
          and(
            eq(commentRevisions.id, comments.currentRevisionId),
            eq(commentRevisions.status, 'deleted'),
            lte(
              commentRevisions.createdAt,
              timestampAgo(COMMENT_RETENTION_MS, purgedAt)
            )
          )
        )
    ),
    not(underModeration(db, 'Comment', comments.id, purgedAt))
  );
}

async function expiredCommentIds(
  db: Database,
  purgedAt: number
): Promise<number[]> {
  const rows = await db
    .select({ id: comments.id })
    .from(comments)
    .where(expiredComment(db, purgedAt))
    .orderBy(asc(comments.id))
    .limit(EXPIRED_COMMENTS_PER_PURGE);

  return rows.map(({ id }) => id);
}

function expiredCommentsPurge(
  db: Database,
  commentIds: readonly number[],
  purgedAt: number
) {
  const expired = db
    .select({ id: comments.id })
    .from(comments)
    .where(and(inIds(comments.id, commentIds), expiredComment(db, purgedAt)));
  const unrevised = db
    .select({ id: comments.id })
    .from(comments)
    .where(
      and(
        inIds(comments.id, commentIds),
        eq(comments.status, 'deleted'),
        isNull(comments.currentRevisionId)
      )
    );

  return [
    votesOnDeletion(db, 'Comment', expired),
    notificationsOnDeletion(db, 'Comment', expired),
    commentRevisionsDeletion(db, expired),
    commentsDeletion(db, unrevised)
  ] as const;
}

function noteUnheld(db: Database, purgedAt: number) {
  return and(
    not(underModeration(db, 'Note', notes.id, purgedAt)),
    notExists(
      db
        .select({ id: comments.id })
        .from(comments)
        .where(
          and(
            eq(comments.commentableType, 'Note'),
            eq(comments.commentableId, notes.id),
            underModeration(db, 'Comment', comments.id, purgedAt)
          )
        )
    )
  );
}

function noteDeletedBefore(db: Database, purgedAt: number) {
  return and(
    eq(notes.status, 'deleted'),
    exists(
      db
        .select({ id: noteRevisions.id })
        .from(noteRevisions)
        .where(
          and(
            eq(noteRevisions.id, notes.currentRevisionId),
            eq(noteRevisions.status, 'deleted'),
            lte(
              noteRevisions.createdAt,
              timestampAgo(NOTE_RETENTION_MS, purgedAt)
            )
          )
        )
    )
  );
}

async function expiredNoteIds(
  db: Database,
  purgedAt: number
): Promise<number[]> {
  const rows = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(noteDeletedBefore(db, purgedAt), noteUnheld(db, purgedAt)))
    .orderBy(asc(notes.id))
    .limit(EXPIRED_NOTES_PER_PURGE);

  return rows.map(({ id }) => id);
}

function noteDependentsPurge(db: Database, noteIds: SQLWrapper) {
  const commentsOnNotes = db
    .select({ id: comments.id })
    .from(comments)
    .where(commentsOn('Note', noteIds));

  return [
    photosOfNotesQueueing(db, noteIds),
    votesOnDeletion(db, 'Comment', commentsOnNotes),
    notificationsOnDeletion(db, 'Comment', commentsOnNotes),
    commentRevisionsDeletion(db, commentsOnNotes),
    commentsDeletion(db, commentsOnNotes),
    votesOnDeletion(db, 'Note', noteIds),
    notificationsOnDeletion(db, 'Note', noteIds)
  ] as const;
}

function expiredNotesPurge(
  db: Database,
  noteIds: readonly number[],
  purgedAt: number
) {
  const expired = db
    .select({ id: notes.id })
    .from(notes)
    .where(and(inIds(notes.id, noteIds), noteDeletedBefore(db, purgedAt)));
  const unrevised = db
    .select({ id: notes.id })
    .from(notes)
    .where(
      and(
        inIds(notes.id, noteIds),
        eq(notes.status, 'deleted'),
        isNull(notes.currentRevisionId)
      )
    );

  return [
    ...noteDependentsPurge(db, expired),
    ...noteRevisionsDeletion(db, expired),
    ...notesDeletion(db, unrevised)
  ] as const;
}

export async function planPurge(env: Env, purgedAt: number): Promise<Purge> {
  const db = database(env.DB);

  return {
    ...(await expiredRecordIds(db, purgedAt)),
    commentIds: await expiredCommentIds(db, purgedAt),
    noteIds: await expiredNoteIds(db, purgedAt),
    purgedAt
  };
}

export async function purgeRecords(env: Env, purge: Purge): Promise<void> {
  const db = database(env.DB);

  await db.batch([
    photosOfCheckinsQueueing(
      db,
      purgedCheckinIdsQuery(db, purge, purge.purgedAt)
    ),
    ...expiredRecordsPurge(db, purge, purge.purgedAt),
    ...expiredCommentsPurge(db, purge.commentIds ?? [], purge.purgedAt),
    ...expiredNotesPurge(db, purge.noteIds ?? [], purge.purgedAt),
    ...queuedImagesDeletion(db)
  ]);
}

export async function queuedImages(env: Env): Promise<QueuedImage[]> {
  return queuedImageDeletionsQuery(database(env.DB), IMAGES_PER_PURGE);
}

export async function deleteImagesAtCloudflare(
  env: Env,
  queued: readonly QueuedImage[]
): Promise<number[]> {
  const deletedIds: number[] = [];

  for (const group of chunks(queued, IMAGE_DELETION_CONCURRENCY)) {
    const outcomes = await Promise.allSettled(
      group.map(async ({ url }) => {
        const imageId = cloudflareImageId(env, url);

        if (imageId !== undefined) {
          await deleteCloudflareImage(env, imageId);
        }
      })
    );

    outcomes.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') {
        deletedIds.push(group[index]?.id ?? 0);
      } else {
        console.error(outcome.reason);
      }
    });
  }

  return deletedIds;
}

export async function completeImageDeletions(
  env: Env,
  imageDeletionIds: readonly number[]
): Promise<void> {
  if (imageDeletionIds.length > 0) {
    await imageDeletionsCompletion(database(env.DB), imageDeletionIds);
  }
}

export class ContentPurge extends WorkflowEntrypoint<Env> {
  async run(event: WorkflowEvent<unknown>, step: WorkflowStep): Promise<void> {
    const purge = await step.do('find what can no longer be restored', () =>
      planPurge(this.env, event.timestamp.getTime())
    );

    await step.do('purge it with the photos only it showed', () =>
      purgeRecords(this.env, purge)
    );

    const queued = await step.do('find photos to delete', () =>
      queuedImages(this.env)
    );

    const deletedIds = await step.do('delete them at Cloudflare Images', () =>
      deleteImagesAtCloudflare(this.env, queued)
    );

    await step.do('take the deleted ones off the queue', () =>
      completeImageDeletions(this.env, deletedIds)
    );
  }
}
