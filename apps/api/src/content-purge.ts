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
  inArray,
  isNull,
  lte,
  not,
  notExists,
  notInArray,
  or,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { bookmarksDeletion } from './bookmarks.ts';
import {
  CHAPTER_RETENTION_MS,
  chapterRevisionsDeletion,
  chaptersDeletion,
  detachChaptersFromMaps
} from './chapters.ts';
import {
  cloudflareImageId,
  deleteCloudflareImage
} from './cloudflare-images.ts';
import { coauthorshipInvitationsDeletion } from './coauthorship-invitations.ts';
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
  chapterRevisions,
  chapters,
  commentRevisions,
  comments,
  mapRevisions,
  maps,
  noteRevisions,
  notes,
  pinProperties,
  pinPropertyOptions,
  pinRevisionPropertyOptions,
  pinRevisions,
  pins
} from './db/schema.ts';
import type { Env } from './env.ts';
import {
  imageDeletionsCompletion,
  photosOfChaptersQueueing,
  photosOfCheckinsQueueing,
  photosOfMapsQueueing,
  photosOfNotesQueueing,
  queuedImageDeletionsQuery,
  queuedImagesDeletion
} from './images.ts';
import {
  detachJourneysFromMaps,
  detachJourneysFromPins,
  type ExpiredRecords,
  expiredRecordIds,
  expiredRecordsPurge,
  purgedCheckinIdsQuery
} from './journeys.ts';
import {
  coauthorshipsDeletion,
  featuredMapsDeletion,
  MAP_RETENTION_MS,
  mapRevisionsDeletion,
  mapsDeletion
} from './maps.ts';
import {
  NOTE_RETENTION_MS,
  noteRevisionsDeletion,
  notesDeletion
} from './notes.ts';
import { notificationsOnDeletion } from './notifications.ts';
import {
  pinPropertiesDeletion,
  pinPropertyOptionsDeletion,
  TAG_RETENTION_MS
} from './pin-properties.ts';
import {
  PIN_RETENTION_MS,
  pinRevisionsDeletion,
  pinsDeletion
} from './pins.ts';
import { underModeration } from './reports.ts';
import { votesOnDeletion } from './votes.ts';

const IMAGES_PER_PURGE = 50;
const IMAGE_DELETION_CONCURRENCY = 6;
const EXPIRED_COMMENTS_PER_PURGE = 200;
const EXPIRED_NOTES_PER_PURGE = 100;
const EXPIRED_PINS_PER_PURGE = 20;
const EXPIRED_MAPS_PER_PURGE = 5;
const EXPIRED_CHAPTERS_PER_PURGE = 20;
const EXPIRED_TAGS_PER_PURGE = 100;

export type Purge = ExpiredRecords & {
  commentIds?: number[];
  noteIds?: number[];
  pinIds?: number[];
  mapIds?: number[];
  chapterIds?: number[];
  propertyIds?: number[];
  optionIds?: number[];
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

function commentsPurge(db: Database, commented: SQL | undefined) {
  const commentIds = db
    .select({ id: comments.id })
    .from(comments)
    .where(commented);

  return [
    votesOnDeletion(db, 'Comment', commentIds),
    notificationsOnDeletion(db, 'Comment', commentIds),
    commentRevisionsDeletion(db, commentIds),
    commentsDeletion(db, commentIds)
  ] as const;
}

function noteDependentsPurge(db: Database, noteIds: SQLWrapper) {
  return [
    photosOfNotesQueueing(db, noteIds),
    ...commentsPurge(db, commentsOn('Note', noteIds)),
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

function pinDeletedBefore(db: Database, purgedAt: number) {
  return and(
    eq(pins.status, 'deleted'),
    exists(
      db
        .select({ id: pinRevisions.id })
        .from(pinRevisions)
        .where(
          and(
            eq(pinRevisions.id, pins.currentRevisionId),
            eq(pinRevisions.status, 'deleted'),
            lte(
              pinRevisions.createdAt,
              timestampAgo(PIN_RETENTION_MS, purgedAt)
            )
          )
        )
    )
  );
}

function commentsOnPins(pinIds: SQLWrapper) {
  return and(
    eq(comments.commentableType, 'Pin'),
    inArray(comments.commentableId, pinIds)
  );
}

function pinUnheld(db: Database, purgedAt: number): SQL {
  const notesOnPin = db
    .select({ id: notes.id })
    .from(notes)
    .where(eq(notes.pinId, pins.id));

  return and(
    not(underModeration(db, 'Pin', pins.id, purgedAt)),
    notExists(
      db
        .select({ id: notes.id })
        .from(notes)
        .where(
          and(
            eq(notes.pinId, pins.id),
            underModeration(db, 'Note', notes.id, purgedAt)
          )
        )
    ),
    notExists(
      db
        .select({ id: comments.id })
        .from(comments)
        .where(
          and(
            or(
              commentsOn('Note', notesOnPin),
              and(
                eq(comments.commentableType, 'Pin'),
                eq(comments.commentableId, pins.id)
              )
            ),
            underModeration(db, 'Comment', comments.id, purgedAt)
          )
        )
    )
  ) as SQL;
}

async function expiredPinIds(
  db: Database,
  purgedAt: number
): Promise<number[]> {
  const rows = await db
    .select({ id: pins.id })
    .from(pins)
    .where(and(pinDeletedBefore(db, purgedAt), pinUnheld(db, purgedAt)))
    .orderBy(asc(pins.id))
    .limit(EXPIRED_PINS_PER_PURGE);

  return rows.map(({ id }) => id);
}

function pinDependentsPurge(db: Database, pinIds: SQLWrapper) {
  const notesOnPins = db
    .select({ id: notes.id })
    .from(notes)
    .where(inArray(notes.pinId, pinIds));

  return [
    ...noteDependentsPurge(db, notesOnPins),
    ...notesDeletion(db, notesOnPins),
    ...commentsPurge(db, commentsOnPins(pinIds)),
    notificationsOnDeletion(db, 'Pin', pinIds),
    ...detachJourneysFromPins(db, pinIds),
    ...pinRevisionsDeletion(db, pinIds)
  ] as const;
}

function expiredPinsPurge(
  db: Database,
  pinIds: readonly number[],
  purgedAt: number
) {
  const expired = db
    .select({ id: pins.id })
    .from(pins)
    .where(and(inIds(pins.id, pinIds), pinDeletedBefore(db, purgedAt)));
  const unrevised = db
    .select({ id: pins.id })
    .from(pins)
    .where(
      and(
        inIds(pins.id, pinIds),
        eq(pins.status, 'deleted'),
        isNull(pins.currentRevisionId)
      )
    );

  return [
    ...pinDependentsPurge(db, expired),
    pinsDeletion(db, unrevised)
  ] as const;
}

function mapDeletedBefore(db: Database, purgedAt: number) {
  return and(
    eq(maps.status, 'deleted'),
    exists(
      db
        .select({ id: mapRevisions.id })
        .from(mapRevisions)
        .where(
          and(
            eq(mapRevisions.id, maps.currentRevisionId),
            eq(mapRevisions.status, 'deleted'),
            lte(
              mapRevisions.createdAt,
              timestampAgo(MAP_RETENTION_MS, purgedAt)
            )
          )
        )
    )
  );
}

function mapUnheld(db: Database, purgedAt: number) {
  return and(
    not(underModeration(db, 'Map', maps.id, purgedAt)),
    notExists(
      db
        .select({ id: pins.id })
        .from(pins)
        .where(and(eq(pins.mapId, maps.id), not(pinUnheld(db, purgedAt))))
    )
  );
}

async function expiredMapIds(
  db: Database,
  purgedAt: number
): Promise<number[]> {
  const rows = await db
    .select({ id: maps.id })
    .from(maps)
    .where(and(mapDeletedBefore(db, purgedAt), mapUnheld(db, purgedAt)))
    .orderBy(asc(maps.id))
    .limit(EXPIRED_MAPS_PER_PURGE);

  return rows.map(({ id }) => id);
}

function expiredMapsPurge(
  db: Database,
  mapIds: readonly number[],
  purgedAt: number
) {
  const expired = db
    .select({ id: maps.id })
    .from(maps)
    .where(and(inIds(maps.id, mapIds), mapDeletedBefore(db, purgedAt)));
  const pinsOnMaps = db
    .select({ id: pins.id })
    .from(pins)
    .where(inArray(pins.mapId, expired));
  const propertiesOfMaps = db
    .select({ id: pinProperties.id })
    .from(pinProperties)
    .where(inArray(pinProperties.mapId, expired));
  const unrevised = db
    .select({ id: maps.id })
    .from(maps)
    .where(
      and(
        inIds(maps.id, mapIds),
        eq(maps.status, 'deleted'),
        isNull(maps.currentRevisionId)
      )
    );

  return [
    ...pinDependentsPurge(db, pinsOnMaps),
    pinsDeletion(db, pinsOnMaps),
    ...pinPropertiesDeletion(db, propertiesOfMaps),
    photosOfMapsQueueing(db, expired),
    votesOnDeletion(db, 'Map', expired),
    notificationsOnDeletion(db, 'Map', expired),
    coauthorshipsDeletion(db, { mapIds: expired }),
    bookmarksDeletion(db, { mapIds: expired }),
    coauthorshipInvitationsDeletion(db, { mapIds: expired }),
    featuredMapsDeletion(db, expired),
    detachJourneysFromMaps(db, expired),
    detachChaptersFromMaps(db, expired),
    ...mapRevisionsDeletion(db, expired),
    mapsDeletion(db, unrevised)
  ] as const;
}

function chapterDeletedBefore(db: Database, purgedAt: number) {
  return and(
    eq(chapters.status, 'deleted'),
    exists(
      db
        .select({ id: chapterRevisions.id })
        .from(chapterRevisions)
        .where(
          and(
            eq(chapterRevisions.id, chapters.currentRevisionId),
            eq(chapterRevisions.status, 'deleted'),
            lte(
              chapterRevisions.createdAt,
              timestampAgo(CHAPTER_RETENTION_MS, purgedAt)
            )
          )
        )
    )
  );
}

function chapterUnheld(db: Database, purgedAt: number) {
  return and(
    not(underModeration(db, 'Chapter', chapters.id, purgedAt)),
    notExists(
      db
        .select({ id: comments.id })
        .from(comments)
        .where(
          and(
            eq(comments.commentableType, 'Chapter'),
            eq(comments.commentableId, chapters.id),
            underModeration(db, 'Comment', comments.id, purgedAt)
          )
        )
    )
  );
}

async function expiredChapterIds(
  db: Database,
  purgedAt: number
): Promise<number[]> {
  const rows = await db
    .select({ id: chapters.id })
    .from(chapters)
    .where(and(chapterDeletedBefore(db, purgedAt), chapterUnheld(db, purgedAt)))
    .orderBy(asc(chapters.id))
    .limit(EXPIRED_CHAPTERS_PER_PURGE);

  return rows.map(({ id }) => id);
}

function expiredChaptersPurge(
  db: Database,
  chapterIds: readonly number[],
  purgedAt: number
) {
  const expired = db
    .select({ id: chapters.id })
    .from(chapters)
    .where(
      and(inIds(chapters.id, chapterIds), chapterDeletedBefore(db, purgedAt))
    );
  const unrevised = db
    .select({ id: chapters.id })
    .from(chapters)
    .where(
      and(
        inIds(chapters.id, chapterIds),
        eq(chapters.status, 'deleted'),
        isNull(chapters.currentRevisionId)
      )
    );

  return [
    photosOfChaptersQueueing(db, expired),
    ...commentsPurge(db, commentsOn('Chapter', expired)),
    votesOnDeletion(db, 'Chapter', expired),
    notificationsOnDeletion(db, 'Chapter', expired),
    ...chapterRevisionsDeletion(db, expired),
    chaptersDeletion(db, unrevised)
  ] as const;
}

function tagDeletedBefore(
  table: typeof pinProperties | typeof pinPropertyOptions,
  purgedAt: number
) {
  return and(
    eq(table.status, 'deleted'),
    lte(table.updatedAt, timestampAgo(TAG_RETENTION_MS, purgedAt))
  );
}

function optionsShownByPins(db: Database) {
  return db
    .select({ id: pinRevisionPropertyOptions.pinPropertyOptionId })
    .from(pinRevisionPropertyOptions);
}

function noOptionShownByPins(db: Database) {
  return notExists(
    db
      .select({ id: pinPropertyOptions.id })
      .from(pinPropertyOptions)
      .where(
        and(
          eq(pinPropertyOptions.pinPropertyId, pinProperties.id),
          inArray(pinPropertyOptions.id, optionsShownByPins(db))
        )
      )
  );
}

async function expiredTagIds(
  db: Database,
  purgedAt: number
): Promise<{ propertyIds: number[]; optionIds: number[] }> {
  const [properties, options] = await db.batch([
    db
      .select({ id: pinProperties.id })
      .from(pinProperties)
      .where(
        and(tagDeletedBefore(pinProperties, purgedAt), noOptionShownByPins(db))
      )
      .orderBy(asc(pinProperties.id))
      .limit(EXPIRED_TAGS_PER_PURGE),
    db
      .select({ id: pinPropertyOptions.id })
      .from(pinPropertyOptions)
      .where(
        and(
          tagDeletedBefore(pinPropertyOptions, purgedAt),
          notInArray(pinPropertyOptions.id, optionsShownByPins(db))
        )
      )
      .orderBy(asc(pinPropertyOptions.id))
      .limit(EXPIRED_TAGS_PER_PURGE)
  ]);

  return {
    propertyIds: properties.map(({ id }) => id),
    optionIds: options.map(({ id }) => id)
  };
}

function expiredTagsPurge(
  db: Database,
  { propertyIds = [], optionIds = [] }: Purge,
  purgedAt: number
) {
  const expiredProperties = db
    .select({ id: pinProperties.id })
    .from(pinProperties)
    .where(
      and(
        inIds(pinProperties.id, propertyIds),
        tagDeletedBefore(pinProperties, purgedAt),
        noOptionShownByPins(db)
      )
    );
  const expiredOptions = db
    .select({ id: pinPropertyOptions.id })
    .from(pinPropertyOptions)
    .where(
      and(
        inIds(pinPropertyOptions.id, optionIds),
        tagDeletedBefore(pinPropertyOptions, purgedAt),
        notInArray(pinPropertyOptions.id, optionsShownByPins(db))
      )
    );

  return [
    pinPropertyOptionsDeletion(db, expiredOptions),
    ...pinPropertiesDeletion(db, expiredProperties)
  ] as const;
}

export async function planPurge(env: Env, purgedAt: number): Promise<Purge> {
  const db = database(env.DB);

  return {
    ...(await expiredRecordIds(db, purgedAt)),
    commentIds: await expiredCommentIds(db, purgedAt),
    noteIds: await expiredNoteIds(db, purgedAt),
    pinIds: await expiredPinIds(db, purgedAt),
    mapIds: await expiredMapIds(db, purgedAt),
    chapterIds: await expiredChapterIds(db, purgedAt),
    ...(await expiredTagIds(db, purgedAt)),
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
    ...expiredPinsPurge(db, purge.pinIds ?? [], purge.purgedAt),
    ...expiredMapsPurge(db, purge.mapIds ?? [], purge.purgedAt),
    ...expiredChaptersPurge(db, purge.chapterIds ?? [], purge.purgedAt),
    ...expiredTagsPurge(db, purge, purge.purgedAt),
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
