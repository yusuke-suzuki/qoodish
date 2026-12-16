import type {
  AppMap,
  Chapter,
  ChapterDetail,
  Coauthor,
  CoauthorshipInvitation,
  Journey,
  MapPermission,
  Pin,
  PinProperty,
  PinPropertyOption
} from '@qoodish/api-contract';
import { and, asc, desc, eq, exists, gt, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { bookmarkMap, unbookmarkMap } from '../bookmarks.ts';
import {
  createChapter,
  type JourneyRef,
  newChapterInput,
  viewerChapterDetails,
  viewerChapters
} from '../chapters.ts';
import { invitation, inviteCoauthor } from '../coauthorship-invitations.ts';
import {
  type Database,
  inIds,
  scalar,
  timestampAgo,
  uniqueIds
} from '../db/client.ts';
import { chapters, journeys, mapRevisions, maps, pins } from '../db/schema.ts';
import { encryptionSecrets } from '../encryption.ts';
import { ApiError } from '../errors.ts';
import { createJourney, journeyDetail, liveJourney } from '../journeys.ts';
import { mapsPermitting, publishedMapPermitting } from '../map-roles.ts';
import {
  createMap,
  discardMap,
  findMap,
  listedMaps,
  MAP_RETENTION_MS,
  type MapRow,
  mapInput,
  mapListQuery,
  newMapInput,
  pinPropertiesOf,
  removeCoauthor,
  restoreMap,
  reviseMap,
  viewerCoauthors,
  viewerMaps
} from '../maps.ts';
import {
  authenticateUser,
  type ViewerEnv
} from '../middleware/authenticate-user.ts';
import {
  createPinProperty,
  createPinPropertyOption,
  editablePinProperty,
  newPinPropertyInput,
  newPinPropertyOptionInput,
  pinPropertyDetail,
  pinPropertyInput,
  pinPropertyOptionDetail,
  pinPropertyOptionInput,
  publishedOption,
  restorePinProperty,
  restorePinPropertyOption,
  revisePinProperty,
  revisePinPropertyOption
} from '../pin-properties.ts';
import {
  createPin,
  editablePin,
  newPinInput,
  pinPropertyOptionsInput,
  reviseSharedPin,
  viewerPins
} from '../pins.ts';
import { first } from '../routing.ts';
import { findUser } from '../users.ts';
import { id, jsonBody, optionalId, pathParams } from '../validation.ts';
import {
  editableMap,
  mapPermittedTo,
  referenceableChapter,
  referenceableMap,
  referenceablePin,
  type Viewer,
  visible
} from '../visibility.ts';

const mapParams = pathParams(z.object({ mapId: id }));
const idParams = pathParams(z.object({ id }));
const coauthorParams = pathParams(z.object({ mapId: id, userId: id }));
const mapItemParams = pathParams(z.object({ mapId: id, id }));
const optionsParams = pathParams(z.object({ mapId: id, propertyId: id }));
const optionParams = pathParams(z.object({ mapId: id, propertyId: id, id }));

async function permittedMapRow(
  db: Database,
  viewer: Viewer,
  mapId: number,
  permission: MapPermission
): Promise<MapRow> {
  return first(
    await db
      .select()
      .from(maps)
      .where(and(mapPermittedTo(viewer.id, permission), eq(maps.id, mapId)))
  );
}

function editableMapRow(
  db: Database,
  viewer: Viewer,
  mapId: number
): Promise<MapRow> {
  return permittedMapRow(db, viewer, mapId, 'edit_map');
}

function editableMapId(db: Database, viewer: Viewer, mapId: number): SQL {
  return scalar(
    db
      .select({ id: maps.id })
      .from(maps)
      .where(and(editableMap(viewer), eq(maps.id, mapId)))
  );
}

const app = new Hono<ViewerEnv>();

app.use(authenticateUser);

app.get('/', mapListQuery, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await listedMaps(db, viewer, c.req.valid('query'));

  return c.json<AppMap[]>(await viewerMaps(db, viewer, rows));
});

app.get('/:id', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const map = first(
    await db
      .select()
      .from(maps)
      .where(
        and(referenceableMap(viewer), eq(maps.id, c.req.valid('param').id))
      )
  );

  return c.json<AppMap>(first(await viewerMaps(db, viewer, [map])));
});

app.get('/:mapId/pins', mapParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const rows = await db
    .select()
    .from(pins)
    .where(
      and(referenceablePin(viewer), eq(pins.mapId, c.req.valid('param').mapId))
    )
    .orderBy(desc(pins.createdAt), asc(pins.id));

  return c.json<Pin[]>(await viewerPins(db, viewer, rows));
});

app.get('/:mapId/coauthors', mapParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const [map] = await db
    .select({ id: maps.id, userId: maps.userId })
    .from(maps)
    .where(
      and(referenceableMap(viewer), eq(maps.id, c.req.valid('param').mapId))
    );

  return c.json<Coauthor[]>(map ? await viewerCoauthors(db, viewer, map) : []);
});

app.get('/:mapId/chapters', mapParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const map = await findMap(
    db,
    and(referenceableMap(viewer), eq(maps.id, c.req.valid('param').mapId))
  );
  const rows = await db
    .select()
    .from(chapters)
    .where(and(referenceableChapter(viewer), eq(chapters.mapId, map.id)))
    .orderBy(desc(chapters.createdAt), asc(chapters.id));

  return c.json<Chapter[]>(await viewerChapters(db, viewer, rows));
});

app.post(
  '/:mapId/chapters',
  mapParams,
  jsonBody(newChapterInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const { journey_id: journeyId, ...changes } = c.req.valid('json');

    if (journeyId === undefined) {
      throw new ApiError('NotFound');
    }

    const [mapRows, journeyRows] = await db.batch([
      db
        .select({ id: maps.id })
        .from(maps)
        .where(
          and(referenceableMap(viewer), eq(maps.id, c.req.valid('param').mapId))
        ),
      db
        .select({ id: journeys.id, mapId: journeys.mapId })
        .from(journeys)
        .where(
          and(
            inIds(journeys.id, uniqueIds([journeyId])),
            eq(journeys.userId, viewer.id),
            liveJourney()
          )
        )
    ]);
    const map = first(mapRows);
    const journey: JourneyRef | null =
      journeyId === null ? null : first(journeyRows);
    const chapterId = await createChapter(db, {
      userId: viewer.id,
      mapId: map.id,
      journey,
      changes
    });

    return c.json<ChapterDetail>(
      first(await viewerChapterDetails(db, viewer, eq(chapters.id, chapterId)))
    );
  }
);

app.get('/:mapId/pin_properties', mapParams, async (c) => {
  const db = c.get('db');
  const map = await findMap(
    db,
    and(
      referenceableMap(c.get('viewer')),
      eq(maps.id, c.req.valid('param').mapId)
    )
  );

  return c.json<PinProperty[]>(await pinPropertiesOf(db, map.id));
});

app.post('/', jsonBody(newMapInput), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const map = await createMap(db, viewer.id, c.req.valid('json'));

  return c.json<AppMap>(first(await viewerMaps(db, viewer, [map])));
});

app.on(['PUT', 'PATCH'], '/:id', idParams, jsonBody(mapInput), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const mapId = c.req.valid('param').id;

  await reviseMap(db, () => editableMapRow(db, viewer, mapId), {
    editorId: viewer.id,
    changes: c.req.valid('json')
  });

  const revised = first(await db.select().from(maps).where(eq(maps.id, mapId)));

  return c.json<AppMap>(first(await viewerMaps(db, viewer, [revised])));
});

app.delete('/:id', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const mapId = c.req.valid('param').id;

  await discardMap(
    db,
    async () =>
      first(
        await db
          .select()
          .from(maps)
          .where(
            and(
              eq(maps.id, mapId),
              publishedMapPermitting(viewer.id, 'delete_map')
            )
          )
      ),
    viewer.id
  );

  return c.body(null, 204);
});

function deletedMapBy(db: Database, userId: number): SQL {
  return exists(
    db
      .select({ id: mapRevisions.id })
      .from(mapRevisions)
      .where(
        and(
          eq(mapRevisions.id, maps.currentRevisionId),
          eq(mapRevisions.userId, userId),
          gt(mapRevisions.createdAt, timestampAgo(MAP_RETENTION_MS))
        )
      )
  );
}

app.post('/:id/restore', idParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const mapId = c.req.valid('param').id;

  await restoreMap(
    db,
    async () =>
      first(
        await db
          .select()
          .from(maps)
          .where(
            and(
              eq(maps.id, mapId),
              eq(maps.status, 'deleted'),
              visible(maps.id, 'Map'),
              mapsPermitting(viewer.id, 'delete_map'),
              deletedMapBy(db, viewer.id)
            )
          )
      ),
    viewer.id
  );

  const restored = first(
    await db.select().from(maps).where(eq(maps.id, mapId))
  );

  return c.json<AppMap>(first(await viewerMaps(db, viewer, [restored])));
});

app.delete('/:mapId/coauthors/:userId', coauthorParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const { mapId, userId } = c.req.valid('param');
  const leaving = userId === viewer.id;
  const map = await findMap(
    db,
    and(
      eq(maps.id, mapId),
      leaving ? undefined : mapsPermitting(viewer.id, 'remove_coauthors')
    )
  );

  await removeCoauthor(db, { mapId: map.id, userId });

  return c.body(null, 204);
});

app.post(
  '/:mapId/coauthorship_invitations',
  mapParams,
  jsonBody(
    z.object({
      user_id: z
        .union([z.number(), z.string()])
        .optional()
        .transform(optionalId)
    })
  ),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const map = await permittedMapRow(
      db,
      viewer,
      c.req.valid('param').mapId,
      'invite_coauthors'
    );
    const { user_id: inviteeId } = c.req.valid('json');

    if (inviteeId === undefined) {
      throw new ApiError('NotFound');
    }

    const invitee = await findUser(db, inviteeId);
    const invitationId = await inviteCoauthor(
      db,
      c.env.WEB_PUSH_QUEUE,
      viewer,
      {
        map,
        inviteeId: invitee.id
      }
    );

    return c.json<CoauthorshipInvitation>(await invitation(db, invitationId));
  }
);

app.post('/:mapId/bookmark', mapParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const map = await bookmarkMap(db, viewer.id, c.req.valid('param').mapId);

  return c.json<AppMap>(first(await viewerMaps(db, viewer, [map])));
});

app.delete('/:mapId/bookmark', mapParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const map = await unbookmarkMap(db, {
    userId: viewer.id,
    mapId: c.req.valid('param').mapId
  });

  return c.json<AppMap>(first(await viewerMaps(db, viewer, [map])));
});

app.post('/:mapId/pins', mapParams, jsonBody(newPinInput), async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const map = await editableMapRow(db, viewer, c.req.valid('param').mapId);
  const pin = await createPin(db, {
    mapId: map.id,
    userId: viewer.id,
    changes: c.req.valid('json')
  });

  return c.json<Pin>(first(await viewerPins(db, viewer, [pin])));
});

app.post('/:mapId/journeys', mapParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const map = await findMap(
    db,
    and(referenceableMap(viewer), eq(maps.id, c.req.valid('param').mapId))
  );
  const journeyId = await createJourney(db, {
    userId: viewer.id,
    mapId: map.id
  });

  return c.json<Journey>(
    await journeyDetail(
      db,
      eq(journeys.id, journeyId),
      encryptionSecrets(c.env)
    )
  );
});

app.put(
  '/:mapId/pins/:id/property_options',
  mapItemParams,
  jsonBody(pinPropertyOptionsInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const pinOnEditableMap = and(
      editablePin(viewer),
      eq(pins.id, params.id),
      eq(pins.mapId, editableMapId(db, viewer, params.mapId))
    );

    await reviseSharedPin(
      db,
      async () => first(await db.select().from(pins).where(pinOnEditableMap)),
      { editorId: viewer.id, changes: c.req.valid('json') }
    );

    const revised = first(
      await db.select().from(pins).where(eq(pins.id, params.id))
    );

    return c.json<Pin>(first(await viewerPins(db, viewer, [revised])));
  }
);

app.post(
  '/:mapId/pin_properties',
  mapParams,
  jsonBody(newPinPropertyInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const map = await editableMapRow(db, viewer, c.req.valid('param').mapId);
    const propertyId = await createPinProperty(db, {
      mapId: map.id,
      changes: c.req.valid('json')
    });

    return c.json<PinProperty>(await pinPropertyDetail(db, propertyId));
  }
);

app.on(
  ['PUT', 'PATCH'],
  '/:mapId/pin_properties/:id',
  mapItemParams,
  jsonBody(pinPropertyInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');

    await revisePinProperty(
      db,
      await editablePinProperty(db, {
        id: params.id,
        mapId: editableMapId(db, viewer, params.mapId)
      }),
      { changes: c.req.valid('json') }
    );

    return c.json<PinProperty>(await pinPropertyDetail(db, params.id));
  }
);

app.delete('/:mapId/pin_properties/:id', mapItemParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const params = c.req.valid('param');

  await revisePinProperty(
    db,
    await editablePinProperty(db, {
      id: params.id,
      mapId: editableMapId(db, viewer, params.mapId)
    }),
    { status: 'deleted' }
  );

  return c.body(null, 204);
});

app.post('/:mapId/pin_properties/:id/restore', mapItemParams, async (c) => {
  const db = c.get('db');
  const viewer = c.get('viewer');
  const params = c.req.valid('param');

  await restorePinProperty(db, {
    id: params.id,
    mapId: editableMapId(db, viewer, params.mapId)
  });

  return c.json<PinProperty>(await pinPropertyDetail(db, params.id));
});

function optionsProperty(
  db: Database,
  viewer: Viewer,
  params: { mapId: number; propertyId: number }
) {
  return editablePinProperty(db, {
    id: params.propertyId,
    mapId: editableMapId(db, viewer, params.mapId)
  });
}

async function editableOption(
  db: Database,
  viewer: Viewer,
  params: { mapId: number; propertyId: number; id: number }
) {
  const property = await optionsProperty(db, viewer, params);

  return publishedOption(db, { id: params.id, propertyId: property.id });
}

app.post(
  '/:mapId/pin_properties/:propertyId/options',
  optionsParams,
  jsonBody(newPinPropertyOptionInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const property = await optionsProperty(db, viewer, c.req.valid('param'));
    const optionId = await createPinPropertyOption(db, {
      propertyId: property.id,
      changes: c.req.valid('json')
    });

    return c.json<PinPropertyOption>(
      await pinPropertyOptionDetail(db, optionId)
    );
  }
);

app.on(
  ['PUT', 'PATCH'],
  '/:mapId/pin_properties/:propertyId/options/:id',
  optionParams,
  jsonBody(pinPropertyOptionInput),
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');

    await revisePinPropertyOption(
      db,
      await editableOption(db, viewer, params),
      { changes: c.req.valid('json') }
    );

    return c.json<PinPropertyOption>(
      await pinPropertyOptionDetail(db, params.id)
    );
  }
);

app.delete(
  '/:mapId/pin_properties/:propertyId/options/:id',
  optionParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');

    await revisePinPropertyOption(
      db,
      await editableOption(db, viewer, params),
      { status: 'deleted' }
    );

    return c.body(null, 204);
  }
);

app.post(
  '/:mapId/pin_properties/:propertyId/options/:id/restore',
  optionParams,
  async (c) => {
    const db = c.get('db');
    const viewer = c.get('viewer');
    const params = c.req.valid('param');
    const property = await optionsProperty(db, viewer, params);

    await restorePinPropertyOption(db, {
      id: params.id,
      propertyId: property.id
    });

    return c.json<PinPropertyOption>(
      await pinPropertyOptionDetail(db, params.id)
    );
  }
);

export default app;
