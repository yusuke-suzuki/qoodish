import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  max,
  notExists,
  or,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { commentBody } from './comments.ts';
import { FEED_PER_PAGE, type FeedCursor } from './cursor.ts';
import {
  currentTimestamp,
  type Database,
  inIds,
  scalar,
  unrevisedRecord
} from './db/client.ts';
import {
  images,
  noteRevisionImages,
  noteRevisions,
  notes,
  pins
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import { sameIds, unownedImageErrors } from './images.ts';
import { feedPage, first } from './routing.ts';
import { imageIds } from './validation.ts';
import { postablePinBy, visible, visibleNote } from './visibility.ts';

export const NOTE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export type NoteContent = {
  body: string;
  status: 'published' | 'deleted';
};

export type NoteRow = typeof notes.$inferSelect;

export const NOTE_IMAGE_LIMIT = 4;

const noteImageIds = imageIds({
  max: NOTE_IMAGE_LIMIT,
  error: 'pin_images_exceed'
});

function withImageIds<Input extends { image_ids?: number[] }>({
  image_ids,
  ...input
}: Input) {
  return { ...input, imageIds: image_ids };
}

export const newNoteInput = z
  .object({ body: commentBody, image_ids: noteImageIds.optional() })
  .transform(withImageIds);

export const noteInput = z
  .object({
    body: commentBody.optional(),
    image_ids: noteImageIds.optional()
  })
  .transform(withImageIds);

function newestNoteOf(
  db: Database,
  { pinId, authorId }: { pinId: number | SQL; authorId: number }
): SQL<number> {
  return scalar(
    db
      .select({ id: max(notes.id).as('id') })
      .from(notes)
      .where(and(eq(notes.pinId, pinId), eq(notes.userId, authorId)))
  );
}

function byPinAuthor() {
  return and(
    eq(pins.id, notes.pinId),
    eq(pins.userId, notes.userId),
    eq(notes.status, 'published')
  );
}

export function pinAuthorNotesQuery(db: Database, pinIds: readonly number[]) {
  return db
    .select({ id: notes.id, pinId: notes.pinId })
    .from(notes)
    .innerJoin(pins, byPinAuthor())
    .where(inIds(pins.id, pinIds));
}

export async function pinAuthorNoteOf(
  db: Database,
  pinId: number
): Promise<number> {
  return first(await pinAuthorNotesQuery(db, [pinId])).id;
}

async function currentNoteImageIds(
  db: Database,
  note: NoteRow
): Promise<number[]> {
  if (note.currentRevisionId === null) {
    return [];
  }

  const rows = await db
    .select({ id: noteRevisionImages.imageId })
    .from(noteRevisionImages)
    .where(eq(noteRevisionImages.noteRevisionId, note.currentRevisionId))
    .orderBy(asc(noteRevisionImages.imageId));

  return rows.map((row) => row.id);
}

export function notesOn(pinIds: SQLWrapper): SQL | undefined {
  return and(inArray(notes.pinId, pinIds), visibleNote());
}

export function noteIdsOn(db: Database, scope: SQL | undefined) {
  return db.select({ id: notes.id }).from(notes).where(scope);
}

export function notesOnQuery(db: Database, scope: SQL | undefined) {
  return db
    .select({
      id: notes.id,
      pinId: notes.pinId,
      authorId: notes.userId,
      revisionId: notes.currentRevisionId,
      body: notes.body,
      createdAt: notes.createdAt,
      updatedAt: notes.updatedAt
    })
    .from(notes)
    .where(scope)
    .orderBy(asc(notes.createdAt), asc(notes.id));
}

export function noteAuthorIdsOn(db: Database, scope: SQL | undefined) {
  return db.select({ id: notes.userId }).from(notes).where(scope);
}

export function noteImagesOnQuery(db: Database, scope: SQL | undefined) {
  return db
    .select({
      revisionId: noteRevisionImages.noteRevisionId,
      id: images.id,
      url: images.url
    })
    .from(noteRevisionImages)
    .innerJoin(images, eq(images.id, noteRevisionImages.imageId))
    .where(
      inArray(
        noteRevisionImages.noteRevisionId,
        db.select({ id: notes.currentRevisionId }).from(notes).where(scope)
      )
    )
    .orderBy(asc(images.id));
}

function noteRevisionImagesStatements(
  db: Database,
  {
    noteId,
    imageIds,
    now
  }: { noteId: number | SQL; imageIds: readonly number[]; now: string }
) {
  const revisionId = scalar(
    db
      .select({ id: max(noteRevisions.id).as('id') })
      .from(noteRevisions)
      .where(eq(noteRevisions.noteId, noteId))
  );

  return [
    ...(imageIds.length === 0
      ? []
      : [
          db.insert(noteRevisionImages).values(
            imageIds.map((imageId) => ({
              noteRevisionId: revisionId,
              imageId,
              createdAt: now,
              updatedAt: now
            }))
          )
        ]),
    db
      .update(notes)
      .set({ currentRevisionId: revisionId })
      .where(eq(notes.id, noteId))
  ] as const;
}

export function newNoteStatements(
  db: Database,
  {
    pinId,
    authorId,
    body,
    imageIds,
    now
  }: {
    pinId: number | SQL;
    authorId: number;
    body: string;
    imageIds: readonly number[];
    now: string;
  }
) {
  const content: NoteContent = { body, status: 'published' };
  const noteId = newestNoteOf(db, { pinId, authorId });
  const postablePinId = scalar(
    db
      .select({ id: pins.id })
      .from(pins)
      .where(and(eq(pins.id, pinId), postablePinBy(authorId)))
  );

  return [
    db.insert(notes).values({
      ...content,
      pinId: postablePinId,
      userId: authorId,
      createdAt: now,
      updatedAt: now
    }),
    db.insert(noteRevisions).values({
      ...content,
      noteId,
      userId: authorId,
      createdAt: now,
      updatedAt: now
    }),
    ...noteRevisionImagesStatements(db, { noteId, imageIds, now })
  ] as const;
}

function noteRevisionStatements(
  db: Database,
  {
    noteId,
    revisionParent,
    editorId,
    content,
    imageIds,
    now
  }: {
    noteId: number;
    revisionParent: number | SQL;
    editorId: number;
    content: NoteContent;
    imageIds: readonly number[];
    now: string;
  }
) {
  return [
    db
      .update(notes)
      .set({ ...content, updatedAt: now })
      .where(eq(notes.id, noteId)),
    db.insert(noteRevisions).values({
      ...content,
      noteId: revisionParent,
      userId: editorId,
      createdAt: now,
      updatedAt: now
    }),
    ...noteRevisionImagesStatements(db, { noteId, imageIds, now })
  ] as const;
}

export function noteRevisionsDeletion(db: Database, noteIds: SQLWrapper) {
  return [
    db
      .delete(noteRevisionImages)
      .where(
        inArray(
          noteRevisionImages.noteRevisionId,
          db
            .select({ id: noteRevisions.id })
            .from(noteRevisions)
            .where(inArray(noteRevisions.noteId, noteIds))
        )
      ),
    db.delete(noteRevisions).where(inArray(noteRevisions.noteId, noteIds))
  ] as const;
}

export function notesDeletion(db: Database, noteIds: SQLWrapper) {
  return [
    ...noteRevisionsDeletion(db, noteIds),
    db.delete(notes).where(inArray(notes.id, noteIds))
  ] as const;
}

export function noteRevisionImagesOfImagesDeletion(
  db: Database,
  imageIds: SQLWrapper
) {
  return db
    .delete(noteRevisionImages)
    .where(inArray(noteRevisionImages.imageId, imageIds));
}

export function notesOnPins(db: Database, condition: SQL | undefined) {
  return db
    .select({ id: notes.id, createdAt: notes.createdAt, pin: pins })
    .from(notes)
    .innerJoin(pins, eq(pins.id, notes.pinId))
    .where(condition);
}

export function latestNoteOfAuthorOnPin(db: Database): SQL {
  const later = alias(notes, 'later');

  return notExists(
    db
      .select({ id: later.id })
      .from(later)
      .where(
        and(
          eq(later.pinId, notes.pinId),
          eq(later.userId, notes.userId),
          eq(later.status, 'published'),
          visible(later.id, 'Note'),
          or(
            gt(later.createdAt, notes.createdAt),
            and(eq(later.createdAt, notes.createdAt), gt(later.id, notes.id))
          )
        )
      )
  );
}

export function postedPinsPage(
  db: Database,
  authorId: number,
  cursor: FeedCursor | undefined,
  pinCondition: SQL | undefined
) {
  return db
    .select({ pin: pins, createdAt: notes.createdAt, id: notes.id })
    .from(notes)
    .innerJoin(pins, eq(pins.id, notes.pinId))
    .where(
      feedPage(
        cursor,
        notes.createdAt,
        notes.id,
        and(eq(notes.userId, authorId), visibleNote(), pinCondition)
      )
    )
    .orderBy(desc(notes.createdAt), desc(notes.id))
    .limit(FEED_PER_PAGE);
}

export async function createNote(
  db: Database,
  {
    pinId,
    authorId,
    body,
    imageIds
  }: {
    pinId: number;
    authorId: number;
    body: string;
    imageIds: readonly number[];
  }
): Promise<void> {
  const imageErrors = await unownedImageErrors(db, imageIds, authorId);

  if (imageErrors.length > 0) {
    throw ApiError.refused(imageErrors);
  }

  await db.batch(
    newNoteStatements(db, {
      pinId,
      authorId,
      body,
      imageIds,
      now: currentTimestamp()
    })
  );
}

function currentNoteContent(note: NoteRow): NoteContent {
  return {
    body: note.body,
    status: note.status === 'deleted' ? 'deleted' : 'published'
  };
}

export async function noteRevisionWrites(
  db: Database,
  note: NoteRow,
  {
    editorId,
    body,
    submittedImageIds,
    condition
  }: {
    editorId: number;
    body: string | undefined;
    submittedImageIds: readonly number[] | undefined;
    condition?: SQL;
  }
) {
  const carried = await currentNoteImageIds(db, note);
  const imageIds = submittedImageIds ?? carried;
  const current = currentNoteContent(note);
  const content: NoteContent = { ...current, body: body ?? current.body };

  if (content.body === current.body && sameIds(imageIds, carried)) {
    return [];
  }

  const imageErrors = await unownedImageErrors(
    db,
    submittedImageIds ?? [],
    editorId
  );

  if (imageErrors.length > 0) {
    throw ApiError.refused(imageErrors);
  }

  return noteRevisionStatements(db, {
    noteId: note.id,
    revisionParent: unrevisedRecord(db, notes, note, condition),
    editorId,
    content,
    imageIds,
    now: currentTimestamp()
  });
}

export async function noteStatusStatements(
  db: Database,
  revised: readonly NoteRow[],
  {
    editorId,
    status,
    condition
  }: { editorId: number; status: NoteContent['status']; condition?: SQL }
) {
  const revisionIds = revised.flatMap(({ currentRevisionId }) =>
    currentRevisionId === null ? [] : [currentRevisionId]
  );
  const revisionImages =
    revisionIds.length === 0
      ? []
      : await db
          .select({
            revisionId: noteRevisionImages.noteRevisionId,
            imageId: noteRevisionImages.imageId
          })
          .from(noteRevisionImages)
          .where(inIds(noteRevisionImages.noteRevisionId, revisionIds))
          .orderBy(asc(noteRevisionImages.imageId));
  const imagesByRevision = Map.groupBy(
    revisionImages,
    ({ revisionId }) => revisionId
  );
  const now = currentTimestamp();

  return revised.flatMap((note) =>
    noteRevisionStatements(db, {
      noteId: note.id,
      revisionParent: unrevisedRecord(db, notes, note, condition),
      editorId,
      content: { ...currentNoteContent(note), status },
      imageIds: (
        (note.currentRevisionId === null
          ? undefined
          : imagesByRevision.get(note.currentRevisionId)) ?? []
      ).map(({ imageId }) => imageId),
      now
    })
  );
}
