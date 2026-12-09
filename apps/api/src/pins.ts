import type {
  GuestNote,
  GuestNoteWithPin,
  GuestPin,
  GuestPinComment,
  Image,
  MapRef,
  Note,
  NoteWithPin,
  Pin,
  PinRef
} from '@qoodish/api-contract';
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  lt,
  max,
  ne,
  notExists,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql
} from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import {
  type CommentRow,
  type CommentsOptions,
  commentBody,
  commentsOn,
  commentsQuery,
  guestComment,
  viewerComment
} from './comments.ts';
import {
  chunks,
  currentTimestamp,
  type Database,
  idList,
  inIds,
  reviseUntilCurrent,
  scalar,
  uniqueIds,
  unrevisedRecord
} from './db/client.ts';
import {
  comments,
  images,
  maps,
  noteRevisions,
  notes,
  pinProperties,
  pinPropertyOptions,
  pinRevisionImages,
  pinRevisionPropertyOptions,
  pinRevisions,
  pins,
  users
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';
import { image, sameIds, unownedImageErrors } from './images.ts';
import {
  createNote,
  currentNoteImageIds,
  NOTE_IMAGE_LIMIT,
  type NoteRow,
  newNoteStatements,
  noteAuthorIdsOn,
  noteDiscardStatements,
  noteIdsOn,
  noteImagesOnQuery,
  noteRevisionStatements,
  noteRevisionWrites,
  notesOn,
  notesOnQuery,
  publishedNoteOf,
  publishedNotesCount
} from './notes.ts';
import { first } from './routing.ts';
import { relation, type UserRow, userColumns, userSummary } from './users.ts';
import { coordinate, id, imageIds, text } from './validation.ts';
import {
  isShownTo,
  postablePinBy,
  referenceablePin,
  shownTo,
  type Viewer,
  visibleNote
} from './visibility.ts';
import { type Likes, likesByVotable, likesQuery } from './votes.ts';

export type PinRow = typeof pins.$inferSelect;

export function referenceablePinQuery(
  db: Database,
  viewer: Viewer,
  pinId: number
) {
  return db
    .select()
    .from(pins)
    .where(and(referenceablePin(viewer), eq(pins.id, pinId)));
}

export async function referenceablePinOf(
  db: Database,
  viewer: Viewer,
  pinId: number
): Promise<PinRow> {
  return first(await referenceablePinQuery(db, viewer, pinId));
}

export function editablePin(viewer: Viewer): SQL | undefined {
  return and(referenceablePin(viewer), postablePinBy(viewer.id));
}

function onMapOf(db: Database, userId: number): SQL {
  return inArray(
    pins.mapId,
    db.select({ id: maps.id }).from(maps).where(eq(maps.userId, userId))
  );
}

export function deletablePin(db: Database, viewer: Viewer): SQL | undefined {
  return and(
    referenceablePin(viewer),
    or(
      onMapOf(db, viewer.id),
      eq(pins.userId, viewer.id),
      exists(
        db
          .select({ id: notes.id })
          .from(notes)
          .where(
            and(
              eq(notes.pinId, pins.id),
              eq(notes.userId, viewer.id),
              eq(notes.status, 'published'),
              visibleNote()
            )
          )
      )
    )
  );
}

function clearOfOthersNotes(db: Database, viewer: Viewer): SQL | undefined {
  return or(
    onMapOf(db, viewer.id),
    notExists(
      db
        .select({ id: notes.id })
        .from(notes)
        .where(
          and(
            eq(notes.pinId, pins.id),
            eq(notes.status, 'published'),
            ne(notes.userId, viewer.id)
          )
        )
    )
  );
}

export function discardablePin(db: Database, viewer: Viewer): SQL | undefined {
  return and(deletablePin(db, viewer), clearOfOthersNotes(db, viewer));
}

export async function editablePinOf(
  db: Database,
  viewer: Viewer,
  pinId: number
): Promise<PinRow> {
  return first(
    await db
      .select()
      .from(pins)
      .where(and(editablePin(viewer), eq(pins.id, pinId)))
  );
}

export async function ownNoteOnPin(
  db: Database,
  authorId: number,
  { pinId, noteId }: { pinId: number; noteId?: number },
  noteCondition?: SQL
): Promise<{ pin: PinRow; note: NoteRow }> {
  const { pin, note } = first(
    await db
      .select({ pin: pins, note: notes })
      .from(notes)
      .innerJoin(pins, eq(pins.id, notes.pinId))
      .where(
        and(
          eq(pins.id, pinId),
          eq(pins.status, 'published'),
          eq(notes.userId, authorId),
          eq(notes.status, 'published'),
          noteId === undefined ? undefined : eq(notes.id, noteId),
          noteCondition
        )
      )
  );

  return { pin, note };
}

type NoteParts = {
  id: number;
  author: UserRow;
  body: string;
  images: Image[];
  likes: Likes;
  comments: CommentRow[];
  createdAt: string;
  updatedAt: string;
};

export type PinParts = {
  row: PinRow;
  author: UserRow;
  map: MapRef;
  comment: string;
  images: Image[];
  propertyOptionIds: number[];
  likes: Likes;
  comments: CommentRow[];
  notes: NoteParts[];
  editable: boolean;
  deletable: boolean;
};

export async function loadPins(
  db: Database,
  rows: readonly PinRow[],
  options: CommentsOptions & {
    editable?: SQL;
    deletable?: SQL;
    noteIds?: readonly number[];
  }
): Promise<PinParts[]> {
  if (rows.length === 0) {
    return [];
  }

  const pinIds = idList(rows.map((row) => row.id));
  const noteScope = and(
    notesOn(pinIds),
    options.noteIds && inIds(notes.id, options.noteIds)
  );
  const revisionIds = uniqueIds(rows.map((row) => row.currentRevisionId));

  const [
    authors,
    mapRefs,
    propertyOptions,
    noteRows,
    noteImages,
    likes,
    comments,
    editablePins,
    deletablePins
  ] = await db.batch([
    db
      .select(userColumns)
      .from(users)
      .leftJoin(images, eq(images.id, users.imageId))
      .where(
        or(
          inIds(users.id, uniqueIds(rows.map((row) => row.userId))),
          inArray(users.id, noteAuthorIdsOn(db, noteScope))
        )
      ),
    db
      .select({ id: maps.id, name: maps.name, private: maps.private })
      .from(maps)
      .where(inIds(maps.id, uniqueIds(rows.map((row) => row.mapId)))),
    db
      .select({
        revisionId: pinRevisionPropertyOptions.pinRevisionId,
        optionId: pinRevisionPropertyOptions.pinPropertyOptionId
      })
      .from(pinRevisionPropertyOptions)
      .where(inIds(pinRevisionPropertyOptions.pinRevisionId, revisionIds))
      .orderBy(asc(pinRevisionPropertyOptions.pinPropertyOptionId)),
    notesOnQuery(db, noteScope),
    noteImagesOnQuery(db, noteScope),
    likesQuery(db, 'Post', noteIdsOn(db, noteScope), options.viewerId),
    commentsQuery(db, commentsOn('Post', noteIdsOn(db, noteScope)), options),
    db
      .select({ id: pins.id })
      .from(pins)
      .where(and(inArray(pins.id, pinIds), options.editable ?? sql`false`)),
    db
      .select({ id: pins.id })
      .from(pins)
      .where(and(inArray(pins.id, pinIds), options.deletable ?? sql`false`))
  ]);

  const authorsById = new Map<number, UserRow>(
    authors.map((author) => [author.id, author])
  );
  const mapsById = new Map(mapRefs.map((map) => [map.id, map]));
  const optionsByRevision = Map.groupBy(
    propertyOptions,
    (row) => row.revisionId
  );
  const imagesByNoteRevision = Map.groupBy(noteImages, (row) => row.revisionId);
  const likesOf = likesByVotable(likes);
  const commentsByNote = Map.groupBy(comments, (row) => row.commentableId);
  const editableIds = new Set(editablePins.map((pin) => pin.id));
  const deletableIds = new Set(deletablePins.map((pin) => pin.id));
  const notesByPin = Map.groupBy(
    noteRows.flatMap((note): (NoteParts & { pinId: number })[] => {
      const noteAuthor = authorsById.get(note.authorId);

      return noteAuthor
        ? [
            {
              id: note.id,
              pinId: note.pinId,
              author: noteAuthor,
              body: note.body,
              images: (
                (note.revisionId === null
                  ? undefined
                  : imagesByNoteRevision.get(note.revisionId)) ?? []
              ).map((noteImage) => image(noteImage.id, noteImage.url)),
              likes: likesOf(note.id),
              comments: commentsByNote.get(note.id) ?? [],
              createdAt: note.createdAt,
              updatedAt: note.updatedAt
            }
          ]
        : [];
    }),
    (note) => note.pinId
  );

  return rows.flatMap((row) => {
    const author = authorsById.get(row.userId);
    const map = mapsById.get(row.mapId);

    if (!author || !map) {
      return [];
    }

    const revision = row.currentRevisionId;
    const pinNotes = notesByPin.get(row.id) ?? [];
    const authorNote = pinNotes.find((note) => note.author.id === row.userId);

    return [
      {
        row,
        author,
        map: { id: map.id, name: map.name, private: map.private as boolean },
        comment: authorNote?.body ?? '',
        images: authorNote?.images ?? [],
        propertyOptionIds: (
          (revision === null ? undefined : optionsByRevision.get(revision)) ??
          []
        ).map((option) => option.optionId),
        likes: authorNote?.likes ?? { likes: 0, liked: false },
        comments: authorNote?.comments ?? [],
        notes: pinNotes,
        editable: editableIds.has(row.id),
        deletable: deletableIds.has(row.id)
      }
    ];
  });
}

export async function guestPins(
  db: Database,
  rows: readonly PinRow[],
  noteIds?: readonly number[]
): Promise<GuestPin[]> {
  const parts = await loadPins(db, rows, { visibleOnly: true, noteIds });

  return parts.map(({ row, author, map, ...pin }) => ({
    id: row.id,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    author: userSummary(author),
    comment: pin.comment,
    comments: pin.comments.map(
      (comment): GuestPinComment => ({
        ...guestComment(comment),
        pin_id: row.id
      })
    ),
    images: pin.images,
    property_option_ids: pin.propertyOptionIds,
    map,
    likes_count: pin.likes.likes,
    posts: pin.notes.map(
      (note): GuestNote => ({
        id: note.id,
        author: userSummary(note.author),
        body: note.body,
        images: note.images,
        comments: note.comments.map((comment) => ({
          ...guestComment(comment),
          pin_id: row.id
        })),
        likes_count: note.likes.likes,
        created_at: note.createdAt,
        updated_at: note.updatedAt
      })
    ),
    created_at: row.createdAt,
    updated_at: row.updatedAt
  }));
}

export async function viewerPins(
  db: Database,
  viewer: Viewer,
  rows: readonly PinRow[],
  noteIds?: readonly number[]
): Promise<Pin[]> {
  const parts = await loadPins(db, rows, {
    visibleOnly: true,
    condition: shownTo(viewer, comments.userId),
    viewerId: viewer.id,
    editable: editablePin(viewer),
    deletable: discardablePin(db, viewer),
    noteIds
  });

  return parts.map(({ row, author, map, ...pin }) => ({
    id: row.id,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    author: { ...userSummary(author), ...relation(viewer, author.id) },
    comment: pin.comment,
    comments: pin.comments.map((comment) => ({
      ...viewerComment(comment),
      pin_id: row.id
    })),
    images: pin.images,
    property_option_ids: pin.propertyOptionIds,
    map,
    editable: pin.editable,
    deletable: pin.deletable,
    liked: pin.likes.liked,
    likes_count: pin.likes.likes,
    posts: pin.notes
      .filter(
        (note) =>
          noteIds !== undefined ||
          note.author.id === row.userId ||
          isShownTo(viewer, note.author.id)
      )
      .map(
        (note): Note => ({
          id: note.id,
          author: {
            ...userSummary(note.author),
            ...relation(viewer, note.author.id)
          },
          body: note.body,
          images: note.images,
          comments: note.comments.map((comment) => ({
            ...viewerComment(comment),
            pin_id: row.id
          })),
          editable: note.author.id === viewer.id,
          liked: note.likes.liked,
          likes_count: note.likes.likes,
          created_at: note.createdAt,
          updated_at: note.updatedAt
        })
      ),
    created_at: row.createdAt,
    updated_at: row.updatedAt
  }));
}

type NoteOnPinRow = { id: number; pin: PinRow };

function pinRef(pin: Pin | GuestPin): PinRef {
  return {
    id: pin.id,
    name: pin.name,
    latitude: pin.latitude,
    longitude: pin.longitude,
    property_option_ids: pin.property_option_ids,
    map: pin.map
  };
}

function withPins<P extends Pin | GuestPin>(
  rows: readonly NoteOnPinRow[],
  loaded: readonly P[]
): (P['posts'][number] & { pin: PinRef })[] {
  const pinsById = new Map(loaded.map((pin) => [pin.id, pin]));

  return rows.flatMap((row) => {
    const pin = pinsById.get(row.pin.id);
    const note = pin?.posts.find(({ id }) => id === row.id);

    return pin && note ? [{ ...note, pin: pinRef(pin) }] : [];
  });
}

function distinctPins(rows: readonly NoteOnPinRow[]): PinRow[] {
  return [...new Map(rows.map(({ pin }) => [pin.id, pin])).values()];
}

export async function viewerNotesWithPins(
  db: Database,
  viewer: Viewer,
  rows: readonly NoteOnPinRow[]
): Promise<NoteWithPin[]> {
  return withPins(
    rows,
    await viewerPins(
      db,
      viewer,
      distinctPins(rows),
      rows.map(({ id }) => id)
    )
  );
}

export async function guestNotesWithPins(
  db: Database,
  rows: readonly NoteOnPinRow[]
): Promise<GuestNoteWithPin[]> {
  return withPins(
    rows,
    await guestPins(
      db,
      distinctPins(rows),
      rows.map(({ id }) => id)
    )
  );
}

const PIN_NAME_LIMIT = 100;
const OPTIONS_PER_INSERT = 20;

type PinContent = {
  name: string;
  comment: string;
  latitude: number;
  longitude: number;
  status: 'published' | 'deleted';
};

type PinChoices = {
  imageIds: number[];
  propertyOptionIds: number[];
};

const pinName = text({
  required: 'pin_name_required',
  max: { length: PIN_NAME_LIMIT, error: 'pin_name_exceed' }
});

const pinCoordinate = coordinate('pin_location_required');

const pinChoices = {
  image_ids: imageIds({
    max: NOTE_IMAGE_LIMIT,
    error: 'pin_images_exceed'
  }).optional(),
  property_option_ids: z
    .array(id)
    .transform((ids) => uniqueIds(ids))
    .optional()
};

function withChoices<
  Changes extends { image_ids?: number[]; property_option_ids?: number[] }
>({ image_ids, property_option_ids, ...changes }: Changes) {
  return {
    ...changes,
    imageIds: image_ids,
    propertyOptionIds: property_option_ids
  };
}

export const newPinInput = z
  .object({
    comment: commentBody,
    name: pinName,
    latitude: pinCoordinate,
    longitude: pinCoordinate,
    ...pinChoices
  })
  .transform(withChoices);

export const pinInput = z
  .object({
    comment: commentBody.optional(),
    name: pinName.optional(),
    latitude: pinCoordinate.optional(),
    longitude: pinCoordinate.optional(),
    ...pinChoices
  })
  .transform(withChoices);

export const sharedPinInput = z
  .object({
    name: pinName.optional(),
    latitude: pinCoordinate.optional(),
    longitude: pinCoordinate.optional(),
    property_option_ids: pinChoices.property_option_ids
  })
  .transform(withChoices);

export const pinPropertyOptionsInput = z
  .object({ property_option_ids: pinChoices.property_option_ids.unwrap() })
  .transform(withChoices);

async function propertyOptionErrors(
  db: Database,
  { optionIds, mapId }: { optionIds: readonly number[]; mapId: number }
): Promise<MessageKey[]> {
  if (optionIds.length === 0) {
    return [];
  }

  const rows = await db
    .select({
      status: pinPropertyOptions.status,
      propertyId: pinProperties.id,
      propertyStatus: pinProperties.status,
      mapId: pinProperties.mapId,
      multiple: pinProperties.multiple
    })
    .from(pinPropertyOptions)
    .innerJoin(
      pinProperties,
      eq(pinProperties.id, pinPropertyOptions.pinPropertyId)
    )
    .where(inIds(pinPropertyOptions.id, optionIds));

  if (rows.length !== optionIds.length) {
    throw new ApiError('NotFound');
  }

  const singleChoices = rows
    .filter((row) => !row.multiple)
    .map((row) => row.propertyId);
  const usable =
    rows.every(
      (row) =>
        row.status === 'published' &&
        row.propertyStatus === 'published' &&
        row.mapId === mapId
    ) && new Set(singleChoices).size === singleChoices.length;

  return usable ? [] : ['pin_property_options_invalid'];
}

async function assertChoicesUsable(
  db: Database,
  {
    choices,
    editorId,
    mapId
  }: {
    choices: Partial<PinChoices>;
    editorId: number;
    mapId: number;
  }
): Promise<void> {
  const [imageErrors, optionErrors] = await Promise.all([
    unownedImageErrors(db, choices.imageIds ?? [], editorId),
    propertyOptionErrors(db, {
      optionIds: choices.propertyOptionIds ?? [],
      mapId
    })
  ]);
  const errors = [...imageErrors, ...optionErrors];

  if (errors.length > 0) {
    throw ApiError.invalid(errors);
  }
}

function newestPinOf(db: Database, userId: number): SQL<number> {
  return scalar(
    db
      .select({ id: max(pins.id).as('id') })
      .from(pins)
      .where(eq(pins.userId, userId))
  );
}

function pinRevisionStatements(
  db: Database,
  {
    pinId,
    revisionParent = pinId,
    editorId,
    content,
    choices,
    now
  }: {
    pinId: number | SQL;
    revisionParent?: number | SQL;
    editorId: number;
    content: PinContent;
    choices: PinChoices;
    now: string;
  }
) {
  const revisionId = scalar(
    db
      .select({ id: max(pinRevisions.id).as('id') })
      .from(pinRevisions)
      .where(eq(pinRevisions.pinId, pinId))
  );

  return [
    db.insert(pinRevisions).values({
      ...content,
      pinId: revisionParent,
      userId: editorId,
      createdAt: now,
      updatedAt: now
    }),
    ...(choices.imageIds.length === 0
      ? []
      : [
          db.insert(pinRevisionImages).values(
            choices.imageIds.map((imageId) => ({
              pinRevisionId: revisionId,
              imageId,
              createdAt: now,
              updatedAt: now
            }))
          )
        ]),
    ...chunks(choices.propertyOptionIds, OPTIONS_PER_INSERT).map((optionIds) =>
      db.insert(pinRevisionPropertyOptions).values(
        optionIds.map((pinPropertyOptionId) => ({
          pinRevisionId: revisionId,
          pinPropertyOptionId,
          createdAt: now,
          updatedAt: now
        }))
      )
    ),
    db
      .update(pins)
      .set({ currentRevisionId: revisionId })
      .where(eq(pins.id, pinId))
  ] as const;
}

export async function createPin(
  db: Database,
  {
    mapId,
    userId,
    changes
  }: { mapId: number; userId: number; changes: z.output<typeof newPinInput> }
): Promise<PinRow> {
  const choices: PinChoices = {
    imageIds: changes.imageIds ?? [],
    propertyOptionIds: changes.propertyOptionIds ?? []
  };
  const content: PinContent = {
    name: changes.name,
    comment: changes.comment,
    latitude: changes.latitude,
    longitude: changes.longitude,
    status: 'published'
  };

  await assertChoicesUsable(db, { choices, editorId: userId, mapId });

  const now = currentTimestamp();
  const pinId = newestPinOf(db, userId);
  const results = await db.batch([
    db
      .insert(pins)
      .values({ ...content, mapId, userId, createdAt: now, updatedAt: now }),
    ...pinRevisionStatements(db, {
      pinId,
      editorId: userId,
      content,
      choices,
      now
    }),
    ...newNoteStatements(db, {
      pinId,
      authorId: userId,
      body: content.comment,
      imageIds: choices.imageIds,
      now
    }),
    db.select().from(pins).where(eq(pins.id, pinId))
  ]);

  return first(results[results.length - 1] as PinRow[]);
}

async function currentPinChoices(
  db: Database,
  pin: PinRow
): Promise<PinChoices> {
  if (pin.currentRevisionId === null) {
    return { imageIds: [], propertyOptionIds: [] };
  }

  const [imageRows, optionRows] = await db.batch([
    db
      .select({ id: pinRevisionImages.imageId })
      .from(pinRevisionImages)
      .where(eq(pinRevisionImages.pinRevisionId, pin.currentRevisionId))
      .orderBy(asc(pinRevisionImages.imageId)),
    db
      .select({ id: pinRevisionPropertyOptions.pinPropertyOptionId })
      .from(pinRevisionPropertyOptions)
      .where(
        eq(pinRevisionPropertyOptions.pinRevisionId, pin.currentRevisionId)
      )
      .orderBy(asc(pinRevisionPropertyOptions.pinPropertyOptionId))
  ]);

  return {
    imageIds: imageRows.map((row) => row.id),
    propertyOptionIds: optionRows.map((row) => row.id)
  };
}

function currentPinContent(pin: PinRow): PinContent {
  return {
    name: pin.name,
    comment: pin.comment,
    latitude: pin.latitude,
    longitude: pin.longitude,
    status: pin.status === 'deleted' ? 'deleted' : 'published'
  };
}

const PIN_REVISION_PARENTS = [
  pinRevisions.pinId,
  noteRevisions.noteId,
  notes.pinId
];

async function pinPostableBy(
  db: Database,
  pinId: number,
  userId: number
): Promise<boolean> {
  return (
    (await db.$count(pins, and(eq(pins.id, pinId), postablePinBy(userId)))) > 0
  );
}

async function pinRevisionWrites(
  db: Database,
  pin: PinRow,
  {
    editorId,
    content: requested,
    submitted,
    mirrorsNote,
    authorNoteId,
    createsNote = false,
    pinCondition
  }: {
    editorId: number;
    content: PinContent;
    submitted: Partial<PinChoices>;
    mirrorsNote: boolean;
    authorNoteId?: number;
    createsNote?: boolean;
    pinCondition?: SQL;
  }
): Promise<BatchItem<'sqlite'>[]> {
  const current = currentPinContent(pin);
  const [carried, authorNote] = await Promise.all([
    currentPinChoices(db, pin),
    mirrorsNote
      ? publishedNoteOf(db, { pinId: pin.id, authorId: pin.userId })
      : undefined
  ]);

  if (authorNoteId !== undefined && authorNote?.id !== authorNoteId) {
    throw new ApiError('NotFound');
  }

  if (createsNote && authorNote) {
    throw ApiError.invalid(['duplicate_post']);
  }

  const noteCreated =
    mirrorsNote &&
    authorNoteId === undefined &&
    authorNote === undefined &&
    requested.status === 'published' &&
    requested.comment !== '' &&
    (await pinPostableBy(db, pin.id, pin.userId));
  if (createsNote && !noteCreated) {
    throw new ApiError('NotFound');
  }

  const mirrorless = mirrorsNote && authorNote === undefined && !noteCreated;
  const content: PinContent = mirrorless
    ? { ...requested, comment: current.comment }
    : requested;

  const choices: PinChoices = {
    imageIds: mirrorless
      ? carried.imageIds
      : (submitted.imageIds ?? carried.imageIds),
    propertyOptionIds: submitted.propertyOptionIds ?? carried.propertyOptionIds
  };
  const changed = (Object.keys(content) as (keyof PinContent)[]).some(
    (key) => content[key] !== current[key]
  );
  const noteRevised =
    authorNote !== undefined &&
    (content.comment !== current.comment ||
      content.status !== current.status ||
      !sameIds(choices.imageIds, carried.imageIds));

  if (
    !changed &&
    !noteRevised &&
    !noteCreated &&
    sameIds(choices.imageIds, carried.imageIds) &&
    sameIds(choices.propertyOptionIds, carried.propertyOptionIds)
  ) {
    return [];
  }

  await assertChoicesUsable(db, {
    choices: submitted,
    editorId,
    mapId: pin.mapId
  });

  const now = currentTimestamp();

  return [
    db
      .update(pins)
      .set({ ...content, updatedAt: now })
      .where(eq(pins.id, pin.id)),
    ...pinRevisionStatements(db, {
      pinId: pin.id,
      revisionParent: unrevisedRecord(
        db,
        pins,
        pin,
        and(mirrorsNote ? eq(pins.userId, pin.userId) : undefined, pinCondition)
      ),
      editorId,
      content,
      choices,
      now
    }),
    ...(authorNote && noteRevised
      ? noteRevisionStatements(db, {
          noteId: authorNote.id,
          revisionParent: unrevisedRecord(db, notes, authorNote),
          editorId: pin.userId,
          content: { body: content.comment, status: content.status },
          imageIds: choices.imageIds,
          now
        })
      : []),
    ...(noteCreated
      ? newNoteStatements(db, {
          pinId: pin.id,
          authorId: pin.userId,
          body: content.comment,
          imageIds: choices.imageIds,
          now
        })
      : [])
  ];
}

async function runBatch(
  db: Database,
  statements: readonly BatchItem<'sqlite'>[]
): Promise<void> {
  const [head, ...rest] = statements;

  if (head) {
    await db.batch([head, ...rest]);
  }
}

function pinEditWrites(
  db: Database,
  pin: PinRow,
  {
    editorId,
    changes,
    authorNoteId
  }: {
    editorId: number;
    changes: z.output<typeof pinInput>;
    authorNoteId?: number;
  }
): Promise<BatchItem<'sqlite'>[]> {
  const current = currentPinContent(pin);

  return pinRevisionWrites(db, pin, {
    editorId,
    content: {
      ...current,
      name: changes.name ?? current.name,
      comment: changes.comment ?? current.comment,
      latitude: changes.latitude ?? current.latitude,
      longitude: changes.longitude ?? current.longitude
    },
    submitted: {
      imageIds: changes.imageIds,
      propertyOptionIds: changes.propertyOptionIds
    },
    mirrorsNote: true,
    authorNoteId
  });
}

export function revisePin(
  db: Database,
  read: () => Promise<PinRow>,
  {
    editorId,
    changes,
    authorNoteId
  }: {
    editorId: number;
    changes: z.output<typeof pinInput>;
    authorNoteId?: number;
  }
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    await runBatch(
      db,
      await pinEditWrites(db, await read(), { editorId, changes, authorNoteId })
    );
  });
}

export function reviseSharedPin(
  db: Database,
  read: () => Promise<PinRow>,
  {
    editorId,
    changes
  }: { editorId: number; changes: z.output<typeof sharedPinInput> }
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const pin = await read();
    const current = currentPinContent(pin);

    await runBatch(
      db,
      await pinRevisionWrites(db, pin, {
        editorId,
        content: {
          ...current,
          name: changes.name ?? current.name,
          latitude: changes.latitude ?? current.latitude,
          longitude: changes.longitude ?? current.longitude
        },
        submitted: { propertyOptionIds: changes.propertyOptionIds },
        mirrorsNote: false,
        pinCondition: postablePinBy(editorId)
      })
    );
  });
}

export function reviseNoteOnPin(
  db: Database,
  read: () => Promise<{ pin: PinRow; note: NoteRow }>,
  {
    editorId,
    body,
    imageIds
  }: {
    editorId: number;
    body: string | undefined;
    imageIds: readonly number[] | undefined;
  }
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const { pin, note } = await read();

    await runBatch(
      db,
      note.userId === pin.userId
        ? await pinEditWrites(db, pin, {
            editorId,
            changes: {
              comment: body,
              imageIds: imageIds && [...imageIds],
              propertyOptionIds: undefined
            },
            authorNoteId: note.id
          })
        : await noteRevisionWrites(db, note, {
            editorId,
            body,
            submittedImageIds: imageIds,
            condition: notExists(
              db
                .select({ id: pins.id })
                .from(pins)
                .where(and(eq(pins.id, pin.id), eq(pins.userId, note.userId)))
            )
          })
    );
  });
}

export function writeNoteOnPin(
  db: Database,
  read: () => Promise<PinRow>,
  {
    authorId,
    body,
    imageIds
  }: { authorId: number; body: string; imageIds: readonly number[] }
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const pin = await read();

    if (pin.userId !== authorId) {
      return createNote(db, { pinId: pin.id, authorId, body, imageIds });
    }

    await runBatch(
      db,
      await pinRevisionWrites(db, pin, {
        editorId: authorId,
        content: { ...currentPinContent(pin), comment: body },
        submitted: { imageIds: [...imageIds] },
        mirrorsNote: true,
        createsNote: true
      })
    );
  });
}

export function withdrawNote(
  db: Database,
  { pin, note }: { pin: PinRow; note: NoteRow },
  { deletesEmptyPin = false }: { deletesEmptyPin?: boolean } = {}
): Promise<void> {
  const others = alias(notes, 'others');
  const otherNotes = db
    .select({ id: others.id })
    .from(others)
    .where(
      and(
        eq(others.pinId, pin.id),
        eq(others.status, 'published'),
        ne(others.id, note.id)
      )
    );

  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const current = await ownNoteOnPin(db, note.userId, {
      pinId: pin.id,
      noteId: note.id
    });
    const deletesPin =
      deletesEmptyPin && (await publishedNotesCount(db, pin.id)) === 1;
    const pinContent = currentPinContent(current.pin);
    const sameOwner = exists(
      db
        .select({ id: pins.id })
        .from(pins)
        .where(and(eq(pins.id, pin.id), eq(pins.userId, current.pin.userId)))
    );

    await runBatch(db, [
      ...(await noteDiscardStatements(db, [current.note], {
        editorId: note.userId,
        condition: and(
          sameOwner,
          deletesEmptyPin
            ? deletesPin
              ? notExists(otherNotes)
              : exists(otherNotes)
            : undefined
        ) as SQL
      })),
      ...(deletesPin
        ? await pinRevisionWrites(db, current.pin, {
            editorId: note.userId,
            content: { ...pinContent, status: 'deleted' },
            submitted: {},
            mirrorsNote: false
          })
        : current.pin.userId === note.userId
          ? await pinRevisionWrites(db, current.pin, {
              editorId: note.userId,
              content: { ...pinContent, comment: '' },
              submitted: { imageIds: [] },
              mirrorsNote: false
            })
          : [])
    ]);
  });
}

export function discardPin(
  db: Database,
  viewer: Viewer,
  pinId: number
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const pin = first(
      await db
        .select()
        .from(pins)
        .where(and(deletablePin(db, viewer), eq(pins.id, pinId)))
    );
    const [published, discardable] = await db.batch([
      db
        .select()
        .from(notes)
        .where(and(eq(notes.pinId, pin.id), eq(notes.status, 'published'))),
      db
        .select({ id: pins.id })
        .from(pins)
        .where(and(eq(pins.id, pin.id), clearOfOthersNotes(db, viewer)))
    ]);

    if (discardable.length === 0) {
      throw new ApiError('Conflict', undefined, ['pin_has_others_posts']);
    }

    const others = alias(notes, 'others');
    const noUnreadNotes = notExists(
      db
        .select({ id: others.id })
        .from(others)
        .where(
          and(
            eq(others.pinId, pin.id),
            eq(others.status, 'published'),
            notInArray(others.id, idList(published.map(({ id }) => id)))
          )
        )
    );

    await runBatch(db, [
      ...(await noteDiscardStatements(db, published, {
        editorId: viewer.id,
        condition: noUnreadNotes
      })),
      ...(await pinRevisionWrites(db, pin, {
        editorId: viewer.id,
        content: { ...currentPinContent(pin), status: 'deleted' },
        submitted: {},
        mirrorsNote: false,
        pinCondition: noUnreadNotes
      }))
    ]);
  });
}

function heldPinsCondition(db: Database, userId: number): SQL | undefined {
  return and(
    eq(pins.userId, userId),
    eq(pins.status, 'published'),
    notInArray(
      pins.mapId,
      db.select({ id: maps.id }).from(maps).where(eq(maps.userId, userId))
    )
  );
}

export async function handOverPinsOf(
  db: Database,
  userId: number
): Promise<void> {
  const heldPins = await db
    .select({ id: pins.id })
    .from(pins)
    .where(heldPinsCondition(db, userId));

  const earlier = alias(notes, 'earlier');

  for (const { id: pinId } of heldPins) {
    await reviseUntilCurrent(
      [...PIN_REVISION_PARENTS, pins.userId],
      async () => {
        const [pin] = await db
          .select()
          .from(pins)
          .where(and(eq(pins.id, pinId), heldPinsCondition(db, userId)));
        const [heir] = await db
          .select()
          .from(notes)
          .where(
            and(
              eq(notes.pinId, pinId),
              eq(notes.status, 'published'),
              ne(notes.userId, userId)
            )
          )
          .orderBy(asc(notes.createdAt), asc(notes.id))
          .limit(1);

        if (!pin || !heir) {
          return;
        }

        const heirId = scalar(
          db
            .select({ id: notes.userId })
            .from(notes)
            .where(
              and(
                eq(notes.id, heir.id),
                eq(notes.status, 'published'),
                sql`${notes.currentRevisionId} IS ${heir.currentRevisionId}`,
                notExists(
                  db
                    .select({ id: earlier.id })
                    .from(earlier)
                    .where(
                      and(
                        eq(earlier.pinId, pin.id),
                        eq(earlier.status, 'published'),
                        ne(earlier.userId, userId),
                        or(
                          lt(earlier.createdAt, heir.createdAt),
                          and(
                            eq(earlier.createdAt, heir.createdAt),
                            lt(earlier.id, heir.id)
                          )
                        )
                      )
                    )
                ),
                exists(
                  db
                    .select({ id: pins.id })
                    .from(pins)
                    .where(
                      and(
                        eq(pins.id, pin.id),
                        eq(pins.userId, userId),
                        sql`${pins.currentRevisionId} IS ${pin.currentRevisionId}`
                      )
                    )
                )
              )
            )
        );

        await runBatch(db, [
          db.update(pins).set({ userId: heirId }).where(eq(pins.id, pin.id)),
          ...(await pinRevisionWrites(db, pin, {
            editorId: heir.userId,
            content: { ...currentPinContent(pin), comment: heir.body },
            submitted: { imageIds: await currentNoteImageIds(db, heir) },
            mirrorsNote: false
          }))
        ]);
      }
    );
  }
}

export async function withdrawNotesOf(
  db: Database,
  userId: number
): Promise<void> {
  const rows = await db
    .select({ pin: pins, note: notes })
    .from(notes)
    .innerJoin(pins, eq(pins.id, notes.pinId))
    .where(
      and(
        eq(notes.userId, userId),
        eq(notes.status, 'published'),
        eq(pins.status, 'published'),
        notInArray(
          pins.mapId,
          db.select({ id: maps.id }).from(maps).where(eq(maps.userId, userId))
        )
      )
    );

  for (const row of rows) {
    await withdrawNote(db, row);
  }
}

export function pinRevisionsDeletion(db: Database, pinIds: SQLWrapper) {
  const revisionIds = db
    .select({ id: pinRevisions.id })
    .from(pinRevisions)
    .where(inArray(pinRevisions.pinId, pinIds));

  return [
    db
      .delete(pinRevisionImages)
      .where(inArray(pinRevisionImages.pinRevisionId, revisionIds)),
    db
      .delete(pinRevisionPropertyOptions)
      .where(inArray(pinRevisionPropertyOptions.pinRevisionId, revisionIds)),
    db.delete(pinRevisions).where(inArray(pinRevisions.pinId, pinIds))
  ] as const;
}

export function detachPinRevisionsFromUser(db: Database, userId: number) {
  return db
    .update(pinRevisions)
    .set({ userId: null })
    .where(eq(pinRevisions.userId, userId));
}

export function pinRevisionImagesOfImagesDeletion(
  db: Database,
  imageIds: SQLWrapper
) {
  return db
    .delete(pinRevisionImages)
    .where(inArray(pinRevisionImages.imageId, imageIds));
}

export function pinsDeletion(db: Database, pinIds: SQLWrapper) {
  return db.delete(pins).where(inArray(pins.id, pinIds));
}
