import type { Pin } from '@qoodish/api-contract';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  commentInput,
  discardComment,
  interactableComment,
  ownComment,
  recordComment,
  reviseComment
} from '../comments.ts';
import type { Database } from '../db/client.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../middleware/authenticate-user.ts';
import { referenceablePinOf, viewerPins } from '../pins.ts';
import { pinAuthorPostOf } from '../posts.ts';
import { first } from '../routing.ts';
import { id, jsonBody, pathParams } from '../validation.ts';
import type { Viewer } from '../visibility.ts';
import { like, unlike } from '../votes.ts';

const pinParams = pathParams(z.object({ pinId: id }));
const ownCommentParams = pathParams(z.object({ pinId: id, id }));
const commentParams = pathParams(z.object({ pinId: id, commentId: id }));

async function reactablePin(db: Database, viewer: Viewer, pinId: number) {
  const pin = await referenceablePinOf(db, viewer, pinId);
  const postId = await pinAuthorPostOf(db, pin.id);

  return {
    pin,
    post: { type: 'Post', id: postId, userId: pin.userId },
    targets: [
      { type: 'Pin', id: pin.id },
      { type: 'Post', id: postId }
    ]
  } as const;
}

async function pinComment(
  db: Database,
  viewer: Viewer,
  params: { pinId: number; commentId: number }
) {
  const { pin, targets } = await reactablePin(db, viewer, params.pinId);
  const comment = await interactableComment(db, viewer, {
    commentables: targets,
    commentId: params.commentId
  });

  return { pin, comment };
}

const app = new Hono<ViewerEnv>();

app.use(authenticateUser);

app.get('/:id', pathParams(z.object({ id })), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const pin = await referenceablePinOf(db, viewer, c.req.valid('param').id);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.get('/:pinId/likes', pinParams, async (c) => {
  await referenceablePinOf(
    c.get('db'),
    c.get('viewer'),
    c.req.valid('param').pinId
  );

  return c.body(null, 204);
});

app.post('/:pinId/like', pinParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, post } = await reactablePin(
    db,
    viewer,
    c.req.valid('param').pinId
  );

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, post, [
    { type: 'Pin', id: pin.id }
  ]);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete('/:pinId/like', pinParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, targets } = await reactablePin(
    db,
    viewer,
    c.req.valid('param').pinId
  );

  await unlike(db, viewer.id, ...targets);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post('/:pinId/comments', pinParams, jsonBody(commentInput), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, post } = await reactablePin(
    db,
    viewer,
    c.req.valid('param').pinId
  );

  await recordComment(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
    type: post.type,
    commentable: post,
    body: c.req.valid('json').comment
  });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.on(
  ['PUT', 'PATCH'],
  '/:pinId/comments/:id',
  ownCommentParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { pin, targets } = await reactablePin(db, viewer, params.pinId);

    await reviseComment(
      db,
      () =>
        ownComment(db, viewer.id, {
          commentables: targets,
          commentId: params.id
        }),
      { editorId: viewer.id, body: c.req.valid('json').comment }
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.delete('/:pinId/comments/:id', ownCommentParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const params = c.req.valid('param');
  const { pin, targets } = await reactablePin(db, viewer, params.pinId);

  await discardComment(
    db,
    () =>
      ownComment(db, viewer.id, {
        commentables: targets,
        commentId: params.id
      }),
    viewer.id
  );

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.get('/:pinId/comments/:commentId/likes', commentParams, async (c) => {
  await pinComment(c.get('db'), c.get('viewer'), c.req.valid('param'));

  return c.body(null, 204);
});

app.post('/:pinId/comments/:commentId/like', commentParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, comment } = await pinComment(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
    type: 'Comment',
    id: comment.id,
    userId: comment.userId
  });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete('/:pinId/comments/:commentId/like', commentParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, comment } = await pinComment(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, { type: 'Comment', id: comment.id });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

export default app;
