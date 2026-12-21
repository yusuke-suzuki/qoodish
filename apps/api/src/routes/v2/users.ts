import type { ApiCursorPage, Pin } from '@qoodish/api-contract';
import { and } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { nextCursor } from '../../cursor.ts';
import { notes } from '../../db/schema.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../../middleware/authenticate-user.ts';
import { requireUser } from '../../middleware/require-user.ts';
import { latestNoteOfAuthorOnPin, postedPinsPage } from '../../notes.ts';
import { viewerPins } from '../../pins.ts';
import { feedCursorQuery, id, pathParams } from '../../validation.ts';
import { referenceablePin, unblocked } from '../../visibility.ts';

const app = new Hono<ViewerEnv>();

app.use(authenticateUser);

app.get(
  '/:userId/pins',
  pathParams(z.object({ userId: id })),
  requireUser,
  feedCursorQuery,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { userId } = c.req.valid('param');
    const rows = await postedPinsPage(
      db,
      userId,
      c.req.valid('query').cursor,
      and(
        latestNoteOfAuthorOnPin(db),
        unblocked(viewer, notes.userId),
        referenceablePin(viewer)
      )
    );

    return c.json<ApiCursorPage<Pin>>({
      data: await viewerPins(
        db,
        viewer,
        rows.map((row) => row.pin)
      ),
      next_cursor: nextCursor(rows)
    });
  }
);

export default app;
