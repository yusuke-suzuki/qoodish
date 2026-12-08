import type { Pin } from '@qoodish/api-contract';
import { and, eq } from 'drizzle-orm';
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
import { posts } from '../db/schema.ts';
import { ApiError } from '../errors.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../middleware/authenticate-user.ts';
import {
  discardPin,
  editablePinOf,
  ownPostOnPin,
  postOnPin,
  referenceablePinOf,
  revisePostOnPin,
  reviseSharedPin,
  sharedPinInput,
  viewerPins,
  withdrawPost
} from '../pins.ts';
import { newPostInput, postInput } from '../posts.ts';
import { first } from '../routing.ts';
import { id, jsonBody, pathParams } from '../validation.ts';
import { isShownTo, type Viewer, visiblePost } from '../visibility.ts';
import { like, unlike } from '../votes.ts';

const postId = id.optional();
const pinParams = pathParams(z.object({ pinId: id }));
const postParams = pathParams(z.object({ pinId: id, postId: id }));
const reactionParams = pathParams(z.object({ pinId: id, postId }));
const ownCommentParams = pathParams(z.object({ pinId: id, postId, id }));
const commentParams = pathParams(
  z.object({ pinId: id, postId, commentId: id })
);

async function reactablePost(
  db: Database,
  viewer: Viewer,
  params: { pinId: number; postId?: number }
) {
  const pin = await referenceablePinOf(db, viewer, params.pinId);
  const [post] = await db
    .select({ id: posts.id, userId: posts.userId })
    .from(posts)
    .where(
      and(
        eq(posts.pinId, pin.id),
        visiblePost(),
        params.postId === undefined
          ? eq(posts.userId, pin.userId)
          : eq(posts.id, params.postId)
      )
    );

  if (
    !post ||
    (post.userId !== pin.userId && !isShownTo(viewer, post.userId))
  ) {
    throw new ApiError('NotFound');
  }

  return { pin, post: { type: 'Post', ...post } } as const;
}

function ownPostComment(
  db: Database,
  viewerId: number,
  post: { type: 'Post'; id: number },
  commentId: number
) {
  return () =>
    ownComment(db, viewerId, {
      type: post.type,
      commentableId: post.id,
      commentId
    });
}

async function postComment(
  db: Database,
  viewer: Viewer,
  params: { pinId: number; postId?: number; commentId: number }
) {
  const { pin, post } = await reactablePost(db, viewer, params);
  const comment = await interactableComment(db, viewer, {
    type: post.type,
    commentableId: post.id,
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

app.patch(
  '/:id',
  pathParams(z.object({ id })),
  jsonBody(sharedPinInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const pinId = c.req.valid('param').id;

    await reviseSharedPin(db, () => editablePinOf(db, viewer, pinId), {
      editorId: viewer.id,
      changes: c.req.valid('json')
    });

    const revised = await referenceablePinOf(db, viewer, pinId);

    return c.json<Pin>(first(await viewerPins(db, viewer, [revised])));
  }
);

app.delete('/:id', pathParams(z.object({ id })), async (c) => {
  await discardPin(c.get('db'), c.get('viewer'), c.req.valid('param').id);

  return c.body(null, 204);
});

app.get('/:pinId/likes', pinParams, async (c) => {
  await referenceablePinOf(
    c.get('db'),
    c.get('viewer'),
    c.req.valid('param').pinId
  );

  return c.body(null, 204);
});

app.post('/:pinId/posts', pinParams, jsonBody(newPostInput), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const readPin = () => editablePinOf(db, viewer, c.req.valid('param').pinId);
  const { body, imageIds } = c.req.valid('json');

  await postOnPin(db, readPin, {
    authorId: viewer.id,
    body,
    imageIds: imageIds ?? []
  });

  return c.json<Pin>(first(await viewerPins(db, viewer, [await readPin()])));
});

app.on(
  ['PUT', 'PATCH'],
  '/:pinId/posts/:postId',
  postParams,
  jsonBody(postInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { body, imageIds } = c.req.valid('json');
    const readPin = () => referenceablePinOf(db, viewer, params.pinId);

    await revisePostOnPin(
      db,
      async () => ({
        pin: await readPin(),
        post: (await ownPostOnPin(db, viewer.id, params, visiblePost())).post
      }),
      { editorId: viewer.id, body, imageIds }
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [await readPin()])));
  }
);

app.delete('/:pinId/posts/:postId', postParams, async (c) => {
  const db = c.get('db');

  await withdrawPost(
    db,
    await ownPostOnPin(
      db,
      c.get('viewer').id,
      c.req.valid('param'),
      visiblePost()
    )
  );

  return c.body(null, 204);
});

app.post('/:pinId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, post } = await reactablePost(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, post);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post('/:pinId/posts/:postId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, post } = await reactablePost(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, post);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete('/:pinId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, post } = await reactablePost(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, post);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete('/:pinId/posts/:postId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, post } = await reactablePost(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, post);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post(
  '/:pinId/comments',
  reactionParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, post } = await reactablePost(db, viewer, c.req.valid('param'));

    await recordComment(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
      type: post.type,
      commentable: post,
      body: c.req.valid('json').comment
    });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.post(
  '/:pinId/posts/:postId/comments',
  reactionParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, post } = await reactablePost(db, viewer, c.req.valid('param'));

    await recordComment(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
      type: post.type,
      commentable: post,
      body: c.req.valid('json').comment
    });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.on(
  ['PUT', 'PATCH'],
  '/:pinId/comments/:id',
  ownCommentParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { pin, post } = await reactablePost(db, viewer, params);

    await reviseComment(db, ownPostComment(db, viewer.id, post, params.id), {
      editorId: viewer.id,
      body: c.req.valid('json').comment
    });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.on(
  ['PUT', 'PATCH'],
  '/:pinId/posts/:postId/comments/:id',
  ownCommentParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { pin, post } = await reactablePost(db, viewer, params);

    await reviseComment(db, ownPostComment(db, viewer.id, post, params.id), {
      editorId: viewer.id,
      body: c.req.valid('json').comment
    });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.delete('/:pinId/comments/:id', ownCommentParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const params = c.req.valid('param');
  const { pin, post } = await reactablePost(db, viewer, params);

  await discardComment(
    db,
    ownPostComment(db, viewer.id, post, params.id),
    viewer.id
  );

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete(
  '/:pinId/posts/:postId/comments/:id',
  ownCommentParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { pin, post } = await reactablePost(db, viewer, params);

    await discardComment(
      db,
      ownPostComment(db, viewer.id, post, params.id),
      viewer.id
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.get('/:pinId/comments/:commentId/likes', commentParams, async (c) => {
  await postComment(c.get('db'), c.get('viewer'), c.req.valid('param'));

  return c.body(null, 204);
});

app.post('/:pinId/comments/:commentId/like', commentParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, comment } = await postComment(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
    type: 'Comment',
    id: comment.id,
    userId: comment.userId
  });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post(
  '/:pinId/posts/:postId/comments/:commentId/like',
  commentParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, comment } = await postComment(
      db,
      viewer,
      c.req.valid('param')
    );

    await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
      type: 'Comment',
      id: comment.id,
      userId: comment.userId
    });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.delete('/:pinId/comments/:commentId/like', commentParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, comment } = await postComment(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, { type: 'Comment', id: comment.id });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete(
  '/:pinId/posts/:postId/comments/:commentId/like',
  commentParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, comment } = await postComment(
      db,
      viewer,
      c.req.valid('param')
    );

    await unlike(db, viewer.id, { type: 'Comment', id: comment.id });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

export default app;
