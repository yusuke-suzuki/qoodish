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
import { notes } from '../db/schema.ts';
import { ApiError } from '../errors.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../middleware/authenticate-user.ts';
import { newNoteInput, noteInput } from '../notes.ts';
import {
  discardPin,
  editablePinOf,
  ownNoteOnPin,
  referenceablePinOf,
  reviseNoteOnPin,
  reviseSharedPin,
  sharedPinInput,
  viewerPins,
  withdrawNote,
  writeNoteOnPin
} from '../pins.ts';
import { first } from '../routing.ts';
import { id, jsonBody, pathParams } from '../validation.ts';
import { isShownTo, type Viewer, visibleNote } from '../visibility.ts';
import { like, unlike } from '../votes.ts';

const noteId = id.optional();
const pinParams = pathParams(z.object({ pinId: id }));
const noteParams = pathParams(z.object({ pinId: id, noteId: id }));
const reactionParams = pathParams(z.object({ pinId: id, noteId }));
const ownCommentParams = pathParams(z.object({ pinId: id, noteId, id }));
const commentParams = pathParams(
  z.object({ pinId: id, noteId, commentId: id })
);

async function reactableNote(
  db: Database,
  viewer: Viewer,
  params: { pinId: number; noteId?: number }
) {
  const pin = await referenceablePinOf(db, viewer, params.pinId);
  const [note] = await db
    .select({ id: notes.id, userId: notes.userId })
    .from(notes)
    .where(
      and(
        eq(notes.pinId, pin.id),
        visibleNote(),
        params.noteId === undefined
          ? eq(notes.userId, pin.userId)
          : eq(notes.id, params.noteId)
      )
    );

  if (
    !note ||
    (note.userId !== pin.userId && !isShownTo(viewer, note.userId))
  ) {
    throw new ApiError('NotFound');
  }

  return { pin, note: { type: 'Note', ...note } } as const;
}

function ownNoteComment(
  db: Database,
  viewerId: number,
  note: { type: 'Note'; id: number },
  commentId: number
) {
  return () =>
    ownComment(db, viewerId, {
      type: note.type,
      commentableId: note.id,
      commentId
    });
}

async function noteComment(
  db: Database,
  viewer: Viewer,
  params: { pinId: number; noteId?: number; commentId: number }
) {
  const { pin, note } = await reactableNote(db, viewer, params);
  const comment = await interactableComment(db, viewer, {
    type: note.type,
    commentableId: note.id,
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

app.post('/:pinId/notes', pinParams, jsonBody(newNoteInput), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const readPin = () => editablePinOf(db, viewer, c.req.valid('param').pinId);
  const { body, imageIds } = c.req.valid('json');

  await writeNoteOnPin(db, readPin, {
    authorId: viewer.id,
    body,
    imageIds: imageIds ?? []
  });

  return c.json<Pin>(first(await viewerPins(db, viewer, [await readPin()])));
});

app.on(
  ['PUT', 'PATCH'],
  '/:pinId/notes/:noteId',
  noteParams,
  jsonBody(noteInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { body, imageIds } = c.req.valid('json');
    const readPin = () => referenceablePinOf(db, viewer, params.pinId);

    await reviseNoteOnPin(
      db,
      async () => ({
        pin: await readPin(),
        note: (await ownNoteOnPin(db, viewer.id, params, visibleNote())).note
      }),
      { editorId: viewer.id, body, imageIds }
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [await readPin()])));
  }
);

app.delete('/:pinId/notes/:noteId', noteParams, async (c) => {
  const db = c.get('db');

  await withdrawNote(
    db,
    await ownNoteOnPin(
      db,
      c.get('viewer').id,
      c.req.valid('param'),
      visibleNote()
    )
  );

  return c.body(null, 204);
});

app.post('/:pinId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, note);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post('/:pinId/notes/:noteId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, note);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete('/:pinId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, note);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete('/:pinId/notes/:noteId/like', reactionParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, note);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post(
  '/:pinId/comments',
  reactionParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

    await recordComment(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
      type: note.type,
      commentable: note,
      body: c.req.valid('json').comment
    });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.post(
  '/:pinId/notes/:noteId/comments',
  reactionParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

    await recordComment(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
      type: note.type,
      commentable: note,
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
    const { pin, note } = await reactableNote(db, viewer, params);

    await reviseComment(db, ownNoteComment(db, viewer.id, note, params.id), {
      editorId: viewer.id,
      body: c.req.valid('json').comment
    });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.on(
  ['PUT', 'PATCH'],
  '/:pinId/notes/:noteId/comments/:id',
  ownCommentParams,
  jsonBody(commentInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { pin, note } = await reactableNote(db, viewer, params);

    await reviseComment(db, ownNoteComment(db, viewer.id, note, params.id), {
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
  const { pin, note } = await reactableNote(db, viewer, params);

  await discardComment(
    db,
    ownNoteComment(db, viewer.id, note, params.id),
    viewer.id
  );

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete(
  '/:pinId/notes/:noteId/comments/:id',
  ownCommentParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { pin, note } = await reactableNote(db, viewer, params);

    await discardComment(
      db,
      ownNoteComment(db, viewer.id, note, params.id),
      viewer.id
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.get('/:pinId/comments/:commentId/likes', commentParams, async (c) => {
  await noteComment(c.get('db'), c.get('viewer'), c.req.valid('param'));

  return c.body(null, 204);
});

app.post('/:pinId/comments/:commentId/like', commentParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, comment } = await noteComment(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, {
    type: 'Comment',
    id: comment.id,
    userId: comment.userId
  });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post(
  '/:pinId/notes/:noteId/comments/:commentId/like',
  commentParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, comment } = await noteComment(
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
  const { pin, comment } = await noteComment(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, { type: 'Comment', id: comment.id });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete(
  '/:pinId/notes/:noteId/comments/:commentId/like',
  commentParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { pin, comment } = await noteComment(
      db,
      viewer,
      c.req.valid('param')
    );

    await unlike(db, viewer.id, { type: 'Comment', id: comment.id });

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

export default app;
