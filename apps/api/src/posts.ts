import {
  and,
  asc,
  desc,
  eq,
  inArray,
  max,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { FEED_PER_PAGE, type FeedCursor } from './cursor.ts';
import { type Database, inIds, scalar } from './db/client.ts';
import {
  images,
  pins,
  postRevisionImages,
  postRevisions,
  posts
} from './db/schema.ts';
import { feedPage, first } from './routing.ts';

export type PostContent = {
  body: string;
  status: 'published' | 'deleted';
};

export type PostRow = typeof posts.$inferSelect;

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

export function pinAuthorPostIds(db: Database, pinIds: SQLWrapper) {
  return db
    .select({ id: posts.id })
    .from(posts)
    .innerJoin(pins, byPinAuthor())
    .where(inArray(pins.id, pinIds));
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

function postsOn(pinIds: SQLWrapper): SQL | undefined {
  return and(inArray(posts.pinId, pinIds), eq(posts.status, 'published'));
}

export function postIdsOn(db: Database, pinIds: SQLWrapper) {
  return db.select({ id: posts.id }).from(posts).where(postsOn(pinIds));
}

export function postsOnQuery(db: Database, pinIds: SQLWrapper) {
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
    .where(postsOn(pinIds))
    .orderBy(asc(posts.createdAt), asc(posts.id));
}

export function postAuthorIdsOn(db: Database, pinIds: SQLWrapper) {
  return db.select({ id: posts.userId }).from(posts).where(postsOn(pinIds));
}

export function postImagesOnQuery(db: Database, pinIds: SQLWrapper) {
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
        db
          .select({ id: posts.currentRevisionId })
          .from(posts)
          .where(postsOn(pinIds))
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
    now
  }: {
    pinId: number | SQL;
    authorId: number;
    body: string;
    imageIds: readonly number[];
    now: string;
  }
) {
  const content: PostContent = { body, status: 'published' };
  const postId = newestPostOf(db, { pinId, authorId });

  return [
    db.insert(posts).values({
      ...content,
      pinId,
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

export function postsOfPinsDeletion(db: Database, pinIds: SQLWrapper) {
  const postIds = db
    .select({ id: posts.id })
    .from(posts)
    .where(inArray(posts.pinId, pinIds));
  const revisionIds = db
    .select({ id: postRevisions.id })
    .from(postRevisions)
    .where(inArray(postRevisions.postId, postIds));

  return [
    db
      .delete(postRevisionImages)
      .where(inArray(postRevisionImages.postRevisionId, revisionIds)),
    db.delete(postRevisions).where(inArray(postRevisions.postId, postIds)),
    db.delete(posts).where(inArray(posts.pinId, pinIds))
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
        and(
          eq(posts.userId, authorId),
          eq(posts.status, 'published'),
          pinCondition
        )
      )
    )
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(FEED_PER_PAGE);
}
