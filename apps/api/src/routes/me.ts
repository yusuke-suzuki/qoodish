import type {
  ApiCursorPage,
  AppMap,
  Chapter,
  ChapterContent,
  ChapterDetail,
  ChapterDraft,
  ChapterRevision,
  ChapterRevisionDetail,
  CoauthorshipInvitation,
  Journal,
  Journey,
  JourneyCheckin,
  JourneySummary,
  MapFeatureCollection,
  Milestone,
  NoteWithPin,
  Notification,
  Profile,
  WebPushPreferences
} from '@qoodish/api-contract';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  ne,
  not,
  notExists,
  type SQL,
  type SQLWrapper,
  sql
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  preferencesInput,
  profile,
  registerPushRegistration,
  unregisterPushRegistration,
  updateWebPush
} from '../accounts.ts';
import {
  CHAPTER_RETENTION_MS,
  chapterDraftInput,
  chapterEtag,
  chapterInput,
  chapterRevision,
  discardChapter,
  restoreChapter,
  restoreChapterRevision,
  reviseChapter,
  saveChapterDraft,
  viewerChapterDetails,
  viewerChapterDraft,
  viewerChapters
} from '../chapters.ts';
import {
  answerInvitation,
  invitation,
  receivedInvitations
} from '../coauthorship-invitations.ts';
import { nextCursor } from '../cursor.ts';
import { type Database, scalar, timestampAgo } from '../db/client.ts';
import {
  chapterRevisionImages,
  chapterRevisions,
  chapters,
  journalBookmarks,
  journals,
  maps
} from '../db/schema.ts';
import { encryptionSecrets } from '../encryption.ts';
import type { Env } from '../env.ts';
import { ApiError } from '../errors.ts';
import { assertIfMatch } from '../if-match.ts';
import { primaryImage } from '../images.ts';
import { journalInput, reviseJournal, viewerJournals } from '../journals.ts';
import {
  addMilestone,
  changeJourneyPeriod,
  checkinEtag,
  checkinInput,
  destroyJourney,
  discardCheckin,
  finishInput,
  finishJourney,
  type JourneyOwner,
  journeyCheckin,
  journeyDetail,
  journeyPeriodInput,
  journeySummaries,
  milestoneInput,
  newCheckinInput,
  ownedJourney,
  ownJourney,
  pathInput,
  recordCheckin,
  recordedCheckin,
  removeMilestone,
  restoreCheckin,
  restoreJourney,
  restoreMilestone,
  reviseCheckin,
  saveJourneyPath,
  startJourney
} from '../journeys.ts';
import { viewerMaps } from '../maps.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../middleware/authenticate-user.ts';
import { postedPinsPage } from '../notes.ts';
import { readNotification } from '../notifications.ts';
import { viewerNotesWithPins } from '../pins.ts';
import { first } from '../routing.ts';
import { profileInput, updateProfile } from '../users.ts';
import {
  feedCursorQuery,
  id,
  jsonBody,
  pathParams,
  queryParams
} from '../validation.ts';
import {
  bookmarkedBy,
  publicMap,
  referenceablePin,
  type Viewer,
  visible
} from '../visibility.ts';

const app = new Hono<ViewerEnv>();

app.use(authenticateUser);

const idParams = pathParams(z.object({ id }));

const pushRegistrationParams = pathParams(
  z.object({ fid: z.string().regex(/^[\w-]{22}$/) }),
  'BadRequest'
);

async function ownJournal(db: Database, viewer: Viewer): Promise<Journal> {
  return first(
    await viewerJournals(db, viewer, eq(journals.userId, viewer.id))
  );
}

app.get('/profile', async (c) =>
  c.json<Profile>(await profile(c.get('db'), c.get('viewer').id))
);

app.on(['PUT', 'PATCH'], '/profile', jsonBody(profileInput), async (c) => {
  const db = c.get('db');
  const userId = c.get('viewer').id;

  await updateProfile(db, userId, c.req.valid('json'));

  return c.json<Profile>(await profile(db, userId));
});

app.delete('/account', async (c) => {
  await c.env.ACCOUNT_DELETION.create({
    params: { id: c.get('viewer').id, uid: c.get('idToken').sub }
  });

  return c.body(null, 204);
});

app.get('/journal', async (c) =>
  c.json<Journal>(await ownJournal(c.get('db'), c.get('viewer')))
);

app.on(['PUT', 'PATCH'], '/journal', jsonBody(journalInput), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');

  await reviseJournal(db, viewer.id, c.req.valid('json'));

  return c.json<Journal>(await ownJournal(db, viewer));
});

app.on(
  ['PUT', 'PATCH'],
  '/preferences',
  jsonBody(preferencesInput),
  async (c) =>
    c.json<{ web_push: WebPushPreferences }>({
      web_push: await updateWebPush(
        c.get('db'),
        c.get('viewer').id,
        c.req.valid('json').web_push
      )
    })
);

app.put('/push-registrations/:fid', pushRegistrationParams, async (c) => {
  await registerPushRegistration(
    c.get('db'),
    c.get('viewer').id,
    c.req.valid('param').fid
  );

  return c.body(null, 204);
});

app.delete('/push-registrations/:fid', pushRegistrationParams, async (c) => {
  await unregisterPushRegistration(
    c.get('db'),
    c.get('viewer').id,
    c.req.valid('param').fid
  );

  return c.body(null, 204);
});

app.on(['PUT', 'PATCH'], '/notifications/:id', idParams, async (c) =>
  c.json<Notification>(
    await readNotification(
      c.get('db'),
      c.get('viewer'),
      c.req.valid('param').id
    )
  )
);

app.get('/notes', feedCursorQuery, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await postedPinsPage(
    db,
    viewer.id,
    c.req.valid('query').cursor,
    referenceablePin(viewer)
  );

  return c.json<ApiCursorPage<NoteWithPin>>({
    data: await viewerNotesWithPins(db, viewer, rows),
    next_cursor: nextCursor(rows)
  });
});

app.get('/maps', async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await db
    .select()
    .from(maps)
    .where(
      and(
        eq(maps.userId, viewer.id),
        eq(maps.status, 'published'),
        visible(maps.id, 'Map')
      )
    )
    .orderBy(desc(maps.createdAt), asc(maps.id));

  return c.json<AppMap[]>(await viewerMaps(db, viewer, rows));
});

function ownChapters(userId: number): SQL | undefined {
  return and(eq(chapters.userId, userId), ne(chapters.status, 'deleted'));
}

app.get('/chapters', async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await db
    .select()
    .from(chapters)
    .where(ownChapters(viewer.id))
    .orderBy(desc(chapters.createdAt), asc(chapters.id));

  return c.json<Chapter[]>(await viewerChapters(db, viewer, rows));
});

app.get('/chapters/:id', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const chapterId = c.req.valid('param').id;

  const { currentRevisionId } = await ownChapter(db, viewer, chapterId);

  c.header('ETag', chapterEtag({ currentRevisionId, draftRevisionId: null }));

  return c.json<ChapterDetail>(
    first(
      await viewerChapterDetails(
        db,
        viewer,
        and(ownChapters(viewer.id), eq(chapters.id, chapterId))
      )
    )
  );
});

async function ownChapter(
  db: Database,
  viewer: Viewer,
  chapterId: number,
  ifMatch?: string
) {
  const chapter = first(
    await db
      .select()
      .from(chapters)
      .where(and(ownChapters(viewer.id), eq(chapters.id, chapterId)))
  );

  assertIfMatch(ifMatch, chapterEtag(chapter));

  return chapter;
}

app.on(
  ['PUT', 'PATCH'],
  '/chapters/:id',
  idParams,
  jsonBody(chapterInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const chapterId = c.req.valid('param').id;
    const changes = c.req.valid('json');
    const ifMatch = c.req.header('If-Match');

    const etag = await reviseChapter(
      db,
      c.env.WEB_PUSH_QUEUE,
      async () => {
        const chapter = await ownChapter(db, viewer, chapterId, ifMatch);

        if (
          chapter.draftRevisionId !== null &&
          (changes.status === undefined || ifMatch === undefined)
        ) {
          throw new ApiError('Conflict');
        }

        return chapter;
      },
      { editor: viewer, changes }
    );

    c.header('ETag', etag);

    return c.json<ChapterDetail>(
      first(
        await viewerChapterDetails(
          db,
          viewer,
          and(eq(chapters.userId, viewer.id), eq(chapters.id, chapterId))
        )
      )
    );
  }
);

app.get('/chapters/:id/draft', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const chapter = await ownChapter(db, viewer, c.req.valid('param').id);

  c.header('ETag', chapterEtag(chapter));

  return c.json<ChapterDraft>(await viewerChapterDraft(db, viewer, chapter));
});

app.on(
  ['PUT', 'PATCH'],
  '/chapters/:id/draft',
  idParams,
  jsonBody(chapterDraftInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const chapterId = c.req.valid('param').id;

    const etag = await saveChapterDraft(
      db,
      () => ownChapter(db, viewer, chapterId, c.req.header('If-Match')),
      { editorId: viewer.id, changes: c.req.valid('json') }
    );

    c.header('ETag', etag);

    return c.json<ChapterDraft>(
      await viewerChapterDraft(
        db,
        viewer,
        await ownChapter(db, viewer, chapterId)
      )
    );
  }
);

function revisionImageIds(db: Database, revisionId: SQLWrapper) {
  const ordered = db
    .select({ imageId: chapterRevisionImages.imageId })
    .from(chapterRevisionImages)
    .where(eq(chapterRevisionImages.chapterRevisionId, revisionId))
    .orderBy(asc(chapterRevisionImages.imageId))
    .as('ordered_images');

  return db
    .select({
      ids: sql<string>`json_group_array(${ordered.imageId})`.as('ids')
    })
    .from(ordered);
}

async function chapterRevisionList(
  db: Database,
  chapterId: number
): Promise<ChapterRevision[]> {
  const revisions = db
    .select({
      id: chapterRevisions.id,
      status: chapterRevisions.status,
      updatedAt: chapterRevisions.updatedAt,
      previousStatus:
        sql<string>`lag(${chapterRevisions.status}) OVER (ORDER BY ${chapterRevisions.id})`.as(
          'previous_status'
        )
    })
    .from(chapterRevisions)
    .where(eq(chapterRevisions.chapterId, chapterId))
    .as('revisions');
  const written = db
    .select({
      id: revisions.id,
      status: revisions.status,
      updatedAt: revisions.updatedAt,
      previousId:
        sql<number>`lag(${revisions.id}) OVER (ORDER BY ${revisions.id})`.as(
          'previous_id'
        )
    })
    .from(revisions)
    .where(
      and(
        ne(revisions.status, 'deleted'),
        not(
          and(
            eq(revisions.status, 'published'),
            sql`${revisions.previousStatus} IS 'deleted'`
          ) as SQL
        )
      )
    )
    .as('written');
  const current = alias(chapterRevisions, 'current');
  const previous = alias(chapterRevisions, 'previous');
  const rows = await db
    .select({
      id: written.id,
      status: written.status,
      updatedAt: written.updatedAt,
      edited: notExists(
        db
          .select({ id: current.id })
          .from(current)
          .innerJoin(previous, eq(previous.id, written.previousId))
          .where(
            and(
              eq(current.id, written.id),
              eq(current.title, previous.title),
              eq(current.content, previous.content),
              eq(current.mapFeatures, previous.mapFeatures),
              eq(
                scalar(revisionImageIds(db, current.id)),
                scalar(revisionImageIds(db, previous.id))
              )
            )
          )
      )
        .mapWith(Boolean)
        .as('edited')
    })
    .from(written)
    .orderBy(asc(written.id));

  return rows
    .reduce<ChapterRevision[]>(
      (versions, { id, status, updatedAt, edited }) => {
        const version = {
          id,
          published: status === 'published',
          updated_at: updatedAt
        };

        if (edited) {
          versions.push(version);
        } else if (version.published && !versions.at(-1)?.published) {
          versions.splice(-1, 1, version);
        }

        return versions;
      },
      []
    )
    .reverse();
}

app.get('/chapters/:id/revisions', idParams, async (c) => {
  const db = c.get('db');
  const chapter = await ownChapter(
    db,
    c.get('viewer'),
    c.req.valid('param').id
  );

  return c.json<ChapterRevision[]>(await chapterRevisionList(db, chapter.id));
});

const chapterRevisionParams = pathParams(z.object({ chapterId: id, id }));

function chapterRevisionDetail({
  revision,
  images: revisionImages
}: Awaited<ReturnType<typeof chapterRevision>>): ChapterRevisionDetail {
  return {
    id: revision.id,
    title: revision.title,
    content: JSON.parse(revision.content) as ChapterContent,
    map_features: JSON.parse(revision.mapFeatures) as MapFeatureCollection,
    ...primaryImage(revisionImages[0]?.url),
    updated_at: revision.updatedAt
  };
}

app.get(
  '/chapters/:chapterId/revisions/:id',
  chapterRevisionParams,
  async (c) => {
    const db = c.get('db');
    const { chapterId, id: revisionId } = c.req.valid('param');
    const chapter = await ownChapter(db, c.get('viewer'), chapterId);

    return c.json<ChapterRevisionDetail>(
      chapterRevisionDetail(await chapterRevision(db, chapter.id, revisionId))
    );
  }
);

app.post(
  '/chapters/:chapterId/revisions/:id/restore',
  chapterRevisionParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { chapterId, id: revisionId } = c.req.valid('param');

    const etag = await restoreChapterRevision(
      db,
      () => ownChapter(db, viewer, chapterId, c.req.header('If-Match')),
      { editorId: viewer.id, revisionId }
    );

    c.header('ETag', etag);

    return c.json<ChapterDraft>(
      await viewerChapterDraft(
        db,
        viewer,
        await ownChapter(db, viewer, chapterId)
      )
    );
  }
);

app.delete('/chapters/:id', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const chapterId = c.req.valid('param').id;

  await discardChapter(
    db,
    () => ownChapter(db, viewer, chapterId, c.req.header('If-Match')),
    viewer.id
  );

  return c.body(null, 204);
});

app.post('/chapters/:id/restore', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const chapterId = c.req.valid('param').id;

  await restoreChapter(
    db,
    async () =>
      first(
        await db
          .select()
          .from(chapters)
          .where(
            and(
              eq(chapters.userId, viewer.id),
              eq(chapters.status, 'deleted'),
              eq(chapters.id, chapterId),
              exists(
                db
                  .select({ id: chapterRevisions.id })
                  .from(chapterRevisions)
                  .where(
                    and(
                      eq(chapterRevisions.id, chapters.currentRevisionId),
                      gt(
                        chapterRevisions.createdAt,
                        timestampAgo(CHAPTER_RETENTION_MS)
                      )
                    )
                  )
              )
            )
          )
      ),
    viewer
  );

  return c.json<ChapterDetail>(
    first(
      await viewerChapterDetails(
        db,
        viewer,
        and(ownChapters(viewer.id), eq(chapters.id, chapterId))
      )
    )
  );
});

app.get(
  '/coauthorship_invitations',
  queryParams(
    z.object({ status: z.enum(['pending', 'accepted']).default('pending') })
  ),
  async (c) =>
    c.json<CoauthorshipInvitation[]>(
      await receivedInvitations(
        c.get('db'),
        c.get('viewer'),
        c.req.valid('query').status
      )
    )
);

app.post(
  '/coauthorship_invitations/:id/:answer{accept|decline}',
  pathParams(z.object({ id, answer: z.enum(['accept', 'decline']) })),
  async (c) => {
    const db = c.get('db');
    const { id: invitationId, answer } = c.req.valid('param');

    await answerInvitation(
      db,
      c.env.WEB_PUSH_QUEUE,
      { inviteeId: c.get('viewer').id, id: invitationId },
      answer === 'accept' ? 'accepted' : 'declined'
    );

    return c.json<CoauthorshipInvitation>(await invitation(db, invitationId));
  }
);

app.get('/journeys', async (c) =>
  c.json<JourneySummary[]>(
    await journeySummaries(c.get('db'), c.get('viewer').id)
  )
);

function ownJourneyDetail(
  db: Database,
  env: Env,
  owner: JourneyOwner
): Promise<Journey> {
  return journeyDetail(db, ownedJourney(owner), encryptionSecrets(env));
}

const journeyParams = pathParams(z.object({ journeyId: id }));
const journeyChildParams = pathParams(z.object({ journeyId: id, id }));

app.get('/journeys/:id', idParams, async (c) =>
  c.json<Journey>(
    await ownJourneyDetail(c.get('db'), c.env, {
      userId: c.get('viewer').id,
      journeyId: c.req.valid('param').id
    })
  )
);

app.put(
  '/journeys/:id/period',
  idParams,
  jsonBody(journeyPeriodInput),
  async (c) => {
    const db = c.get('db');
    const owner = {
      userId: c.get('viewer').id,
      journeyId: c.req.valid('param').id
    };

    await changeJourneyPeriod(db, owner, c.req.valid('json'));

    return c.json<Journey>(await ownJourneyDetail(db, c.env, owner));
  }
);

app.delete('/journeys/:id', idParams, async (c) => {
  await destroyJourney(c.get('db'), {
    userId: c.get('viewer').id,
    journeyId: c.req.valid('param').id
  });

  return c.body(null, 204);
});

app.post('/journeys/:id/restore', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const owner = { userId: viewer.id, journeyId: c.req.valid('param').id };

  await restoreJourney(db, viewer, owner.journeyId);

  return c.json<Journey>(await ownJourneyDetail(db, c.env, owner));
});

app.post('/journeys/:id/start', idParams, async (c) => {
  const db = c.get('db');
  const owner = {
    userId: c.get('viewer').id,
    journeyId: c.req.valid('param').id
  };

  await startJourney(db, owner);

  return c.json<Journey>(await ownJourneyDetail(db, c.env, owner));
});

app.post('/journeys/:id/finish', idParams, jsonBody(finishInput), async (c) => {
  const db = c.get('db');
  const owner = {
    userId: c.get('viewer').id,
    journeyId: c.req.valid('param').id
  };

  await finishJourney(db, owner, {
    encodedPath: c.req.valid('json').encoded_path,
    secrets: encryptionSecrets(c.env)
  });

  return c.json<Journey>(await ownJourneyDetail(db, c.env, owner));
});

app.put('/journeys/:id/path', idParams, jsonBody(pathInput), async (c) => {
  await saveJourneyPath(
    c.get('db'),
    { userId: c.get('viewer').id, journeyId: c.req.valid('param').id },
    {
      encodedPath: c.req.valid('json').encoded_path,
      recordedAt: c.req.valid('json').recorded_at,
      secrets: encryptionSecrets(c.env)
    }
  );

  return c.body(null, 204);
});

app.post(
  '/journeys/:journeyId/milestones',
  journeyParams,
  jsonBody(milestoneInput),
  async (c) => {
    const viewer = c.get('viewer');

    return c.json<Milestone>(
      await addMilestone(c.get('db'), viewer, {
        owner: { userId: viewer.id, journeyId: c.req.valid('param').journeyId },
        pinId: c.req.valid('json').pin_id
      })
    );
  }
);

app.delete(
  '/journeys/:journeyId/milestones/:id',
  journeyChildParams,
  async (c) => {
    const { journeyId, id: milestoneId } = c.req.valid('param');

    await removeMilestone(c.get('db'), {
      userId: c.get('viewer').id,
      journeyId,
      milestoneId
    });

    return c.body(null, 204);
  }
);

app.post(
  '/journeys/:journeyId/milestones/:id/restore',
  journeyChildParams,
  async (c) => {
    const { journeyId, id: milestoneId } = c.req.valid('param');

    return c.json<Milestone>(
      await restoreMilestone(c.get('db'), c.get('viewer'), {
        userId: c.get('viewer').id,
        journeyId,
        milestoneId
      })
    );
  }
);

app.post(
  '/journeys/:journeyId/checkins',
  journeyParams,
  jsonBody(newCheckinInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const checkinId = await recordCheckin(db, viewer, {
      owner: { userId: viewer.id, journeyId: c.req.valid('param').journeyId },
      changes: c.req.valid('json')
    });

    return c.json<JourneyCheckin>(await journeyCheckin(db, checkinId));
  }
);

app.on(
  ['PUT', 'PATCH'],
  '/journeys/:journeyId/checkins/:id',
  journeyChildParams,
  jsonBody(checkinInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { journeyId, id: checkinId } = c.req.valid('param');
    const journey = await ownJourney(db, { userId: viewer.id, journeyId });

    await reviseCheckin(
      db,
      async () => {
        const checkin = await recordedCheckin(db, {
          journeyId: journey.id,
          checkinId
        });

        assertIfMatch(c.req.header('If-Match'), checkinEtag(checkin));

        return checkin;
      },
      { journey, viewer, changes: c.req.valid('json') }
    );

    return c.json<JourneyCheckin>(await journeyCheckin(db, checkinId));
  }
);

app.delete(
  '/journeys/:journeyId/checkins/:id',
  journeyChildParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { journeyId, id: checkinId } = c.req.valid('param');
    const journey = await ownJourney(db, { userId: viewer.id, journeyId });

    await discardCheckin(
      db,
      await recordedCheckin(db, { journeyId: journey.id, checkinId })
    );

    return c.body(null, 204);
  }
);

app.post(
  '/journeys/:journeyId/checkins/:id/restore',
  journeyChildParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { journeyId, id: checkinId } = c.req.valid('param');
    const journey = await ownJourney(db, { userId: viewer.id, journeyId });

    await restoreCheckin(db, { journeyId: journey.id, checkinId });

    return c.json<JourneyCheckin>(await journeyCheckin(db, checkinId));
  }
);

app.get('/bookmarks/maps', async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await db
    .select()
    .from(maps)
    .where(and(publicMap(), inArray(maps.id, bookmarkedBy(viewer))))
    .orderBy(desc(maps.createdAt), asc(maps.id));

  return c.json<AppMap[]>(await viewerMaps(db, viewer, rows));
});

app.get('/bookmarks/journals', async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');

  return c.json<Journal[]>(
    await viewerJournals(
      db,
      viewer,
      inArray(
        journals.id,
        db
          .select({ id: journalBookmarks.journalId })
          .from(journalBookmarks)
          .where(eq(journalBookmarks.userId, viewer.id))
      )
    )
  );
});

export default app;
