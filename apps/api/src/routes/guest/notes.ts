import type { ApiCursorPage, GuestNoteWithPin } from '@qoodish/api-contract';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../app.ts';
import { FEED_PER_PAGE, nextCursor } from '../../cursor.ts';
import { notes } from '../../db/schema.ts';
import { notesOnPins } from '../../notes.ts';
import { guestNotesWithPins } from '../../pins.ts';
import { feedPage, first } from '../../routing.ts';
import { feedCursorQuery, id, pathParams } from '../../validation.ts';
import { publicNote } from '../../visibility.ts';

const app = new Hono<AppEnv>();

app.get('/', feedCursorQuery, async (c) => {
  const db = c.get('db');
  const rows = await notesOnPins(
    db,
    feedPage(
      c.req.valid('query').cursor,
      notes.createdAt,
      notes.id,
      publicNote()
    )
  )
    .orderBy(desc(notes.createdAt), desc(notes.id))
    .limit(FEED_PER_PAGE);

  return c.json<ApiCursorPage<GuestNoteWithPin>>({
    data: await guestNotesWithPins(db, rows),
    next_cursor: nextCursor(rows)
  });
});

app.get('/:id', pathParams(z.object({ id })), async (c) => {
  const db = c.get('db');
  const rows = await notesOnPins(
    db,
    and(eq(notes.id, c.req.valid('param').id), publicNote())
  );

  return c.json<GuestNoteWithPin>(first(await guestNotesWithPins(db, rows)));
});

export default app;
