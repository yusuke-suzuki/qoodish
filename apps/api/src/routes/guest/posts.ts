import type { ApiCursorPage, GuestPostWithPin } from '@qoodish/api-contract';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../app.ts';
import { FEED_PER_PAGE, nextCursor } from '../../cursor.ts';
import type { Database } from '../../db/client.ts';
import { posts } from '../../db/schema.ts';
import {
  distinctPins,
  guestPins,
  type PostOnPinRow,
  withPins
} from '../../pins.ts';
import { postsOnPins } from '../../posts.ts';
import { feedPage, first } from '../../routing.ts';
import { feedCursorQuery, id, pathParams } from '../../validation.ts';
import { publicPost } from '../../visibility.ts';

async function guestPostsWithPins(
  db: Database,
  rows: readonly PostOnPinRow[]
): Promise<GuestPostWithPin[]> {
  return withPins(
    rows,
    await guestPins(
      db,
      distinctPins(rows),
      rows.map(({ id }) => id)
    )
  );
}

const app = new Hono<AppEnv>();

app.get('/', feedCursorQuery, async (c) => {
  const db = c.get('db');
  const rows = await postsOnPins(
    db,
    feedPage(
      c.req.valid('query').cursor,
      posts.createdAt,
      posts.id,
      publicPost()
    )
  )
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(FEED_PER_PAGE);

  return c.json<ApiCursorPage<GuestPostWithPin>>({
    data: await guestPostsWithPins(db, rows),
    next_cursor: nextCursor(rows)
  });
});

app.get('/:id', pathParams(z.object({ id })), async (c) => {
  const db = c.get('db');
  const rows = await postsOnPins(
    db,
    and(eq(posts.id, c.req.valid('param').id), publicPost())
  );

  return c.json<GuestPostWithPin>(first(await guestPostsWithPins(db, rows)));
});

export default app;
