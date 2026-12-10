import type {
  ApiCursorPage,
  ModeratedAccount,
  NotificationGroup,
  Pin
} from '@qoodish/api-contract';
import { and, eq, or } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { blockedAccounts, mutedAccounts } from '../../accounts.ts';
import { nextCursor } from '../../cursor.ts';
import { pins } from '../../db/schema.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../../middleware/authenticate-user.ts';
import { latestNoteOfAuthorOnPin, postedPinsPage } from '../../notes.ts';
import { notificationGroups } from '../../notifications.ts';
import { viewerPins } from '../../pins.ts';
import { present } from '../../routing.ts';
import { feedCursorQuery, optionalId, queryParams } from '../../validation.ts';
import { referenceablePin, shownPin } from '../../visibility.ts';

const FALSE_PARAMS = new Set(['0', 'f', 'F', 'false', 'FALSE', 'off', 'OFF']);

const pageCursor = z
  .string()
  .optional()
  .transform((param) => (present(param) ? (optionalId(param) ?? 0) : null));

const pageQuery = queryParams(z.object({ cursor: pageCursor }));

const app = new Hono<ViewerEnv>();

app.use(authenticateUser);

app.get(
  '/notifications',
  queryParams(
    z
      .object({ cursor: pageCursor, read: z.string().optional() })
      .transform(({ cursor, read }) => ({
        cursor,
        unread: read !== undefined && FALSE_PARAMS.has(read)
      }))
  ),
  async (c) =>
    c.json<ApiCursorPage<NotificationGroup>>(
      await notificationGroups(
        c.get('db'),
        c.get('viewer'),
        c.req.valid('query')
      )
    )
);

app.get('/pins', feedCursorQuery, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await postedPinsPage(
    db,
    viewer.id,
    c.req.valid('query').cursor,
    and(
      latestNoteOfAuthorOnPin(db),
      shownPin(),
      or(eq(pins.userId, viewer.id), referenceablePin(viewer))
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
});

app.get('/blocks', pageQuery, async (c) =>
  c.json<ApiCursorPage<ModeratedAccount>>(
    await blockedAccounts(
      c.get('db'),
      c.get('viewer').id,
      c.req.valid('query').cursor
    )
  )
);

app.get('/mutes', pageQuery, async (c) =>
  c.json<ApiCursorPage<ModeratedAccount>>(
    await mutedAccounts(
      c.get('db'),
      c.get('viewer').id,
      c.req.valid('query').cursor
    )
  )
);

export default app;
