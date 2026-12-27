import type { Image, ImageVariants } from '@qoodish/api-contract';
import {
  and,
  eq,
  exists,
  inArray,
  not,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql
} from 'drizzle-orm';
import {
  QueryBuilder,
  type SQLiteColumn,
  type SQLiteTable
} from 'drizzle-orm/sqlite-core';
import {
  currentTimestamp,
  type Database,
  generatedId,
  inIds,
  selected
} from './db/client.ts';
import {
  chapterRevisionImages,
  chapterRevisions,
  chapters,
  imageDeletions,
  images,
  journeyCheckinImages,
  mapRevisionImages,
  mapRevisions,
  noteRevisionImages,
  noteRevisions,
  userRevisions,
  users
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';

const qb = new QueryBuilder();

export function sameIds(
  left: readonly number[],
  right: readonly number[]
): boolean {
  const remaining = new Set(right);

  return (
    left.length === remaining.size && left.every((id) => remaining.delete(id))
  );
}

export function imageOwnersQuery(db: Database, imageIds: readonly number[]) {
  return db
    .select({ userId: images.userId })
    .from(images)
    .where(inIds(images.id, imageIds));
}

export function unownedImages(
  owners: readonly { userId: number }[],
  imageIds: readonly number[],
  editorId: number
): MessageKey[] {
  if (owners.length !== imageIds.length) {
    throw new ApiError('NotFound');
  }

  return owners.every((owner) => owner.userId === editorId)
    ? []
    : ['image_not_owned'];
}

export async function unownedImageErrors(
  db: Database,
  imageIds: readonly number[],
  editorId: number
): Promise<MessageKey[]> {
  if (imageIds.length === 0) {
    return [];
  }

  return unownedImages(
    await imageOwnersQuery(db, imageIds),
    imageIds,
    editorId
  );
}

export async function createImage(
  db: Database,
  { userId, url }: { userId: number; url: string }
): Promise<number> {
  const now = currentTimestamp();
  const created = await db
    .insert(images)
    .values({ userId, url, createdAt: now, updatedAt: now })
    .returning({ id: images.id })
    .get();

  return created.id;
}

export function variantUrl(url: string, variant: string): string {
  return url.replace(/\/[^/]+$/, `/${variant}`);
}

function variants(url: string): Omit<ImageVariants, 'url'> {
  return {
    avatar: variantUrl(url, 'avatar'),
    card: variantUrl(url, 'card'),
    hero: variantUrl(url, 'hero'),
    ogp: variantUrl(url, 'ogp')
  };
}

export function imageVariants(url: string): ImageVariants {
  return { ...variants(url), url };
}

export function image(id: number, url: string): Image {
  return { id, url, ...variants(url) };
}

export function primaryImage(url: string | undefined): {
  image: ImageVariants | null;
  image_url: string;
} {
  return url === undefined
    ? { image: null, image_url: '' }
    : { image: imageVariants(url), image_url: url };
}

export function imagesDeletion(
  db: Database,
  imageIds: SQLWrapper,
  readImageIds: readonly number[]
) {
  return db
    .delete(images)
    .where(and(inArray(images.id, imageIds), inIds(images.id, readImageIds)));
}

function referencedFrom(
  { table, column }: { table: SQLiteTable; column: SQLiteColumn },
  condition?: SQL
) {
  return exists(
    qb
      .select({ id: column })
      .from(table)
      .where(and(eq(column, images.id), condition))
  );
}

const VARIANT_NAME_CHARACTERS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';

const delivery = sql`rtrim(${images.url}, ${VARIANT_NAME_CHARACTERS})`;

export function photoDroppedFrom(
  content: SQLWrapper,
  { userId, revisedContent }: { userId: SQLWrapper; revisedContent: string }
): SQL {
  return exists(
    qb
      .select({ id: images.id })
      .from(images)
      .where(
        and(
          eq(images.userId, userId),
          sql`instr(${content}, ${delivery}) > 0`,
          sql`instr(${revisedContent}, ${delivery}) = 0`
        )
      )
  );
}

function shownInChapterContent(
  chapterCondition?: SQL,
  revisionCondition?: SQL
) {
  return or(
    exists(
      qb
        .select({ id: chapters.id })
        .from(chapters)
        .where(
          and(
            eq(chapters.userId, images.userId),
            sql`instr(${chapters.content}, ${delivery}) > 0`,
            chapterCondition
          )
        )
    ),
    exists(
      qb
        .select({ id: chapterRevisions.id })
        .from(chapterRevisions)
        .where(
          and(
            eq(chapterRevisions.userId, images.userId),
            sql`instr(${chapterRevisions.content}, ${delivery}) > 0`,
            revisionCondition
          )
        )
    )
  );
}

type ReferenceExceptions = {
  chapterIds?: SQLWrapper;
  checkinIds?: SQLWrapper;
  mapRevisionIds?: SQLWrapper;
  noteRevisionIds?: SQLWrapper;
};

function referenced({
  chapterIds,
  checkinIds,
  mapRevisionIds,
  noteRevisionIds
}: ReferenceExceptions = {}): SQL {
  return or(
    referencedFrom({ table: users, column: users.imageId }),
    referencedFrom({ table: userRevisions, column: userRevisions.imageId }),
    referencedFrom(
      { table: mapRevisionImages, column: mapRevisionImages.imageId },
      mapRevisionIds &&
        notInArray(mapRevisionImages.mapRevisionId, mapRevisionIds)
    ),
    referencedFrom(
      { table: noteRevisionImages, column: noteRevisionImages.imageId },
      noteRevisionIds &&
        notInArray(noteRevisionImages.noteRevisionId, noteRevisionIds)
    ),
    referencedFrom(
      { table: chapterRevisionImages, column: chapterRevisionImages.imageId },
      chapterIds &&
        notInArray(
          chapterRevisionImages.chapterRevisionId,
          qb
            .select({ id: chapterRevisions.id })
            .from(chapterRevisions)
            .where(inArray(chapterRevisions.chapterId, chapterIds))
        )
    ),
    referencedFrom(
      { table: journeyCheckinImages, column: journeyCheckinImages.imageId },
      checkinIds &&
        notInArray(journeyCheckinImages.journeyCheckinId, checkinIds)
    ),
    chapterIds
      ? shownInChapterContent(
          notInArray(chapters.id, chapterIds),
          notInArray(chapterRevisions.chapterId, chapterIds)
        )
      : shownInChapterContent()
  ) as SQL;
}

function imagesQueueing(
  db: Database,
  imageIds: SQLWrapper,
  exceptions: ReferenceExceptions
) {
  return db
    .insert(imageDeletions)
    .select(
      db
        .select({
          id: generatedId(),
          createdAt: selected(currentTimestamp(), 'created_at'),
          imageId: images.id,
          url: images.url
        })
        .from(images)
        .where(and(inArray(images.id, imageIds), not(referenced(exceptions))))
    )
    .onConflictDoNothing();
}

export function photosOfCheckinsQueueing(db: Database, checkinIds: SQLWrapper) {
  return imagesQueueing(
    db,
    db
      .select({ id: journeyCheckinImages.imageId })
      .from(journeyCheckinImages)
      .where(inArray(journeyCheckinImages.journeyCheckinId, checkinIds)),
    { checkinIds }
  );
}

export function photosOfNotesQueueing(db: Database, noteIds: SQLWrapper) {
  const noteRevisionIds = db
    .select({ id: noteRevisions.id })
    .from(noteRevisions)
    .where(inArray(noteRevisions.noteId, noteIds));

  return imagesQueueing(
    db,
    db
      .select({ id: noteRevisionImages.imageId })
      .from(noteRevisionImages)
      .where(inArray(noteRevisionImages.noteRevisionId, noteRevisionIds)),
    { noteRevisionIds }
  );
}

export function photosOfMapsQueueing(db: Database, mapIds: SQLWrapper) {
  const mapRevisionIds = db
    .select({ id: mapRevisions.id })
    .from(mapRevisions)
    .where(inArray(mapRevisions.mapId, mapIds));

  return imagesQueueing(
    db,
    db
      .select({ id: mapRevisionImages.imageId })
      .from(mapRevisionImages)
      .where(inArray(mapRevisionImages.mapRevisionId, mapRevisionIds)),
    { mapRevisionIds }
  );
}

export function photosOfChaptersQueueing(db: Database, chapterIds: SQLWrapper) {
  const revisionIds = db
    .select({ id: chapterRevisions.id })
    .from(chapterRevisions)
    .where(inArray(chapterRevisions.chapterId, chapterIds));

  return imagesQueueing(
    db,
    db
      .select({ id: images.id })
      .from(images)
      .where(
        or(
          inArray(
            images.id,
            db
              .select({ id: chapterRevisionImages.imageId })
              .from(chapterRevisionImages)
              .where(
                inArray(chapterRevisionImages.chapterRevisionId, revisionIds)
              )
          ),
          shownInChapterContent(
            inArray(chapters.id, chapterIds),
            inArray(chapterRevisions.chapterId, chapterIds)
          )
        )
      ),
    { chapterIds }
  );
}

export function queuedImagesDeletion(db: Database) {
  const queuedImageIds = db
    .select({ id: imageDeletions.imageId })
    .from(imageDeletions);

  return [
    db
      .delete(images)
      .where(and(inArray(images.id, queuedImageIds), not(referenced()))),
    db
      .delete(imageDeletions)
      .where(
        inArray(
          imageDeletions.imageId,
          db.select({ id: images.id }).from(images)
        )
      )
  ] as const;
}

export function queuedImageDeletionsQuery(db: Database, limit: number) {
  return db
    .select({ id: imageDeletions.id, url: imageDeletions.url })
    .from(imageDeletions)
    .orderBy(sql`random()`)
    .limit(limit);
}

export function imageDeletionsCompletion(
  db: Database,
  imageDeletionIds: readonly number[]
) {
  return db
    .delete(imageDeletions)
    .where(inIds(imageDeletions.id, imageDeletionIds));
}
