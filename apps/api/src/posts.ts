import {
  and,
  asc,
  desc,
  eq,
  inArray,
  max,
  ne,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { z } from 'zod';
import { commentBody } from './comments.ts';
import { FEED_PER_PAGE, type FeedCursor } from './cursor.ts';
import {
  constraintViolated,
  currentTimestamp,
  type Database,
  inIds,
  scalar,
  unrevisedRecord
} from './db/client.ts';
import {
  images,
  pins,
  postRevisionImages,
  postRevisions,
  posts
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';
import { sameIds, unownedImageErrors } from './images.ts';
import { feedPage, first } from './routing.ts';
import { imageIds } from './validation.ts';
import { postablePinBy, visiblePost } from './visibility.ts';

export type PostContent = {
  body: string;
  status: 'published' | 'deleted';
};

export type PostRow = typeof posts.$inferSelect;

export const POST_IMAGE_LIMIT = 4;

const postImageIds = imageIds({
  max: POST_IMAGE_LIMIT,
  error: 'pin_images_exceed'
});

function withImageIds<Input extends { image_ids?: number[] }>({
  image_ids,
  ...input
}: Input) {
  return { ...input, imageIds: image_ids };
}

export const newPostInput = z
  .object({ body: commentBody, image_ids: postImageIds.optional() })
  .transform(withImageIds);

export const postInput = z
  .object({
    body: commentBody.optional(),
    image_ids: postImageIds.optional()
  })
  .transform(withImageIds);

function newestPostOf(
  db: Database,
  { pinId, authorId }: { pinId: number | SQL; authorId: number }
): SQL<number> {
  return scalar(
    db
      .select({ id: max(posts.id).as('id') })
      .from(posts)
      .where(and(eq(posts.pinId, pinId), eq(posts.userId, authorId)))
  );
}

function byPinAuthor() {
  return and(
    eq(pins.id, posts.pinId),
    eq(pins.userId, posts.userId),
    eq(posts.status, 'published')
  );
}

export function pinAuthorPostsQuery(db: Database, pinIds: readonly number[]) {
  return db
    .select({ id: posts.id, pinId: posts.pinId })
    .from(posts)
    .innerJoin(pins, byPinAuthor())
    .where(inIds(pins.id, pinIds));
}

export async function pinAuthorPostOf(
  db: Database,
  pinId: number
): Promise<number> {
  return first(await pinAuthorPostsQuery(db, [pinId])).id;
}

export async function publishedPostOf(
  db: Database,
  { pinId, authorId }: { pinId: number; authorId: number }
): Promise<PostRow | undefined> {
  const [post] = await db
    .select()
    .from(posts)
    .where(
      and(
        eq(posts.pinId, pinId),
        eq(posts.userId, authorId),
        eq(posts.status, 'published')
      )
    );

  return post;
}

export async function currentPostImageIds(
  db: Database,
  post: PostRow
): Promise<number[]> {
  if (post.currentRevisionId === null) {
    return [];
  }

  const rows = await db
    .select({ id: postRevisionImages.imageId })
    .from(postRevisionImages)
    .where(eq(postRevisionImages.postRevisionId, post.currentRevisionId))
    .orderBy(asc(postRevisionImages.imageId));

  return rows.map((row) => row.id);
}

export function postsOn(pinIds: SQLWrapper): SQL | undefined {
  return and(inArray(posts.pinId, pinIds), visiblePost());
}

export function postIdsOn(db: Database, scope: SQL | undefined) {
  return db.select({ id: posts.id }).from(posts).where(scope);
}

export function postsOnQuery(db: Database, scope: SQL | undefined) {
  return db
    .select({
      id: posts.id,
      pinId: posts.pinId,
      authorId: posts.userId,
      revisionId: posts.currentRevisionId,
      body: posts.body,
      createdAt: posts.createdAt,
      updatedAt: posts.updatedAt
    })
    .from(posts)
    .where(scope)
    .orderBy(asc(posts.createdAt), asc(posts.id));
}

export function postAuthorIdsOn(db: Database, scope: SQL | undefined) {
  return db.select({ id: posts.userId }).from(posts).where(scope);
}

export function postImagesOnQuery(db: Database, scope: SQL | undefined) {
  return db
    .select({
      revisionId: postRevisionImages.postRevisionId,
      id: images.id,
      url: images.url
    })
    .from(postRevisionImages)
    .innerJoin(images, eq(images.id, postRevisionImages.imageId))
    .where(
      inArray(
        postRevisionImages.postRevisionId,
        db.select({ id: posts.currentRevisionId }).from(posts).where(scope)
      )
    )
    .orderBy(asc(images.id));
}

function postRevisionImagesStatements(
  db: Database,
  {
    postId,
    imageIds,
    now
  }: { postId: number | SQL; imageIds: readonly number[]; now: string }
) {
  const revisionId = scalar(
    db
      .select({ id: max(postRevisions.id).as('id') })
      .from(postRevisions)
      .where(eq(postRevisions.postId, postId))
  );

  return [
    ...(imageIds.length === 0
      ? []
      : [
          db.insert(postRevisionImages).values(
            imageIds.map((imageId) => ({
              postRevisionId: revisionId,
              imageId,
              createdAt: now,
              updatedAt: now
            }))
          )
        ]),
    db
      .update(posts)
      .set({ currentRevisionId: revisionId })
      .where(eq(posts.id, postId))
  ] as const;
}

export function newPostStatements(
  db: Database,
  {
    pinId,
    authorId,
    body,
    imageIds,
    now,
    pinCondition
  }: {
    pinId: number | SQL;
    authorId: number;
    body: string;
    imageIds: readonly number[];
    now: string;
    pinCondition?: SQL;
  }
) {
  const content: PostContent = { body, status: 'published' };
  const postId = newestPostOf(db, { pinId, authorId });
  const postablePinId = scalar(
    db
      .select({ id: pins.id })
      .from(pins)
      .where(and(eq(pins.id, pinId), postablePinBy(authorId), pinCondition))
  );

  return [
    db.insert(posts).values({
      ...content,
      pinId: postablePinId,
      userId: authorId,
      createdAt: now,
      updatedAt: now
    }),
    db.insert(postRevisions).values({
      ...content,
      postId,
      userId: authorId,
      createdAt: now,
      updatedAt: now
    }),
    ...postRevisionImagesStatements(db, { postId, imageIds, now })
  ] as const;
}

export function postRevisionStatements(
  db: Database,
  {
    postId,
    revisionParent,
    editorId,
    content,
    imageIds,
    now
  }: {
    postId: number;
    revisionParent: number | SQL;
    editorId: number;
    content: PostContent;
    imageIds: readonly number[];
    now: string;
  }
) {
  return [
    db
      .update(posts)
      .set({ ...content, updatedAt: now })
      .where(eq(posts.id, postId)),
    db.insert(postRevisions).values({
      ...content,
      postId: revisionParent,
      userId: editorId,
      createdAt: now,
      updatedAt: now
    }),
    ...postRevisionImagesStatements(db, { postId, imageIds, now })
  ] as const;
}

export function postsDeletion(db: Database, postIds: SQLWrapper) {
  const revisionIds = db
    .select({ id: postRevisions.id })
    .from(postRevisions)
    .where(inArray(postRevisions.postId, postIds));

  return [
    db
      .delete(postRevisionImages)
      .where(inArray(postRevisionImages.postRevisionId, revisionIds)),
    db.delete(postRevisions).where(inArray(postRevisions.postId, postIds)),
    db.delete(posts).where(inArray(posts.id, postIds))
  ] as const;
}

export function postRevisionImagesOfImagesDeletion(
  db: Database,
  imageIds: SQLWrapper
) {
  return db
    .delete(postRevisionImages)
    .where(inArray(postRevisionImages.imageId, imageIds));
}

export function postsOnPins(db: Database, condition: SQL | undefined) {
  return db
    .select({ id: posts.id, createdAt: posts.createdAt, pin: pins })
    .from(posts)
    .innerJoin(pins, eq(pins.id, posts.pinId))
    .where(condition);
}

export function postedPinsPage(
  db: Database,
  authorId: number,
  cursor: FeedCursor | undefined,
  pinCondition: SQL | undefined
) {
  return db
    .select({ pin: pins, createdAt: posts.createdAt, id: posts.id })
    .from(posts)
    .innerJoin(pins, eq(pins.id, posts.pinId))
    .where(
      feedPage(
        cursor,
        posts.createdAt,
        posts.id,
        and(eq(posts.userId, authorId), visiblePost(), pinCondition)
      )
    )
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(FEED_PER_PAGE);
}

export async function createPost(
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
  const [existing, imageErrors] = await Promise.all([
    publishedPostOf(db, { pinId, authorId }),
    unownedImageErrors(db, imageIds, authorId)
  ]);
  const errors: MessageKey[] = [
    ...(existing ? (['duplicate_post'] as const) : []),
    ...imageErrors
  ];

  if (errors.length > 0) {
    throw ApiError.invalid(errors);
  }

  try {
    await db.batch(
      newPostStatements(db, {
        pinId,
        authorId,
        body,
        imageIds,
        now: currentTimestamp(),
        pinCondition: ne(pins.userId, authorId)
      })
    );
  } catch (error) {
    if (constraintViolated(error, 'UNIQUE', posts.pinId, posts.userId)) {
      throw ApiError.invalid(['duplicate_post']);
    }

    throw error;
  }
}

function currentPostContent(post: PostRow): PostContent {
  return {
    body: post.body,
    status: post.status === 'deleted' ? 'deleted' : 'published'
  };
}

export async function postRevisionWrites(
  db: Database,
  post: PostRow,
  {
    editorId,
    body,
    submittedImageIds,
    condition
  }: {
    editorId: number;
    body: string | undefined;
    submittedImageIds: readonly number[] | undefined;
    condition: SQL;
  }
) {
  const carried = await currentPostImageIds(db, post);
  const imageIds = submittedImageIds ?? carried;
  const current = currentPostContent(post);
  const content: PostContent = { ...current, body: body ?? current.body };

  if (content.body === current.body && sameIds(imageIds, carried)) {
    return [];
  }

  const imageErrors = await unownedImageErrors(
    db,
    submittedImageIds ?? [],
    editorId
  );

  if (imageErrors.length > 0) {
    throw ApiError.invalid(imageErrors);
  }

  return postRevisionStatements(db, {
    postId: post.id,
    revisionParent: unrevisedRecord(db, posts, post, condition),
    editorId,
    content,
    imageIds,
    now: currentTimestamp()
  });
}

export async function postDiscardStatements(
  db: Database,
  discarded: readonly PostRow[],
  { editorId, condition }: { editorId: number; condition: SQL }
) {
  const revisionIds = discarded.flatMap(({ currentRevisionId }) =>
    currentRevisionId === null ? [] : [currentRevisionId]
  );
  const revisionImages =
    revisionIds.length === 0
      ? []
      : await db
          .select({
            revisionId: postRevisionImages.postRevisionId,
            imageId: postRevisionImages.imageId
          })
          .from(postRevisionImages)
          .where(inIds(postRevisionImages.postRevisionId, revisionIds))
          .orderBy(asc(postRevisionImages.imageId));
  const imagesByRevision = Map.groupBy(
    revisionImages,
    ({ revisionId }) => revisionId
  );
  const now = currentTimestamp();

  return discarded.flatMap((post) =>
    postRevisionStatements(db, {
      postId: post.id,
      revisionParent: unrevisedRecord(db, posts, post, condition),
      editorId,
      content: { ...currentPostContent(post), status: 'deleted' },
      imageIds: (
        (post.currentRevisionId === null
          ? undefined
          : imagesByRevision.get(post.currentRevisionId)) ?? []
      ).map(({ imageId }) => imageId),
      now
    })
  );
}

export async function publishedPostsCount(
  db: Database,
  pinId: number
): Promise<number> {
  return db.$count(
    posts,
    and(eq(posts.pinId, pinId), eq(posts.status, 'published'))
  );
}
