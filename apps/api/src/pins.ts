import type {
  GuestNote,
  GuestNoteWithPin,
  GuestPin,
  Image,
  MapPermission,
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
  not,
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
  pinRevisionPropertyOptions,
  pinRevisions,
  pins,
  users
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';
import { image, sameIds, unownedImageErrors } from './images.ts';
import { mapsPermitting } from './map-roles.ts';
import {
  createNote,
  NOTE_IMAGE_LIMIT,
  type NoteRow,
  newNoteStatements,
  noteAuthorIdsOn,
  noteIdsOn,
  noteImagesOnQuery,
  noteRevisionWrites,
  noteStatusStatements,
  notesOn,
  notesOnQuery
} from './notes.ts';
import { recordNoteDeletions } from './notifications.ts';
import { first } from './routing.ts';
import { relation, type UserRow, userColumns, userSummary } from './users.ts';
import { coordinate, id, imageIds, text } from './validation.ts';
import {
  isShownTo,
  notedPin,
  pinShownByNotes,
  postablePinBy,
  reachablePin,
  referenceablePin,
  shownTo,
  type Viewer,
  visible,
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

function answerableEditor(): SQL<number> {
  return sql<number>`coalesce(${pinRevisions.userId}, ${pins.userId})`;
}

export function answerablePinEditor(): SQL.Aliased<number> {
  return answerableEditor().as('answerable_editor_id');
}

export function editablePin(viewer: Viewer): SQL | undefined {
  return and(referenceablePin(viewer), postablePinBy(viewer.id));
}

function inMapPermitting(
  db: Database,
  viewer: Viewer,
  permission: MapPermission
): SQL {
  return inArray(
    pins.mapId,
    db
      .select({ id: maps.id })
      .from(maps)
      .where(mapsPermitting(viewer.id, permission))
  );
}

function onMapPermitting(
  db: Database,
  viewer: Viewer,
  permission: MapPermission
): SQL | undefined {
  return and(referenceablePin(viewer), inMapPermitting(db, viewer, permission));
}

function clearableOfNotes(db: Database, viewer: Viewer): SQL | undefined {
  return or(
    not(notedPin()),
    inMapPermitting(db, viewer, 'delete_pins_with_notes')
  );
}

export function deletablePin(db: Database, viewer: Viewer): SQL | undefined {
  return and(
    onMapPermitting(db, viewer, 'delete_pin'),
    clearableOfNotes(db, viewer)
  );
}

function othersNotesDeletable(db: Database, viewer: Viewer): SQL | undefined {
  return onMapPermitting(db, viewer, 'delete_others_notes');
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
  { pinId, noteId }: { pinId: number; noteId: number },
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
          eq(notes.id, noteId),
          noteCondition
        )
      )
  );

  return { pin, note };
}

export async function deletableNoteOnPin(
  db: Database,
  viewer: Viewer,
  { pinId, noteId }: { pinId: number; noteId: number }
): Promise<{ pin: PinRow; note: NoteRow }> {
  return first(
    await db
      .select({ pin: pins, note: notes })
      .from(notes)
      .innerJoin(pins, eq(pins.id, notes.pinId))
      .where(
        and(
          eq(pins.id, pinId),
          eq(pins.status, 'published'),
          eq(notes.id, noteId),
          visibleNote(),
          or(eq(notes.userId, viewer.id), othersNotesDeletable(db, viewer))
        )
      )
  );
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
  propertyOptionIds: number[];
  notes: NoteParts[];
  editable: boolean;
  deletable: boolean;
  reportable: boolean;
  othersNotesDeletable: boolean;
  noted: boolean;
};

export async function loadPins(
  db: Database,
  rows: readonly PinRow[],
  options: CommentsOptions & {
    editable?: SQL;
    deletable?: SQL;
    reportable?: SQL;
    othersNotesDeletable?: SQL;
    noted?: SQL;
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
    deletablePins,
    reportablePins,
    othersNotesDeletablePins,
    notedPins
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
    likesQuery(db, 'Note', noteIdsOn(db, noteScope), options.viewerId),
    commentsQuery(db, commentsOn('Note', noteIdsOn(db, noteScope)), options),
    db
      .select({ id: pins.id })
      .from(pins)
      .where(and(inArray(pins.id, pinIds), options.editable ?? sql`false`)),
    db
      .select({ id: pins.id })
      .from(pins)
      .where(and(inArray(pins.id, pinIds), options.deletable ?? sql`false`)),
    db
      .select({ id: pins.id })
      .from(pins)
      .leftJoin(pinRevisions, eq(pinRevisions.id, pins.currentRevisionId))
      .where(and(inArray(pins.id, pinIds), options.reportable ?? sql`false`)),
    db
      .select({ id: pins.id })
      .from(pins)
      .where(
        and(
          inArray(pins.id, pinIds),
          options.othersNotesDeletable ?? sql`false`
        )
      ),
    db
      .select({ id: pins.id })
      .from(pins)
      .where(and(inArray(pins.id, pinIds), options.noted ?? sql`false`))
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
  const reportableIds = new Set(reportablePins.map((pin) => pin.id));
  const othersNotesDeletableIds = new Set(
    othersNotesDeletablePins.map((pin) => pin.id)
  );
  const notedIds = new Set(notedPins.map((pin) => pin.id));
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

    return [
      {
        row,
        author,
        map: { id: map.id, name: map.name, private: map.private as boolean },
        propertyOptionIds: (
          (revision === null ? undefined : optionsByRevision.get(revision)) ??
          []
        ).map((option) => option.optionId),
        notes: notesByPin.get(row.id) ?? [],
        editable: editableIds.has(row.id),
        deletable: deletableIds.has(row.id),
        reportable: reportableIds.has(row.id),
        othersNotesDeletable: othersNotesDeletableIds.has(row.id),
        noted: notedIds.has(row.id)
      }
    ];
  });
}

export async function guestPins(
  db: Database,
  rows: readonly PinRow[],
  noteIds?: readonly number[]
): Promise<GuestPin[]> {
  const parts = await loadPins(db, rows, { noteIds });

  return parts.map(({ row, author, map, ...pin }) => ({
    id: row.id,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    author: userSummary(author),
    property_option_ids: pin.propertyOptionIds,
    map,
    notes: pin.notes.map(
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
    condition: shownTo(viewer, comments.userId),
    viewerId: viewer.id,
    editable: editablePin(viewer),
    deletable: deletablePin(db, viewer),
    reportable: ne(answerableEditor(), viewer.id),
    othersNotesDeletable: othersNotesDeletable(db, viewer),
    noted: notedPin(),
    noteIds
  });

  return parts.map(({ row, author, map, ...pin }) => ({
    id: row.id,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    author: { ...userSummary(author), ...relation(viewer, author.id) },
    property_option_ids: pin.propertyOptionIds,
    map,
    editable: pin.editable,
    deletable: pin.deletable,
    reportable: pin.reportable,
    has_notes: pin.noted,
    notes: pin.notes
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
            ...viewerComment(comment, {
              viewerId: viewer.id,
              commentableAuthorId: note.author.id
            }),
            pin_id: row.id
          })),
          editable: note.author.id === viewer.id,
          deletable: note.author.id === viewer.id || pin.othersNotesDeletable,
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
): (P['notes'][number] & { pin: PinRef })[] {
  const pinsById = new Map(loaded.map((pin) => [pin.id, pin]));

  return rows.flatMap((row) => {
    const pin = pinsById.get(row.pin.id);
    const note = pin?.notes.find(({ id }) => id === row.id);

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
  latitude: number;
  longitude: number;
  status: 'published' | 'deleted';
};

type PinChoices = {
  propertyOptionIds: number[];
};

const pinName = text({
  required: 'pin_name_required',
  max: { length: PIN_NAME_LIMIT, error: 'pin_name_exceed' }
});

const pinCoordinate = coordinate('pin_location_required');

const propertyOptionIds = z.array(id).transform((ids) => uniqueIds(ids));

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
    image_ids: imageIds({
      max: NOTE_IMAGE_LIMIT,
      error: 'pin_images_exceed'
    }).optional(),
    property_option_ids: propertyOptionIds.optional()
  })
  .transform(withChoices);

export const sharedPinInput = z
  .object({
    name: pinName.optional(),
    latitude: pinCoordinate.optional(),
    longitude: pinCoordinate.optional(),
    property_option_ids: propertyOptionIds.optional()
  })
  .transform(withChoices);

export const pinPropertyOptionsInput = z
  .object({ property_option_ids: propertyOptionIds })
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

function assertErrorless(errors: readonly MessageKey[]): void {
  if (errors.length > 0) {
    throw ApiError.invalid([...errors]);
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
  const imageIds = changes.imageIds ?? [];
  const choices: PinChoices = {
    propertyOptionIds: changes.propertyOptionIds ?? []
  };
  const content: PinContent = {
    name: changes.name,
    latitude: changes.latitude,
    longitude: changes.longitude,
    status: 'published'
  };

  assertErrorless(
    (
      await Promise.all([
        unownedImageErrors(db, imageIds, userId),
        propertyOptionErrors(db, {
          optionIds: choices.propertyOptionIds,
          mapId
        })
      ])
    ).flat()
  );

  const now = currentTimestamp();
  const pinId = newestPinOf(db, userId);
  const results = await db.batch([
    db.insert(pins).values({
      ...content,
      mapId,
      userId,
      createdAt: now,
      updatedAt: now
    }),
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
      body: changes.comment,
      imageIds,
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
    return { propertyOptionIds: [] };
  }

  const optionRows = await db
    .select({ id: pinRevisionPropertyOptions.pinPropertyOptionId })
    .from(pinRevisionPropertyOptions)
    .where(eq(pinRevisionPropertyOptions.pinRevisionId, pin.currentRevisionId))
    .orderBy(asc(pinRevisionPropertyOptions.pinPropertyOptionId));

  return { propertyOptionIds: optionRows.map((row) => row.id) };
}

function currentPinContent(pin: PinRow): PinContent {
  return {
    name: pin.name,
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

async function pinRevisionWrites(
  db: Database,
  pin: PinRow,
  {
    editorId,
    content,
    submitted,
    pinCondition
  }: {
    editorId: number;
    content: PinContent;
    submitted: Partial<PinChoices>;
    pinCondition?: SQL;
  }
): Promise<BatchItem<'sqlite'>[]> {
  const current = currentPinContent(pin);
  const carried = await currentPinChoices(db, pin);
  const choices: PinChoices = {
    propertyOptionIds: submitted.propertyOptionIds ?? carried.propertyOptionIds
  };
  const changed = (Object.keys(content) as (keyof PinContent)[]).some(
    (key) => content[key] !== current[key]
  );

  if (
    !changed &&
    sameIds(choices.propertyOptionIds, carried.propertyOptionIds)
  ) {
    return [];
  }

  assertErrorless(
    await propertyOptionErrors(db, {
      optionIds: submitted.propertyOptionIds ?? [],
      mapId: pin.mapId
    })
  );

  const now = currentTimestamp();

  return [
    db
      .update(pins)
      .set({ ...content, updatedAt: now })
      .where(eq(pins.id, pin.id)),
    ...pinRevisionStatements(db, {
      pinId: pin.id,
      revisionParent: unrevisedRecord(db, pins, pin, pinCondition),
      editorId,
      content,
      choices,
      now
    })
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
    const { note } = await read();

    await runBatch(
      db,
      await noteRevisionWrites(db, note, {
        editorId,
        body,
        submittedImageIds: imageIds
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

    await createNote(db, { pinId: pin.id, authorId, body, imageIds });
  });
}

async function deleteNotifyingWriters(
  db: Database,
  {
    removed,
    editorId,
    statements
  }: {
    removed: SQL | undefined;
    editorId: number;
    statements: readonly BatchItem<'sqlite'>[];
  }
): Promise<void> {
  await db.batch([
    recordNoteDeletions(db, {
      removed,
      notifierId: editorId,
      now: currentTimestamp()
    }),
    ...statements
  ]);
}

export async function withdrawNote(
  db: Database,
  read: () => Promise<{ pin: PinRow; note: NoteRow }>,
  editorId: number
): Promise<void> {
  await reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const { note } = await read();

    await deleteNotifyingWriters(db, {
      removed: eq(notes.id, note.id),
      editorId,
      statements: await noteStatusStatements(db, [note], {
        editorId,
        status: 'deleted'
      })
    });
  });
}

export async function discardPin(
  db: Database,
  viewer: Viewer,
  pinId: number
): Promise<void> {
  await reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const [found, permitted] = await db.batch([
      db
        .select()
        .from(pins)
        .where(and(deletablePin(db, viewer), eq(pins.id, pinId))),
      db
        .select({ id: pins.id })
        .from(pins)
        .where(
          and(onMapPermitting(db, viewer, 'delete_pin'), eq(pins.id, pinId))
        )
    ]);

    if (found.length === 0 && permitted.length > 0) {
      throw ApiError.invalid(['pin_has_notes']);
    }

    const pin = first(found);
    await deleteNotifyingWriters(db, {
      removed: eq(notes.pinId, pin.id),
      editorId: viewer.id,
      statements: await pinRevisionWrites(db, pin, {
        editorId: viewer.id,
        content: { ...currentPinContent(pin), status: 'deleted' },
        submitted: {},
        pinCondition: clearableOfNotes(db, viewer)
      })
    });
  });
}

function restorePermitted(db: Database, viewer: Viewer): SQL | undefined {
  return and(
    visible(pins.id, 'Pin'),
    pinShownByNotes(),
    reachablePin(viewer),
    inMapPermitting(db, viewer, 'delete_pin'),
    clearableOfNotes(db, viewer),
    exists(
      db
        .select({ id: pinRevisions.id })
        .from(pinRevisions)
        .where(
          and(
            eq(pinRevisions.id, pins.currentRevisionId),
            eq(pinRevisions.userId, viewer.id)
          )
        )
    )
  );
}

export function restorePin(
  db: Database,
  viewer: Viewer,
  pinId: number
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const pin = first(
      await db
        .select()
        .from(pins)
        .where(
          and(
            eq(pins.status, 'deleted'),
            restorePermitted(db, viewer),
            eq(pins.id, pinId)
          )
        )
    );

    await runBatch(
      db,
      await pinRevisionWrites(db, pin, {
        editorId: viewer.id,
        content: { ...currentPinContent(pin), status: 'published' },
        submitted: {},
        pinCondition: restorePermitted(db, viewer)
      })
    );
  });
}

function noteRestorePermitted(db: Database, viewer: Viewer): SQL | undefined {
  return and(
    inArray(
      notes.pinId,
      db.select({ id: pins.id }).from(pins).where(referenceablePin(viewer))
    ),
    visible(notes.id, 'Note'),
    or(
      eq(notes.userId, viewer.id),
      inArray(
        notes.pinId,
        db
          .select({ id: pins.id })
          .from(pins)
          .where(othersNotesDeletable(db, viewer))
      )
    ),
    exists(
      db
        .select({ id: noteRevisions.id })
        .from(noteRevisions)
        .where(
          and(
            eq(noteRevisions.id, notes.currentRevisionId),
            eq(noteRevisions.userId, viewer.id)
          )
        )
    )
  );
}

export function restoreNote(
  db: Database,
  viewer: Viewer,
  params: { pinId: number; noteId: number }
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const note = first(
      await db
        .select()
        .from(notes)
        .where(
          and(
            eq(notes.id, params.noteId),
            eq(notes.pinId, params.pinId),
            eq(notes.status, 'deleted'),
            noteRestorePermitted(db, viewer)
          )
        )
    );

    await runBatch(
      db,
      await noteStatusStatements(db, [note], {
        editorId: viewer.id,
        status: 'published',
        condition: noteRestorePermitted(db, viewer)
      })
    );
  });
}

function heldPinsCondition(db: Database, userId: number): SQL | undefined {
  return and(
    eq(pins.userId, userId),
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

        await db
          .update(pins)
          .set({ userId: heirId })
          .where(eq(pins.id, pin.id));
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

  for (const { pin, note } of rows) {
    await reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
      const own = await ownNoteOnPin(db, userId, {
        pinId: pin.id,
        noteId: note.id
      });

      await runBatch(
        db,
        await noteStatusStatements(db, [own.note], {
          editorId: userId,
          status: 'deleted'
        })
      );
    });
  }
}

export function pinRevisionsDeletion(db: Database, pinIds: SQLWrapper) {
  const revisionIds = db
    .select({ id: pinRevisions.id })
    .from(pinRevisions)
    .where(inArray(pinRevisions.pinId, pinIds));

  return [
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

export function pinsDeletion(db: Database, pinIds: SQLWrapper) {
  return db.delete(pins).where(inArray(pins.id, pinIds));
}
