import type { ApiCursorPage, NoteWithPin } from '@qoodish/api-contract';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { FEED_PER_PAGE, nextCursor } from '../cursor.ts';
import { notes } from '../db/schema.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../middleware/authenticate-user.ts';
import { notesOnPins } from '../notes.ts';
import { viewerNotesWithPins } from '../pins.ts';
import { feedPage, first } from '../routing.ts';
import { feedCursorQuery, id, pathParams } from '../validation.ts';
import {
  feedNote,
  notBlockedBy,
  notBlocking,
  referenceablePin,
  visibleNote
} from '../visibility.ts';

const app = new Hono<ViewerEnv>();

app.use(authenticateUser);

app.get('/', feedCursorQuery, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await notesOnPins(
    db,
    feedPage(
      c.req.valid('query').cursor,
      notes.createdAt,
      notes.id,
      feedNote(viewer)
    )
  )
    .orderBy(desc(notes.createdAt), desc(notes.id))
    .limit(FEED_PER_PAGE);

  return c.json<ApiCursorPage<NoteWithPin>>({
    data: await viewerNotesWithPins(db, viewer, rows),
    next_cursor: nextCursor(rows)
  });
});

app.get('/:id', pathParams(z.object({ id })), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await notesOnPins(
    db,
    and(
      eq(notes.id, c.req.valid('param').id),
      visibleNote(),
      notBlocking(viewer, notes.userId),
      notBlockedBy(viewer, notes.userId),
      referenceablePin(viewer)
    )
  );

  return c.json<NoteWithPin>(
    first(await viewerNotesWithPins(db, viewer, rows))
  );
});

export default app;
