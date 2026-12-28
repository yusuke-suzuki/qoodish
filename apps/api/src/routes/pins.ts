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
  removableComment,
  restorableComment,
  restoreComment,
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
  deletableNoteOnPin,
  discardPin,
  editablePinOf,
  ownNoteOnPin,
  referenceablePinOf,
  restoreNote,
  restorePin,
  reviseNoteOnPin,
  reviseSharedPin,
  sharedPinInput,
  viewerPins,
  withdrawNote,
  writeNoteOnPin
} from '../pins.ts';
import { first } from '../routing.ts';
import { id, jsonBody, pathParams } from '../validation.ts';
import { type Viewer, visibleNote } from '../visibility.ts';
import { like, unlike } from '../votes.ts';

const pinParams = pathParams(z.object({ pinId: id }));
const noteParams = pathParams(z.object({ pinId: id, noteId: id }));
const ownCommentParams = pathParams(z.object({ pinId: id, noteId: id, id }));
const commentParams = pathParams(
  z.object({ pinId: id, noteId: id, commentId: id })
);

async function reactableNote(
  db: Database,
  viewer: Viewer,
  params: { pinId: number; noteId: number }
) {
  const pin = await referenceablePinOf(db, viewer, params.pinId);
  const [note] = await db
    .select({ id: notes.id, userId: notes.userId })
    .from(notes)
    .where(
      and(eq(notes.pinId, pin.id), visibleNote(), eq(notes.id, params.noteId))
    );

  if (
    !note ||
    viewer.blockedBy.has(note.userId) ||
    viewer.blocking.has(note.userId)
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
  params: { pinId: number; noteId: number; commentId: number }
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

app.post('/:id/restore', pathParams(z.object({ id })), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const pinId = c.req.valid('param').id;

  await restorePin(db, viewer, pinId);

  return c.json<Pin>(
    first(
      await viewerPins(db, viewer, [
        await referenceablePinOf(db, viewer, pinId)
      ])
    )
  );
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
      {
        editorId: viewer.id,
        body,
        imageIds,
        ifMatch: c.req.header('If-Match')
      }
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [await readPin()])));
  }
);

app.delete('/:pinId/notes/:noteId', noteParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const params = c.req.valid('param');

  await withdrawNote(
    db,
    () => deletableNoteOnPin(db, viewer, params),
    viewer.id
  );

  return c.body(null, 204);
});

app.post('/:pinId/notes/:noteId/restore', noteParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const params = c.req.valid('param');

  await restoreNote(db, viewer, params);

  return c.json<Pin>(
    first(
      await viewerPins(db, viewer, [
        await referenceablePinOf(db, viewer, params.pinId)
      ])
    )
  );
});

app.post('/:pinId/notes/:noteId/like', noteParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

  await like(db, c.env.WEB_PUSH_QUEUE, viewer.id, note);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.delete('/:pinId/notes/:noteId/like', noteParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { pin, note } = await reactableNote(db, viewer, c.req.valid('param'));

  await unlike(db, viewer.id, note);

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post(
  '/:pinId/notes/:noteId/comments',
  noteParams,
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
      () =>
        removableComment(db, viewer.id, {
          type: note.type,
          commentableId: note.id,
          commentableAuthorId: note.userId,
          commentId: params.id
        }),
      viewer.id
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

app.post(
  '/:pinId/notes/:noteId/comments/:id/restore',
  ownCommentParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const { pin, note } = await reactableNote(db, viewer, params);

    await restoreComment(
      db,
      () =>
        restorableComment(db, viewer.id, {
          type: note.type,
          commentableId: note.id,
          commentableAuthorId: note.userId,
          commentId: params.id
        }),
      viewer.id
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
  }
);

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
