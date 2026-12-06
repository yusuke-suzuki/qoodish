import {
  and,
  eq,
  inArray,
  isNull,
  max,
  notExists,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { type Database, generatedId, scalar, selected } from './db/client.ts';
import { pins, postRevisionImages, postRevisions, posts } from './db/schema.ts';

export type PostContent = {
  body: string;
  status: 'published' | 'deleted';
};

export type PostVersion = PostContent & {
  imageIds: readonly number[];
  createdAt: string;
  updatedAt: string;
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

export function pinPostStatements(
  db: Database,
  {
    pinId,
    authorId,
    content,
    imageIds,
    history = [],
    createdAt,
    now
  }: {
    pinId: number | SQL;
    authorId: number;
    content: PostContent;
    imageIds: readonly number[];
    history?: readonly PostVersion[];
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
  const unrevisedPost = and(
    eq(posts.id, postId),
    isNull(posts.currentRevisionId)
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
    ...history.flatMap((version) => [
      db.insert(postRevisions).select(
        db
          .select({
            id: generatedId(),
            body: selected(version.body, 'body'),
            createdAt: selected(version.createdAt, 'created_at'),
            postId: posts.id,
            status: selected(version.status, 'status'),
            updatedAt: selected(version.updatedAt, 'updated_at'),
            userId: posts.userId
          })
          .from(posts)
          .where(unrevisedPost)
      ),
      ...version.imageIds.map((imageId) =>
        db.insert(postRevisionImages).select(
          db
            .select({
              id: generatedId(),
              createdAt: selected(version.createdAt, 'created_at'),
              imageId: selected(imageId, 'image_id'),
              postRevisionId: selected(revisionId, 'post_revision_id'),
              updatedAt: selected(version.updatedAt, 'updated_at')
            })
            .from(posts)
            .where(unrevisedPost)
        )
      )
    ]),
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
