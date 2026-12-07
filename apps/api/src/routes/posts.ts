import type { ApiCursorPage, PostWithPin } from '@qoodish/api-contract';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { FEED_PER_PAGE, nextCursor } from '../cursor.ts';
import { posts } from '../db/schema.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../middleware/authenticate-user.ts';
import { viewerPostsWithPins } from '../pins.ts';
import { postsOnPins } from '../posts.ts';
import { feedPage, first } from '../routing.ts';
import { feedCursorQuery, id, pathParams } from '../validation.ts';
import {
  feedPost,
  referenceablePin,
  shownTo,
  visiblePost
} from '../visibility.ts';

const app = new Hono<ViewerEnv>();

app.use(authenticateUser);

app.get('/', feedCursorQuery, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await postsOnPins(
    db,
    feedPage(
      c.req.valid('query').cursor,
      posts.createdAt,
      posts.id,
      feedPost(viewer)
    )
  )
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(FEED_PER_PAGE);

  return c.json<ApiCursorPage<PostWithPin>>({
    data: await viewerPostsWithPins(db, viewer, rows),
    next_cursor: nextCursor(rows)
  });
});

app.get('/:id', pathParams(z.object({ id })), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await postsOnPins(
    db,
    and(
      eq(posts.id, c.req.valid('param').id),
      visiblePost(),
      shownTo(viewer, posts.userId),
      referenceablePin(viewer)
    )
  );

  return c.json<PostWithPin>(
    first(await viewerPostsWithPins(db, viewer, rows))
  );
});

export default app;
