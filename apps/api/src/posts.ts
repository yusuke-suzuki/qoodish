import {
  and,
  eq,
  inArray,
  max,
  notExists,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import {
  type Database,
  generatedId,
  inIds,
  scalar,
  selected
} from './db/client.ts';
import { pins, postRevisionImages, postRevisions, posts } from './db/schema.ts';
import { first } from './routing.ts';

export type PostContent = {
  body: string;
  status: 'published' | 'deleted';
};

function postOf(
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
  return and(eq(pins.id, posts.pinId), eq(pins.userId, posts.userId));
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

export function pinPostStatements(
  db: Database,
  {
    pinId,
    authorId,
    content,
    imageIds,
    createdAt,
    now
  }: {
    pinId: number | SQL;
    authorId: number;
    content: PostContent;
    imageIds: readonly number[];
    createdAt: string;
    now: string;
  }
) {
  const postId = postOf(db, { pinId, authorId });
  const revisionId = scalar(
    db
      .select({ id: max(postRevisions.id).as('id') })
      .from(postRevisions)
      .where(eq(postRevisions.postId, postId))
  );

  return [
    db.insert(posts).select(
      db
        .select({
          id: generatedId(),
          body: selected(content.body, 'body'),
          createdAt: selected(createdAt, 'created_at'),
          currentRevisionId: selected(null, 'current_revision_id'),
          pinId: pins.id,
          status: selected(content.status, 'status'),
          updatedAt: selected(now, 'updated_at'),
          userId: selected(authorId, 'user_id')
        })
        .from(pins)
        .where(
          and(
            eq(pins.id, pinId),
            notExists(
              db
                .select({ id: posts.id })
                .from(posts)
                .where(
                  and(eq(posts.pinId, pins.id), eq(posts.userId, authorId))
                )
            )
          )
        )
    ),
    db
      .update(posts)
      .set({ ...content, updatedAt: now })
      .where(eq(posts.id, postId)),
    db.insert(postRevisions).values({
      ...content,
      postId,
      userId: authorId,
      createdAt: now,
      updatedAt: now
    }),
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
