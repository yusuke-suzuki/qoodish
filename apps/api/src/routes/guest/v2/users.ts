import type { ApiCursorPage, GuestPin } from '@qoodish/api-contract';
import { and } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../../app.ts';
import { nextCursor } from '../../../cursor.ts';
import { latestNoteOfAuthorOnPin, postedPinsPage } from '../../../notes.ts';
import { guestPins } from '../../../pins.ts';
import { feedCursorQuery, id, pathParams } from '../../../validation.ts';
import { publicPin } from '../../../visibility.ts';

const app = new Hono<AppEnv>();

app.get(
  '/:userId/pins',
  pathParams(z.object({ userId: id })),
  feedCursorQuery,
  async (c) => {
    const db = c.get('db');
    const rows = await postedPinsPage(
      db,
      c.req.valid('param').userId,
      c.req.valid('query').cursor,
      and(latestNoteOfAuthorOnPin(db), publicPin())
    );

    return c.json<ApiCursorPage<GuestPin>>({
      data: await guestPins(
        db,
        rows.map((row) => row.pin)
      ),
      next_cursor: nextCursor(rows)
    });
  }
);

export default app;
