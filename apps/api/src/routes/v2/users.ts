import type { ApiCursorPage, Pin } from '@qoodish/api-contract';
import { and, eq, or } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { nextCursor } from '../../cursor.ts';
import { pins } from '../../db/schema.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../../middleware/authenticate-user.ts';
import { requireUser } from '../../middleware/require-user.ts';
import { latestNoteOfAuthorOnPin, postedPinsPage } from '../../notes.ts';
import { viewerPins } from '../../pins.ts';
import { feedCursorQuery, id, pathParams } from '../../validation.ts';
import { notBlockedBy, referenceablePin } from '../../visibility.ts';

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
        referenceablePin(viewer),
        or(eq(pins.userId, userId), notBlockedBy(viewer, pins.userId))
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
