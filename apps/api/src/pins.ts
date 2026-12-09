import type {
  GuestPin,
  GuestPinComment,
  GuestPost,
  GuestPostWithPin,
  Image,
  MapRef,
  Pin,
  PinRef,
  Post,
  PostWithPin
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
  pinProperties,
  pinPropertyOptions,
  pinRevisionImages,
  pinRevisionPropertyOptions,
  pinRevisions,
  pins,
  postRevisions,
  posts,
  users
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';
import { image, sameIds, unownedImageErrors } from './images.ts';
import {
  createPost,
  currentPostImageIds,
  newPostStatements,
  POST_IMAGE_LIMIT,
  type PostRow,
  postAuthorIdsOn,
  postDiscardStatements,
  postIdsOn,
  postImagesOnQuery,
  postRevisionStatements,
  postRevisionWrites,
  postsOn,
  postsOnQuery,
  publishedPostOf,
  publishedPostsCount
} from './posts.ts';
import { first } from './routing.ts';
import { relation, type UserRow, userColumns, userSummary } from './users.ts';
import { coordinate, id, imageIds, text } from './validation.ts';
import {
  isShownTo,
  postablePinBy,
  referenceablePin,
  shownTo,
  type Viewer,
  visiblePost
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
          .select({ id: posts.id })
          .from(posts)
          .where(
            and(
              eq(posts.pinId, pins.id),
              eq(posts.userId, viewer.id),
              eq(posts.status, 'published'),
              visiblePost()
            )
          )
      )
    )
  );
}

function clearOfOthersPosts(db: Database, viewer: Viewer): SQL | undefined {
  return or(
    onMapOf(db, viewer.id),
    notExists(
      db
        .select({ id: posts.id })
        .from(posts)
        .where(
          and(
            eq(posts.pinId, pins.id),
            eq(posts.status, 'published'),
            ne(posts.userId, viewer.id)
          )
        )
    )
  );
}

export function discardablePin(db: Database, viewer: Viewer): SQL | undefined {
  return and(deletablePin(db, viewer), clearOfOthersPosts(db, viewer));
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

export async function ownPostOnPin(
  db: Database,
  authorId: number,
  { pinId, postId }: { pinId: number; postId?: number },
  postCondition?: SQL
): Promise<{ pin: PinRow; post: PostRow }> {
  const { pin, post } = first(
    await db
      .select({ pin: pins, post: posts })
      .from(posts)
      .innerJoin(pins, eq(pins.id, posts.pinId))
      .where(
        and(
          eq(pins.id, pinId),
          eq(pins.status, 'published'),
          eq(posts.userId, authorId),
          eq(posts.status, 'published'),
          postId === undefined ? undefined : eq(posts.id, postId),
          postCondition
        )
      )
  );

  return { pin, post };
}

type PostParts = {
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
  posts: PostParts[];
  editable: boolean;
  deletable: boolean;
};

export async function loadPins(
  db: Database,
  rows: readonly PinRow[],
  options: CommentsOptions & {
    editable?: SQL;
    deletable?: SQL;
    postIds?: readonly number[];
  }
): Promise<PinParts[]> {
  if (rows.length === 0) {
    return [];
  }

  const pinIds = idList(rows.map((row) => row.id));
  const postScope = and(
    postsOn(pinIds),
    options.postIds && inIds(posts.id, options.postIds)
  );
  const revisionIds = uniqueIds(rows.map((row) => row.currentRevisionId));

  const [
    authors,
    mapRefs,
    propertyOptions,
    postRows,
    postImages,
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
          inArray(users.id, postAuthorIdsOn(db, postScope))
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
    postsOnQuery(db, postScope),
    postImagesOnQuery(db, postScope),
    likesQuery(db, 'Post', postIdsOn(db, postScope), options.viewerId),
    commentsQuery(db, commentsOn('Post', postIdsOn(db, postScope)), options),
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
  const imagesByPostRevision = Map.groupBy(postImages, (row) => row.revisionId);
  const likesOf = likesByVotable(likes);
  const commentsByPost = Map.groupBy(comments, (row) => row.commentableId);
  const editableIds = new Set(editablePins.map((pin) => pin.id));
  const deletableIds = new Set(deletablePins.map((pin) => pin.id));
  const postsByPin = Map.groupBy(
    postRows.flatMap((post): (PostParts & { pinId: number })[] => {
      const postAuthor = authorsById.get(post.authorId);

      return postAuthor
        ? [
            {
              id: post.id,
              pinId: post.pinId,
              author: postAuthor,
              body: post.body,
              images: (
                (post.revisionId === null
                  ? undefined
                  : imagesByPostRevision.get(post.revisionId)) ?? []
              ).map((postImage) => image(postImage.id, postImage.url)),
              likes: likesOf(post.id),
              comments: commentsByPost.get(post.id) ?? [],
              createdAt: post.createdAt,
              updatedAt: post.updatedAt
            }
          ]
        : [];
    }),
    (post) => post.pinId
  );

  return rows.flatMap((row) => {
    const author = authorsById.get(row.userId);
    const map = mapsById.get(row.mapId);

    if (!author || !map) {
      return [];
    }

    const revision = row.currentRevisionId;
    const pinPosts = postsByPin.get(row.id) ?? [];
    const authorPost = pinPosts.find((post) => post.author.id === row.userId);

    return [
      {
        row,
        author,
        map: { id: map.id, name: map.name, private: map.private as boolean },
        comment: authorPost?.body ?? '',
        images: authorPost?.images ?? [],
        propertyOptionIds: (
          (revision === null ? undefined : optionsByRevision.get(revision)) ??
          []
        ).map((option) => option.optionId),
        likes: authorPost?.likes ?? { likes: 0, liked: false },
        comments: authorPost?.comments ?? [],
        posts: pinPosts,
        editable: editableIds.has(row.id),
        deletable: deletableIds.has(row.id)
      }
    ];
  });
}

export async function guestPins(
  db: Database,
  rows: readonly PinRow[],
  postIds?: readonly number[]
): Promise<GuestPin[]> {
  const parts = await loadPins(db, rows, { visibleOnly: true, postIds });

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
    posts: pin.posts.map(
      (post): GuestPost => ({
        id: post.id,
        author: userSummary(post.author),
        body: post.body,
        images: post.images,
        comments: post.comments.map((comment) => ({
          ...guestComment(comment),
          pin_id: row.id
        })),
        likes_count: post.likes.likes,
        created_at: post.createdAt,
        updated_at: post.updatedAt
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
  postIds?: readonly number[]
): Promise<Pin[]> {
  const parts = await loadPins(db, rows, {
    visibleOnly: true,
    condition: shownTo(viewer, comments.userId),
    viewerId: viewer.id,
    editable: editablePin(viewer),
    deletable: discardablePin(db, viewer),
    postIds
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
    posts: pin.posts
      .filter(
        (post) =>
          postIds !== undefined ||
          post.author.id === row.userId ||
          isShownTo(viewer, post.author.id)
      )
      .map(
        (post): Post => ({
          id: post.id,
          author: {
            ...userSummary(post.author),
            ...relation(viewer, post.author.id)
          },
          body: post.body,
          images: post.images,
          comments: post.comments.map((comment) => ({
            ...viewerComment(comment),
            pin_id: row.id
          })),
          editable: post.author.id === viewer.id,
          liked: post.likes.liked,
          likes_count: post.likes.likes,
          created_at: post.createdAt,
          updated_at: post.updatedAt
        })
      ),
    created_at: row.createdAt,
    updated_at: row.updatedAt
  }));
}

type PostOnPinRow = { id: number; pin: PinRow };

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
  rows: readonly PostOnPinRow[],
  loaded: readonly P[]
): (P['posts'][number] & { pin: PinRef })[] {
  const pinsById = new Map(loaded.map((pin) => [pin.id, pin]));

  return rows.flatMap((row) => {
    const pin = pinsById.get(row.pin.id);
    const post = pin?.posts.find(({ id }) => id === row.id);

    return pin && post ? [{ ...post, pin: pinRef(pin) }] : [];
  });
}

function distinctPins(rows: readonly PostOnPinRow[]): PinRow[] {
  return [...new Map(rows.map(({ pin }) => [pin.id, pin])).values()];
}

export async function viewerPostsWithPins(
  db: Database,
  viewer: Viewer,
  rows: readonly PostOnPinRow[]
): Promise<PostWithPin[]> {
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

export async function guestPostsWithPins(
  db: Database,
  rows: readonly PostOnPinRow[]
): Promise<GuestPostWithPin[]> {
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
    max: POST_IMAGE_LIMIT,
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
    ...newPostStatements(db, {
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
  postRevisions.postId,
  posts.pinId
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
    mirrorsPost,
    authorPostId,
    createsPost = false,
    pinCondition
  }: {
    editorId: number;
    content: PinContent;
    submitted: Partial<PinChoices>;
    mirrorsPost: boolean;
    authorPostId?: number;
    createsPost?: boolean;
    pinCondition?: SQL;
  }
): Promise<BatchItem<'sqlite'>[]> {
  const current = currentPinContent(pin);
  const [carried, authorPost] = await Promise.all([
    currentPinChoices(db, pin),
    mirrorsPost
      ? publishedPostOf(db, { pinId: pin.id, authorId: pin.userId })
      : undefined
  ]);

  if (authorPostId !== undefined && authorPost?.id !== authorPostId) {
    throw new ApiError('NotFound');
  }

  if (createsPost && authorPost) {
    throw ApiError.invalid(['duplicate_post']);
  }

  const postCreated =
    mirrorsPost &&
    authorPostId === undefined &&
    authorPost === undefined &&
    requested.status === 'published' &&
    requested.comment !== '' &&
    (await pinPostableBy(db, pin.id, pin.userId));
  if (createsPost && !postCreated) {
    throw new ApiError('NotFound');
  }

  const mirrorless = mirrorsPost && authorPost === undefined && !postCreated;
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
  const postRevised =
    authorPost !== undefined &&
    (content.comment !== current.comment ||
      content.status !== current.status ||
      !sameIds(choices.imageIds, carried.imageIds));

  if (
    !changed &&
    !postRevised &&
    !postCreated &&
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
        and(mirrorsPost ? eq(pins.userId, pin.userId) : undefined, pinCondition)
      ),
      editorId,
      content,
      choices,
      now
    }),
    ...(authorPost && postRevised
      ? postRevisionStatements(db, {
          postId: authorPost.id,
          revisionParent: unrevisedRecord(db, posts, authorPost),
          editorId: pin.userId,
          content: { body: content.comment, status: content.status },
          imageIds: choices.imageIds,
          now
        })
      : []),
    ...(postCreated
      ? newPostStatements(db, {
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
    authorPostId
  }: {
    editorId: number;
    changes: z.output<typeof pinInput>;
    authorPostId?: number;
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
    mirrorsPost: true,
    authorPostId
  });
}

export function revisePin(
  db: Database,
  read: () => Promise<PinRow>,
  {
    editorId,
    changes,
    authorPostId
  }: {
    editorId: number;
    changes: z.output<typeof pinInput>;
    authorPostId?: number;
  }
): Promise<void> {
  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    await runBatch(
      db,
      await pinEditWrites(db, await read(), { editorId, changes, authorPostId })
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
        mirrorsPost: false,
        pinCondition: postablePinBy(editorId)
      })
    );
  });
}

export function revisePostOnPin(
  db: Database,
  read: () => Promise<{ pin: PinRow; post: PostRow }>,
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
    const { pin, post } = await read();

    await runBatch(
      db,
      post.userId === pin.userId
        ? await pinEditWrites(db, pin, {
            editorId,
            changes: {
              comment: body,
              imageIds: imageIds && [...imageIds],
              propertyOptionIds: undefined
            },
            authorPostId: post.id
          })
        : await postRevisionWrites(db, post, {
            editorId,
            body,
            submittedImageIds: imageIds,
            condition: notExists(
              db
                .select({ id: pins.id })
                .from(pins)
                .where(and(eq(pins.id, pin.id), eq(pins.userId, post.userId)))
            )
          })
    );
  });
}

export function postOnPin(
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
      return createPost(db, { pinId: pin.id, authorId, body, imageIds });
    }

    await runBatch(
      db,
      await pinRevisionWrites(db, pin, {
        editorId: authorId,
        content: { ...currentPinContent(pin), comment: body },
        submitted: { imageIds: [...imageIds] },
        mirrorsPost: true,
        createsPost: true
      })
    );
  });
}

export function withdrawPost(
  db: Database,
  { pin, post }: { pin: PinRow; post: PostRow },
  { deletesEmptyPin = false }: { deletesEmptyPin?: boolean } = {}
): Promise<void> {
  const others = alias(posts, 'others');
  const otherPosts = db
    .select({ id: others.id })
    .from(others)
    .where(
      and(
        eq(others.pinId, pin.id),
        eq(others.status, 'published'),
        ne(others.id, post.id)
      )
    );

  return reviseUntilCurrent(PIN_REVISION_PARENTS, async () => {
    const current = await ownPostOnPin(db, post.userId, {
      pinId: pin.id,
      postId: post.id
    });
    const deletesPin =
      deletesEmptyPin && (await publishedPostsCount(db, pin.id)) === 1;
    const pinContent = currentPinContent(current.pin);
    const sameOwner = exists(
      db
        .select({ id: pins.id })
        .from(pins)
        .where(and(eq(pins.id, pin.id), eq(pins.userId, current.pin.userId)))
    );

    await runBatch(db, [
      ...(await postDiscardStatements(db, [current.post], {
        editorId: post.userId,
        condition: and(
          sameOwner,
          deletesEmptyPin
            ? deletesPin
              ? notExists(otherPosts)
              : exists(otherPosts)
            : undefined
        ) as SQL
      })),
      ...(deletesPin
        ? await pinRevisionWrites(db, current.pin, {
            editorId: post.userId,
            content: { ...pinContent, status: 'deleted' },
            submitted: {},
            mirrorsPost: false
          })
        : current.pin.userId === post.userId
          ? await pinRevisionWrites(db, current.pin, {
              editorId: post.userId,
              content: { ...pinContent, comment: '' },
              submitted: { imageIds: [] },
              mirrorsPost: false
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
        .from(posts)
        .where(and(eq(posts.pinId, pin.id), eq(posts.status, 'published'))),
      db
        .select({ id: pins.id })
        .from(pins)
        .where(and(eq(pins.id, pin.id), clearOfOthersPosts(db, viewer)))
    ]);

    if (discardable.length === 0) {
      throw new ApiError('Conflict', undefined, ['pin_has_others_posts']);
    }

    const others = alias(posts, 'others');
    const noUnreadPosts = notExists(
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
      ...(await postDiscardStatements(db, published, {
        editorId: viewer.id,
        condition: noUnreadPosts
      })),
      ...(await pinRevisionWrites(db, pin, {
        editorId: viewer.id,
        content: { ...currentPinContent(pin), status: 'deleted' },
        submitted: {},
        mirrorsPost: false,
        pinCondition: noUnreadPosts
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

  const earlier = alias(posts, 'earlier');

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
          .from(posts)
          .where(
            and(
              eq(posts.pinId, pinId),
              eq(posts.status, 'published'),
              ne(posts.userId, userId)
            )
          )
          .orderBy(asc(posts.createdAt), asc(posts.id))
          .limit(1);

        if (!pin || !heir) {
          return;
        }

        const heirId = scalar(
          db
            .select({ id: posts.userId })
            .from(posts)
            .where(
              and(
                eq(posts.id, heir.id),
                eq(posts.status, 'published'),
                sql`${posts.currentRevisionId} IS ${heir.currentRevisionId}`,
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
            submitted: { imageIds: await currentPostImageIds(db, heir) },
            mirrorsPost: false
          }))
        ]);
      }
    );
  }
}

export async function withdrawPostsOf(
  db: Database,
  userId: number
): Promise<void> {
  const rows = await db
    .select({ pin: pins, post: posts })
    .from(posts)
    .innerJoin(pins, eq(pins.id, posts.pinId))
    .where(
      and(
        eq(posts.userId, userId),
        eq(posts.status, 'published'),
        eq(pins.status, 'published'),
        notInArray(
          pins.mapId,
          db.select({ id: maps.id }).from(maps).where(eq(maps.userId, userId))
        )
      )
    );

  for (const row of rows) {
    await withdrawPost(db, row);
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
