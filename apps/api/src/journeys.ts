import type {
  ChapterStatus,
  Image,
  Journey,
  JourneyChapterRef,
  JourneyCheckin,
  JourneySummary,
  MapRef,
  Milestone
} from '@qoodish/api-contract';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  ne,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql
} from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { detachJourneys } from './chapters.ts';
import {
  changedColumns,
  chunks,
  currentTimestamp,
  type Database,
  generatedId,
  inIds,
  reviseUntilCurrent,
  scalar,
  selected,
  timestampAgo
} from './db/client.ts';
import {
  chapters,
  images,
  journeyCheckinDeletions,
  journeyCheckinImages,
  journeyCheckinRestorations,
  journeyCheckins,
  journeyDeletions,
  journeyRestorations,
  journeys,
  maps,
  milestoneDeletions,
  milestoneRestorations,
  milestones,
  pins
} from './db/schema.ts';
import {
  decryptAttribute,
  type EncryptionSecrets,
  encryptAttribute
} from './encryption.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';
import {
  image,
  imageOwnersQuery,
  sameIds,
  unownedImageErrors,
  unownedImages
} from './images.ts';
import { type PinRow, referenceablePinQuery } from './pins.ts';
import { first, present } from './routing.ts';
import { characters, withoutCarriageReturns } from './text.ts';
import { parseTimestamp } from './timestamps.ts';
import { imageIds, optionalId } from './validation.ts';
import {
  referenceableMap,
  referenceablePin,
  type Viewer
} from './visibility.ts';

const ENCODED_PATH_LIMIT = 1_000_000;
const CHECKIN_NOTE_LIMIT = 2_000;
const CHECKIN_IMAGE_LIMIT = 4;
const IMAGES_PER_INSERT = 10;
const CLIENT_CLOCK_SKEW_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const JOURNEY_RETENTION_MS = 30 * DAY_MS;
const MILESTONE_RETENTION_MS = DAY_MS;
const CHECKIN_RETENTION_MS = DAY_MS;

const qb = new QueryBuilder();

export type JourneyRecord = typeof journeys.$inferSelect;

export type JourneyOwner = { userId: number; journeyId: number };

type CheckinRow = typeof journeyCheckins.$inferSelect;

type CheckinSpot = {
  pinId: number | null;
  name: string;
  latitude: number;
  longitude: number;
};

type CheckinContent = CheckinSpot & {
  note: string | null;
  checkedInAt: string;
};

type CheckinImage = { checkinId: number; id: number; url: string };

const journeyColumns = {
  id: journeys.id,
  mapId: journeys.mapId,
  startedAt: journeys.startedAt,
  finishedAt: journeys.finishedAt,
  encodedPath: journeys.encodedPath,
  createdAt: journeys.createdAt,
  updatedAt: journeys.updatedAt,
  chapterId: sql<number | null>`${qb
    .select({ id: chapters.id })
    .from(chapters)
    .where(
      and(eq(chapters.journeyId, journeys.id), ne(chapters.status, 'deleted'))
    )
    .orderBy(asc(chapters.id))
    .limit(1)}`.as('chapter_id'),
  mapName: maps.name,
  mapPrivate: maps.private
};

function journeysQuery(db: Database, condition: SQL | undefined) {
  return db
    .select(journeyColumns)
    .from(journeys)
    .leftJoin(maps, eq(maps.id, journeys.mapId))
    .where(condition);
}

type JourneyRow = Awaited<ReturnType<typeof journeysQuery>>[number];

function mapRef(row: JourneyRow): MapRef | null {
  return row.mapId === null || row.mapName === null
    ? null
    : { id: row.mapId, name: row.mapName, private: row.mapPrivate as boolean };
}

function unrestoredJourneyDeletion(journeyId: SQLWrapper, condition?: SQL) {
  return qb
    .select({ id: journeyDeletions.id })
    .from(journeyDeletions)
    .where(
      and(
        eq(journeyDeletions.journeyId, journeyId),
        condition,
        notExists(
          qb
            .select({ id: journeyRestorations.id })
            .from(journeyRestorations)
            .where(
              eq(journeyRestorations.journeyDeletionId, journeyDeletions.id)
            )
        )
      )
    );
}

export function liveJourney(): SQL {
  return notExists(unrestoredJourneyDeletion(journeys.id));
}

function unrestoredMilestoneDeletion(milestoneId: SQLWrapper, condition?: SQL) {
  return qb
    .select({ id: milestoneDeletions.id })
    .from(milestoneDeletions)
    .where(
      and(
        eq(milestoneDeletions.milestoneId, milestoneId),
        condition,
        notExists(
          qb
            .select({ id: milestoneRestorations.id })
            .from(milestoneRestorations)
            .where(
              eq(
                milestoneRestorations.milestoneDeletionId,
                milestoneDeletions.id
              )
            )
        )
      )
    );
}

const liveMilestone = notExists(unrestoredMilestoneDeletion(milestones.id));

function unrestoredCheckinDeletion(checkinId: SQLWrapper, condition?: SQL) {
  return qb
    .select({ id: journeyCheckinDeletions.id })
    .from(journeyCheckinDeletions)
    .where(
      and(
        eq(journeyCheckinDeletions.journeyCheckinId, checkinId),
        condition,
        notExists(
          qb
            .select({ id: journeyCheckinRestorations.id })
            .from(journeyCheckinRestorations)
            .where(
              eq(
                journeyCheckinRestorations.journeyCheckinDeletionId,
                journeyCheckinDeletions.id
              )
            )
        )
      )
    );
}

const recorded = notExists(unrestoredCheckinDeletion(journeyCheckins.id));

function milestoneOf(milestone: typeof milestones.$inferSelect): Milestone {
  return {
    id: milestone.id,
    pin_id: milestone.pinId,
    name: milestone.name,
    latitude: milestone.latitude,
    longitude: milestone.longitude
  };
}

function checkinImagesQuery(db: Database, condition: SQL | undefined) {
  return db
    .select({
      checkinId: journeyCheckinImages.journeyCheckinId,
      id: images.id,
      url: images.url
    })
    .from(journeyCheckinImages)
    .innerJoin(images, eq(images.id, journeyCheckinImages.imageId))
    .where(
      inArray(
        journeyCheckinImages.journeyCheckinId,
        db
          .select({ id: journeyCheckins.id })
          .from(journeyCheckins)
          .where(condition)
      )
    )
    .orderBy(asc(images.id));
}

export function checkinEtag({
  updatedAt
}: Pick<CheckinRow, 'updatedAt'>): string {
  return `"${updatedAt}"`;
}

function checkinOf(
  checkin: CheckinRow,
  imagesByCheckin: Map<number, CheckinImage[]>
): JourneyCheckin {
  return {
    id: checkin.id,
    pin_id: checkin.pinId,
    spot: {
      name: checkin.name,
      latitude: checkin.latitude,
      longitude: checkin.longitude
    },
    note: checkin.note,
    images: (imagesByCheckin.get(checkin.id) ?? []).map((item) =>
      image(item.id, item.url)
    ),
    checked_in_at: checkin.checkedInAt,
    origin: checkin.origin,
    etag: checkinEtag(checkin)
  };
}

function chapterRef(row: {
  chapterId: number | null;
  chapterTitle: string | null;
  chapterStatus: string | null;
}): JourneyChapterRef | null {
  return row.chapterId === null ||
    row.chapterTitle === null ||
    row.chapterStatus === null
    ? null
    : {
        id: row.chapterId,
        title: row.chapterTitle,
        status: row.chapterStatus as ChapterStatus
      };
}

function coverImage(
  checkinIds: readonly number[],
  imagesByCheckin: Map<number, CheckinImage[]>
): Image | null {
  for (const checkinId of checkinIds) {
    const [cover] = imagesByCheckin.get(checkinId) ?? [];

    if (cover) {
      return image(cover.id, cover.url);
    }
  }

  return null;
}

export async function journeySummaries(
  db: Database,
  userId: number
): Promise<JourneySummary[]> {
  const ownJourneys = and(eq(journeys.userId, userId), liveJourney());
  const ownCheckins = and(
    inArray(
      journeyCheckins.journeyId,
      db.select({ id: journeys.id }).from(journeys).where(ownJourneys)
    ),
    recorded
  );
  const [rows, checkinRows, checkinImages] = await db.batch([
    db
      .select({
        ...journeyColumns,
        chapterTitle: chapters.title,
        chapterStatus: chapters.status,
        milestonesCount: db
          .$count(
            milestones,
            and(eq(milestones.journeyId, journeys.id), liveMilestone)
          )
          .as('milestones_count'),
        checkinsCount: db
          .$count(
            journeyCheckins,
            and(eq(journeyCheckins.journeyId, journeys.id), recorded)
          )
          .as('checkins_count')
      })
      .from(journeys)
      .leftJoin(maps, eq(maps.id, journeys.mapId))
      .leftJoin(
        chapters,
        and(eq(chapters.journeyId, journeys.id), ne(chapters.status, 'deleted'))
      )
      .where(ownJourneys)
      .orderBy(
        desc(sql`coalesce(${journeys.startedAt}, ${journeys.createdAt})`),
        asc(journeys.id)
      ),
    db
      .select({
        id: journeyCheckins.id,
        journeyId: journeyCheckins.journeyId,
        name: journeyCheckins.name
      })
      .from(journeyCheckins)
      .where(ownCheckins)
      .orderBy(asc(journeyCheckins.checkedInAt), asc(journeyCheckins.id)),
    checkinImagesQuery(db, ownCheckins)
  ]);
  const checkinsByJourney = Map.groupBy(
    checkinRows,
    (checkin) => checkin.journeyId
  );
  const imagesByCheckin = Map.groupBy(checkinImages, (item) => item.checkinId);

  return rows.map((row) => {
    const checkins = checkinsByJourney.get(row.id) ?? [];

    return {
      id: row.id,
      map_id: row.mapId,
      started_at: row.startedAt,
      finished_at: row.finishedAt,
      milestones_count: row.milestonesCount,
      checkins_count: row.checkinsCount,
      checkin_spot_names: checkins.map((checkin) => checkin.name),
      cover_image: coverImage(
        checkins.map((checkin) => checkin.id),
        imagesByCheckin
      ),
      chapter_id: row.chapterId,
      chapter: chapterRef(row),
      map: mapRef(row),
      created_at: row.createdAt,
      updated_at: row.updatedAt
    };
  });
}

export async function journeyDetail(
  db: Database,
  condition: SQL | undefined,
  secrets: EncryptionSecrets
): Promise<Journey> {
  const row = first(await journeysQuery(db, condition));
  const recordedCheckins = and(eq(journeyCheckins.journeyId, row.id), recorded);
  const [milestoneRows, checkinRows, checkinImages] = await db.batch([
    db
      .select()
      .from(milestones)
      .where(and(eq(milestones.journeyId, row.id), liveMilestone))
      .orderBy(asc(milestones.position)),
    db
      .select()
      .from(journeyCheckins)
      .where(recordedCheckins)
      .orderBy(asc(journeyCheckins.checkedInAt), asc(journeyCheckins.id)),
    checkinImagesQuery(db, recordedCheckins)
  ]);
  const imagesByCheckin = Map.groupBy(checkinImages, (item) => item.checkinId);

  return {
    id: row.id,
    map_id: row.mapId,
    started_at: row.startedAt,
    finished_at: row.finishedAt,
    milestones: milestoneRows.map(milestoneOf),
    checkins: checkinRows.map((checkin) => checkinOf(checkin, imagesByCheckin)),
    encoded_path:
      row.encodedPath === null
        ? null
        : await decryptAttribute(row.encodedPath, secrets),
    chapter_id: row.chapterId,
    map: mapRef(row),
    created_at: row.createdAt,
    updated_at: row.updatedAt
  };
}

export async function journeyCheckin(
  db: Database,
  checkinId: number
): Promise<JourneyCheckin> {
  const condition = eq(journeyCheckins.id, checkinId);
  const [rows, checkinImages] = await db.batch([
    db.select().from(journeyCheckins).where(condition),
    checkinImagesQuery(db, condition)
  ]);

  return checkinOf(
    first(rows),
    Map.groupBy(checkinImages, (item) => item.checkinId)
  );
}

const pinId = z
  .union([z.number(), z.string()])
  .optional()
  .transform(optionalId);

function timestamp(error: MessageKey) {
  return z.string({ error }).transform((value, ctx) => {
    const parsed = parseTimestamp(value);

    if (parsed === null) {
      ctx.addIssue({ code: 'custom', input: value, message: error });
      return z.NEVER;
    }

    return parsed;
  });
}

function checkinOrigin(
  checkedInAt: string | null | undefined
): CheckinRow['origin'] {
  return typeof checkedInAt === 'string' ? 'manual' : 'tracked';
}

const checkinFields = {
  note: z
    .string()
    .overwrite(withoutCarriageReturns)
    .refine((value) => characters(value) <= CHECKIN_NOTE_LIMIT, {
      error: 'checkin_note_exceeded'
    })
    .nullable()
    .optional(),
  checked_in_at: timestamp('checkin_time_invalid').nullable().optional(),
  image_ids: imageIds({
    max: CHECKIN_IMAGE_LIMIT,
    error: 'images_per_checkin_reached_limit'
  }).optional()
};

export const milestoneInput = z.object({ pin_id: pinId });

export const newCheckinInput = z
  .object({
    pin_id: pinId,
    request_key: z.uuid({ error: 'checkin_request_key_invalid' }).optional(),
    arrived_at: timestamp('checkin_arrival_invalid').nullable().optional(),
    ...checkinFields
  })
  .refine((input) => input.arrived_at == null || input.checked_in_at == null, {
    error: 'checkin_arrival_with_time',
    path: ['arrived_at']
  })
  .transform((input) => ({
    ...input,
    origin: checkinOrigin(input.checked_in_at)
  }));

export const checkinInput = z.object({
  pin_id: z.union([z.number(), z.string()]).optional(),
  ...checkinFields
});

const encodedPathField = z
  .string()
  .refine((value) => characters(value) <= ENCODED_PATH_LIMIT, {
    error: 'journey_encoded_path_exceed'
  });

export const finishInput = z.object({
  encoded_path: encodedPathField.nullish()
});

export const pathInput = z.object({
  encoded_path: encodedPathField,
  recorded_at: timestamp('journey_path_time_invalid').optional()
});

function unfinishedJourneyOf(userId: number, mapId: SQLWrapper) {
  return qb
    .select({ id: journeys.id })
    .from(journeys)
    .where(
      and(
        eq(journeys.userId, userId),
        eq(journeys.mapId, mapId),
        isNull(journeys.finishedAt),
        liveJourney()
      )
    );
}

const journeyTime = timestamp('journey_period_invalid');

export type JourneyPeriod = { startedAt: string; finishedAt: string };

function journeyPeriod(
  { started_at, finished_at }: { started_at?: string; finished_at?: string },
  ctx: z.RefinementCtx
): JourneyPeriod {
  if (
    started_at === undefined ||
    finished_at === undefined ||
    started_at >= finished_at
  ) {
    ctx.addIssue({ code: 'custom', message: 'journey_period_invalid' });
    return z.NEVER;
  }

  const latestFinish = new Date(Date.now() + CLIENT_CLOCK_SKEW_MS)
    .toISOString()
    .replace('Z', '000Z');

  if (finished_at > latestFinish) {
    ctx.addIssue({ code: 'custom', message: 'journey_period_in_future' });
    return z.NEVER;
  }

  return { startedAt: started_at, finishedAt: finished_at };
}

export const newJourneyInput = z
  .object({
    started_at: journeyTime.optional(),
    finished_at: journeyTime.optional()
  })
  .transform((input, ctx) =>
    input.started_at === undefined && input.finished_at === undefined
      ? undefined
      : journeyPeriod(input, ctx)
  );

export const journeyPeriodInput = z
  .object({ started_at: journeyTime, finished_at: journeyTime })
  .transform(journeyPeriod);

export async function createJourney(
  db: Database,
  {
    userId,
    mapId,
    period
  }: { userId: number; mapId: number; period?: JourneyPeriod }
): Promise<number> {
  const now = currentTimestamp();
  const [created] = await db
    .insert(journeys)
    .select(
      db
        .select({
          id: generatedId(),
          createdAt: selected(now, 'created_at'),
          encodedPath: sql<string | null>`NULL`.as('encoded_path'),
          finishedAt: selected(period?.finishedAt ?? null, 'finished_at'),
          mapId: maps.id,
          startedAt: selected(period?.startedAt ?? null, 'started_at'),
          updatedAt: selected(now, 'updated_at'),
          userId: selected(userId, 'user_id')
        })
        .from(maps)
        .where(
          and(
            eq(maps.id, mapId),
            period ? undefined : notExists(unfinishedJourneyOf(userId, maps.id))
          )
        )
    )
    .returning({ id: journeys.id });

  if (!created) {
    throw ApiError.refused(['duplicate_unfinished_journey']);
  }

  return created.id;
}

export function ownedJourney(
  { userId, journeyId }: JourneyOwner,
  condition?: SQL
): SQL | undefined {
  return and(
    eq(journeys.id, journeyId),
    eq(journeys.userId, userId),
    liveJourney(),
    condition
  );
}

function ownedJourneyQuery(db: Database, owner: JourneyOwner, condition?: SQL) {
  return db.select().from(journeys).where(ownedJourney(owner, condition));
}

export async function ownJourney(
  db: Database,
  owner: JourneyOwner,
  condition?: SQL
): Promise<JourneyRecord> {
  return first(await ownedJourneyQuery(db, owner, condition));
}

const unfinishedJourney = isNull(journeys.finishedAt);

export async function startJourney(
  db: Database,
  owner: JourneyOwner
): Promise<void> {
  const unfinished = ownedJourney(owner, unfinishedJourney);
  const now = currentTimestamp();
  const [[journey]] = await db.batch([
    db
      .select({ startedAt: journeys.startedAt })
      .from(journeys)
      .where(unfinished),
    db
      .update(journeys)
      .set({ startedAt: now, updatedAt: now })
      .where(and(unfinished, isNull(journeys.startedAt)))
  ]);

  if (!journey) {
    throw new ApiError('NotFound');
  }

  if (journey.startedAt !== null) {
    throw new ApiError('Conflict', undefined, ['journey_already_started']);
  }
}

async function extendedPath(
  journey: JourneyRecord,
  encodedPath: string,
  secrets: EncryptionSecrets
): Promise<string | undefined> {
  const saved =
    journey.encodedPath === null
      ? ''
      : await decryptAttribute(journey.encodedPath, secrets);

  return encodedPath.length > saved.length && encodedPath.startsWith(saved)
    ? await encryptAttribute(encodedPath, secrets)
    : undefined;
}

function earlierOf(time: string, other: string): string {
  return time < other ? time : other;
}

function laterOf(time: string, other: string): string {
  return time > other ? time : other;
}

// Each write encrypts the path with a fresh IV, so any write changes it.
const JOURNEY_WRITE_ATTEMPTS = 5;

function readVersion(journey: JourneyRecord): SQL {
  return journey.encodedPath === null
    ? isNull(journeys.encodedPath)
    : eq(journeys.encodedPath, journey.encodedPath);
}

export async function finishJourney(
  db: Database,
  owner: JourneyOwner,
  {
    encodedPath,
    secrets
  }: { encodedPath: string | null | undefined; secrets: EncryptionSecrets }
): Promise<void> {
  for (let attempt = 0; attempt < JOURNEY_WRITE_ATTEMPTS; attempt++) {
    const journey = await ownJourney(db, owner, unfinishedJourney);

    if (journey.startedAt === null) {
      throw new ApiError('Conflict', undefined, ['journey_not_started']);
    }

    const now = currentTimestamp();
    const encrypted =
      encodedPath !== null && present(encodedPath)
        ? await extendedPath(journey, encodedPath, secrets)
        : undefined;
    const finished = await db
      .update(journeys)
      .set({
        finishedAt: now,
        updatedAt: now,
        ...(encrypted === undefined ? {} : { encodedPath: encrypted })
      })
      .where(and(ownedJourney(owner, unfinishedJourney), readVersion(journey)))
      .returning({ id: journeys.id });

    if (finished.length > 0) {
      return;
    }
  }

  throw new ApiError('Conflict');
}

export async function changeJourneyPeriod(
  db: Database,
  owner: JourneyOwner,
  { startedAt, finishedAt }: JourneyPeriod
): Promise<void> {
  const checkinsOutside = db
    .select({ id: journeyCheckins.id })
    .from(journeyCheckins)
    .where(
      and(
        eq(journeyCheckins.journeyId, owner.journeyId),
        recorded,
        or(
          lt(journeyCheckins.checkedInAt, startedAt),
          gt(journeyCheckins.checkedInAt, finishedAt)
        )
      )
    );
  const [[journey], changed] = await db.batch([
    ownedJourneyQuery(db, owner),
    db
      .update(journeys)
      .set({ startedAt, finishedAt, updatedAt: currentTimestamp() })
      .where(
        and(
          ownedJourney(owner, isNotNull(journeys.finishedAt)),
          notExists(checkinsOutside)
        )
      )
      .returning({ id: journeys.id })
  ]);

  if (changed.length > 0) {
    return;
  }

  if (!journey) {
    throw new ApiError('NotFound');
  }

  if (journey.finishedAt === null) {
    throw new ApiError('Conflict');
  }

  throw ApiError.refused(['checkin_time_outside_journey_period']);
}

export async function saveJourneyPath(
  db: Database,
  owner: JourneyOwner,
  {
    encodedPath,
    recordedAt,
    secrets
  }: {
    encodedPath: string;
    recordedAt?: string;
    secrets: EncryptionSecrets;
  }
): Promise<void> {
  for (let attempt = 0; attempt < JOURNEY_WRITE_ATTEMPTS; attempt++) {
    const journey = await ownJourney(db, owner, unfinishedJourney);

    if (journey.startedAt === null) {
      throw new ApiError('Conflict', undefined, ['journey_not_started']);
    }

    const encrypted = await extendedPath(journey, encodedPath, secrets);

    if (encrypted === undefined) {
      return;
    }

    const now = currentTimestamp();
    const saved = await db
      .update(journeys)
      .set({
        updatedAt: laterOf(
          journey.updatedAt,
          recordedAt === undefined ? now : earlierOf(recordedAt, now)
        ),
        encodedPath: encrypted
      })
      .where(and(ownedJourney(owner, unfinishedJourney), readVersion(journey)))
      .returning({ id: journeys.id });

    if (saved.length > 0) {
      return;
    }
  }

  throw new ApiError('Conflict');
}

export function journeyDependentsDeletion(
  db: Database,
  journeyIds: SQLWrapper
) {
  const checkinIds = db
    .select({ id: journeyCheckins.id })
    .from(journeyCheckins)
    .where(inArray(journeyCheckins.journeyId, journeyIds));

  return [
    db
      .delete(journeyCheckinImages)
      .where(inArray(journeyCheckinImages.journeyCheckinId, checkinIds)),
    db
      .delete(journeyCheckins)
      .where(inArray(journeyCheckins.journeyId, journeyIds)),
    db.delete(milestones).where(inArray(milestones.journeyId, journeyIds)),
    detachJourneys(db, journeyIds)
  ] as const;
}

const EXPIRED_JOURNEYS_PER_PURGE = 10;
const EXPIRED_RECORDS_PER_PURGE = 200;

export type ExpiredRecords = {
  journeyIds: number[];
  milestoneIds: number[];
  checkinIds: number[];
};

function expiredRecords(purgedAt: number) {
  const cutoff = (retention: number) => timestampAgo(retention, purgedAt);
  const expiredJourney = exists(
    unrestoredJourneyDeletion(
      journeys.id,
      lte(journeyDeletions.createdAt, cutoff(JOURNEY_RETENTION_MS))
    )
  );

  return {
    journeys: expiredJourney,
    milestones: exists(
      unrestoredMilestoneDeletion(
        milestones.id,
        lte(milestoneDeletions.createdAt, cutoff(MILESTONE_RETENTION_MS))
      )
    ),
    checkins: or(
      exists(
        unrestoredCheckinDeletion(
          journeyCheckins.id,
          lte(journeyCheckinDeletions.createdAt, cutoff(CHECKIN_RETENTION_MS))
        )
      ),
      inArray(
        journeyCheckins.journeyId,
        qb.select({ id: journeys.id }).from(journeys).where(expiredJourney)
      )
    )
  };
}

export async function expiredRecordIds(
  db: Database,
  purgedAt: number
): Promise<ExpiredRecords> {
  const expired = expiredRecords(purgedAt);
  const [journeyRows, milestoneRows, checkinRows] = await db.batch([
    db
      .select({ id: journeys.id })
      .from(journeys)
      .where(expired.journeys)
      .orderBy(asc(journeys.id))
      .limit(EXPIRED_JOURNEYS_PER_PURGE),
    db
      .select({ id: milestones.id })
      .from(milestones)
      .where(expired.milestones)
      .orderBy(asc(milestones.id))
      .limit(EXPIRED_RECORDS_PER_PURGE),
    db
      .select({ id: journeyCheckins.id })
      .from(journeyCheckins)
      .where(expired.checkins)
      .orderBy(asc(journeyCheckins.id))
      .limit(EXPIRED_RECORDS_PER_PURGE)
  ]);
  const ids = (rows: { id: number }[]) => rows.map(({ id }) => id);

  return {
    journeyIds: ids(journeyRows),
    milestoneIds: ids(milestoneRows),
    checkinIds: ids(checkinRows)
  };
}

export function purgedCheckinIdsQuery(
  db: Database,
  records: ExpiredRecords,
  purgedAt: number
) {
  return db
    .select({ id: journeyCheckins.id })
    .from(journeyCheckins)
    .where(
      and(
        inIds(journeyCheckins.id, records.checkinIds),
        expiredRecords(purgedAt).checkins
      )
    );
}

export function expiredRecordsPurge(
  db: Database,
  records: ExpiredRecords,
  purgedAt: number
) {
  const expired = expiredRecords(purgedAt);
  const checkinIds = purgedCheckinIdsQuery(db, records, purgedAt);
  const milestoneIds = db
    .select({ id: milestones.id })
    .from(milestones)
    .where(and(inIds(milestones.id, records.milestoneIds), expired.milestones));
  const emptiedJourneyIds = db
    .select({ id: journeys.id })
    .from(journeys)
    .where(
      and(
        inIds(journeys.id, records.journeyIds),
        expired.journeys,
        notExists(
          qb
            .select({ id: journeyCheckins.id })
            .from(journeyCheckins)
            .where(eq(journeyCheckins.journeyId, journeys.id))
        )
      )
    );

  return [
    db
      .delete(journeyCheckinImages)
      .where(inArray(journeyCheckinImages.journeyCheckinId, checkinIds)),
    db.delete(journeyCheckins).where(inArray(journeyCheckins.id, checkinIds)),
    db
      .delete(milestones)
      .where(
        or(
          inArray(milestones.id, milestoneIds),
          inArray(milestones.journeyId, emptiedJourneyIds)
        )
      ),
    detachJourneys(db, emptiedJourneyIds),
    journeysDeletion(db, emptiedJourneyIds)
  ] as const;
}

export function checkinImagesOfImagesDeletion(
  db: Database,
  imageIds: SQLWrapper
) {
  return db
    .delete(journeyCheckinImages)
    .where(inArray(journeyCheckinImages.imageId, imageIds));
}

export function journeysDeletion(db: Database, journeyIds: SQLWrapper) {
  return db.delete(journeys).where(inArray(journeys.id, journeyIds));
}

export function detachJourneysFromPins(db: Database, pinIds: SQLWrapper) {
  return [
    db
      .update(milestones)
      .set({ pinId: null })
      .where(inArray(milestones.pinId, pinIds)),
    db
      .update(journeyCheckins)
      .set({ pinId: null })
      .where(inArray(journeyCheckins.pinId, pinIds))
  ] as const;
}

export function detachJourneysFromMaps(db: Database, mapIds: SQLWrapper) {
  return db
    .update(journeys)
    .set({ mapId: null })
    .where(inArray(journeys.mapId, mapIds));
}

export async function destroyJourney(
  db: Database,
  owner: JourneyOwner
): Promise<void> {
  first(
    await db
      .insert(journeyDeletions)
      .select(
        db
          .select({
            id: generatedId(),
            createdAt: selected(currentTimestamp(), 'created_at'),
            journeyId: journeys.id
          })
          .from(journeys)
          .where(ownedJourney(owner))
      )
      .returning({ id: journeyDeletions.id })
  );
}

export async function restoreJourney(
  db: Database,
  viewer: Viewer,
  journeyId: number
): Promise<void> {
  const userId = viewer.id;
  const deleted = and(
    eq(journeys.id, journeyId),
    eq(journeys.userId, userId),
    eq(journeyDeletions.journeyId, journeys.id),
    gt(journeyDeletions.createdAt, timestampAgo(JOURNEY_RETENTION_MS)),
    notExists(
      qb
        .select({ id: journeyRestorations.id })
        .from(journeyRestorations)
        .where(eq(journeyRestorations.journeyDeletionId, journeyDeletions.id))
    )
  );
  const deletedJourneyQuery = () =>
    db
      .select({
        deletionId: journeyDeletions.id,
        mapId: journeys.mapId,
        finishedAt: journeys.finishedAt
      })
      .from(journeyDeletions)
      .innerJoin(journeys, eq(journeys.id, journeyDeletions.journeyId))
      .where(deleted);
  const journey = first(await deletedJourneyQuery());
  const unfinishedOnMap = journey.finishedAt === null && journey.mapId !== null;
  const readableMapIds = db
    .select({ id: maps.id })
    .from(maps)
    .where(referenceableMap(viewer));

  if (unfinishedOnMap) {
    first(
      await db
        .select({ id: maps.id })
        .from(maps)
        .where(
          and(eq(maps.id, journey.mapId ?? 0), inArray(maps.id, readableMapIds))
        )
    );
  }

  const noOtherUnfinished = unfinishedOnMap
    ? and(
        inArray(journeys.mapId, readableMapIds),
        notExists(unfinishedJourneyOf(userId, sql`${journey.mapId}`))
      )
    : undefined;
  const [restored] = await db
    .insert(journeyRestorations)
    .select(
      db
        .select({
          id: generatedId(),
          createdAt: selected(currentTimestamp(), 'created_at'),
          journeyDeletionId: journeyDeletions.id
        })
        .from(journeyDeletions)
        .innerJoin(journeys, eq(journeys.id, journeyDeletions.journeyId))
        .where(and(deleted, noOtherUnfinished))
    )
    .onConflictDoNothing()
    .returning({ id: journeyRestorations.id });

  if (restored) {
    return;
  }

  const [[stillDeleted], [otherUnfinished]] = await db.batch([
    deletedJourneyQuery(),
    db
      .select({ id: journeys.id })
      .from(journeys)
      .where(
        inArray(journeys.id, unfinishedJourneyOf(userId, sql`${journey.mapId}`))
      )
  ]);

  if (!stillDeleted || !unfinishedOnMap || !otherUnfinished) {
    throw new ApiError('NotFound');
  }

  throw ApiError.refused(['duplicate_unfinished_journey']);
}

function pinErrors(journey: JourneyRecord, pin: PinRow): MessageKey[] {
  return pin.mapId === journey.mapId ? [] : ['pin_not_on_journey_map'];
}

function spotOf(pin: PinRow): CheckinSpot {
  return {
    pinId: pin.id,
    name: pin.name,
    latitude: pin.latitude,
    longitude: pin.longitude
  };
}

function assertValid(errors: readonly MessageKey[]): void {
  if (errors.length > 0) {
    throw ApiError.refused(errors);
  }
}

export async function addMilestone(
  db: Database,
  viewer: Viewer,
  { owner, pinId }: { owner: JourneyOwner; pinId: number | undefined }
): Promise<Milestone> {
  if (pinId === undefined) {
    throw new ApiError('NotFound');
  }

  const [[journey], [pin]] = await db.batch([
    ownedJourneyQuery(db, owner, unfinishedJourney),
    referenceablePinQuery(db, viewer, pinId)
  ]);

  if (!journey || !pin) {
    throw new ApiError('NotFound');
  }

  assertValid(pinErrors(journey, pin));

  const now = currentTimestamp();
  const unfinished = and(
    eq(journeys.id, journey.id),
    unfinishedJourney,
    liveJourney()
  );
  const unfinishedJourneyIds = db
    .select({ id: journeys.id })
    .from(journeys)
    .where(unfinished);
  const samePin = and(
    eq(milestones.journeyId, journey.id),
    eq(milestones.pinId, pin.id)
  );
  const spot = {
    latitude: pin.latitude,
    longitude: pin.longitude,
    name: pin.name
  };
  const nextPosition = sql<number>`${scalar(
    qb
      .select({
        position: sql<number>`coalesce(max(${milestones.position}), 0) + 1`.as(
          'position'
        )
      })
      .from(milestones)
      .where(eq(milestones.journeyId, journey.id))
  )}`;
  const [[revived], , [added]] = await db.batch([
    db
      .update(milestones)
      .set({ ...spot, position: nextPosition, updatedAt: now })
      .where(
        and(
          samePin,
          exists(unrestoredMilestoneDeletion(milestones.id)),
          inArray(milestones.journeyId, unfinishedJourneyIds)
        )
      )
      .returning(),
    db
      .insert(milestoneRestorations)
      .select(
        db
          .select({
            id: generatedId(),
            createdAt: selected(now, 'created_at'),
            milestoneDeletionId: milestoneDeletions.id
          })
          .from(milestoneDeletions)
          .innerJoin(
            milestones,
            eq(milestones.id, milestoneDeletions.milestoneId)
          )
          .where(
            and(
              samePin,
              inArray(milestones.journeyId, unfinishedJourneyIds),
              notExists(
                qb
                  .select({ id: milestoneRestorations.id })
                  .from(milestoneRestorations)
                  .where(
                    eq(
                      milestoneRestorations.milestoneDeletionId,
                      milestoneDeletions.id
                    )
                  )
              )
            )
          )
      )
      .onConflictDoNothing(),
    db
      .insert(milestones)
      .select(
        db
          .select({
            id: generatedId(),
            createdAt: selected(now, 'created_at'),
            journeyId: journeys.id,
            latitude: selected(spot.latitude, 'latitude'),
            longitude: selected(spot.longitude, 'longitude'),
            name: selected(spot.name, 'name'),
            pinId: selected(pin.id, 'pin_id'),
            position: nextPosition.as('position'),
            updatedAt: selected(now, 'updated_at')
          })
          .from(journeys)
          .where(unfinished)
      )
      .onConflictDoNothing()
      .returning()
  ]);

  if (revived) {
    return milestoneOf(revived);
  }

  if (!added) {
    const [[liveRow], [duplicate]] = await db.batch([
      db
        .select({ id: journeys.id })
        .from(journeys)
        .where(and(eq(journeys.id, journey.id), liveJourney())),
      db
        .select({ id: milestones.id })
        .from(milestones)
        .where(and(samePin, liveMilestone))
        .limit(1)
    ]);

    if (!liveRow) {
      throw new ApiError('NotFound');
    }

    throw ApiError.refused([
      duplicate ? 'duplicate_milestone' : 'journey_already_finished'
    ]);
  }

  return milestoneOf(added);
}

type MilestoneOwner = {
  userId: number;
  journeyId: number;
  milestoneId: number;
};

function ownedMilestone(
  db: Database,
  { userId, journeyId, milestoneId }: MilestoneOwner
): SQL | undefined {
  return and(
    eq(milestones.id, milestoneId),
    inArray(
      milestones.journeyId,
      db
        .select({ id: journeys.id })
        .from(journeys)
        .where(ownedJourney({ userId, journeyId }, unfinishedJourney))
    )
  );
}

export async function removeMilestone(
  db: Database,
  owner: MilestoneOwner
): Promise<void> {
  first(
    await db
      .insert(milestoneDeletions)
      .select(
        db
          .select({
            id: generatedId(),
            createdAt: selected(currentTimestamp(), 'created_at'),
            milestoneId: milestones.id
          })
          .from(milestones)
          .where(and(ownedMilestone(db, owner), liveMilestone))
      )
      .returning({ id: milestoneDeletions.id })
  );
}

export async function restoreMilestone(
  db: Database,
  viewer: Viewer,
  owner: MilestoneOwner
): Promise<Milestone> {
  const referenceable = or(
    isNull(milestones.pinId),
    inArray(
      milestones.pinId,
      db.select({ id: pins.id }).from(pins).where(referenceablePin(viewer))
    )
  );
  const [restored, restoredMilestones] = await db.batch([
    db
      .insert(milestoneRestorations)
      .select(
        db
          .select({
            id: generatedId(),
            createdAt: selected(currentTimestamp(), 'created_at'),
            milestoneDeletionId: milestoneDeletions.id
          })
          .from(milestoneDeletions)
          .innerJoin(
            milestones,
            eq(milestones.id, milestoneDeletions.milestoneId)
          )
          .where(
            and(
              ownedMilestone(db, owner),
              referenceable,
              gt(
                milestoneDeletions.createdAt,
                timestampAgo(MILESTONE_RETENTION_MS)
              ),
              notExists(
                qb
                  .select({ id: milestoneRestorations.id })
                  .from(milestoneRestorations)
                  .where(
                    eq(
                      milestoneRestorations.milestoneDeletionId,
                      milestoneDeletions.id
                    )
                  )
              )
            )
          )
      )
      .onConflictDoNothing()
      .returning({ id: milestoneRestorations.id }),
    db.select().from(milestones).where(eq(milestones.id, owner.milestoneId))
  ]);

  if (restored.length === 0) {
    const [ofFinishedJourney] = await db
      .select({ id: milestones.id })
      .from(milestones)
      .where(
        and(
          eq(milestones.id, owner.milestoneId),
          inArray(
            milestones.journeyId,
            db
              .select({ id: journeys.id })
              .from(journeys)
              .where(ownedJourney(owner, isNotNull(journeys.finishedAt)))
          ),
          exists(unrestoredMilestoneDeletion(milestones.id))
        )
      );

    if (ofFinishedJourney) {
      throw ApiError.refused(['journey_already_finished']);
    }
  }

  first(restored);

  return milestoneOf(first(restoredMilestones));
}

function periodErrors(
  journey: JourneyRecord,
  checkedInAt: string | null
): MessageKey[] {
  if (journey.startedAt === null) {
    return ['journey_not_started'];
  }

  const upperBound = journey.finishedAt ?? currentTimestamp();

  return checkedInAt !== null &&
    checkedInAt >= journey.startedAt &&
    checkedInAt <= upperBound
    ? []
    : ['checkin_time_outside_journey_period'];
}

function assertWithinPeriod(
  journey: JourneyRecord,
  checkedInAt: string | null
): asserts checkedInAt is string {
  assertValid(periodErrors(journey, checkedInAt));
}

function withinClockSkew(from: string, to: string): boolean {
  return Math.abs(Date.parse(to) - Date.parse(from)) <= CLIENT_CLOCK_SKEW_MS;
}

function arrivalWithinPeriod(
  journey: JourneyRecord,
  arrivedAt: string,
  now: string
): string {
  const earliest = journey.startedAt;
  const latest = journey.finishedAt ?? now;

  if (
    earliest !== null &&
    arrivedAt < earliest &&
    withinClockSkew(arrivedAt, earliest)
  ) {
    return earliest;
  }

  return arrivedAt > latest && withinClockSkew(latest, arrivedAt)
    ? latest
    : arrivedAt;
}

function checkinImagesInsertion(
  db: Database,
  {
    checkinId,
    imageIds,
    now
  }: { checkinId: number | SQL; imageIds: readonly number[]; now: string }
) {
  return chunks(imageIds, IMAGES_PER_INSERT).map((ids) =>
    db.insert(journeyCheckinImages).values(
      ids.map((imageId) => ({
        journeyCheckinId: checkinId,
        imageId,
        createdAt: now
      }))
    )
  );
}

export async function recordCheckin(
  db: Database,
  viewer: Viewer,
  {
    owner,
    changes
  }: { owner: JourneyOwner; changes: z.output<typeof newCheckinInput> }
): Promise<number> {
  const pinId = changes.pin_id;

  if (pinId === undefined) {
    throw new ApiError('NotFound');
  }

  const imageIds = changes.image_ids ?? [];
  const requestKey = changes.request_key ?? null;
  const [[journey], [pin], imageOwners, [recorded]] = await db.batch([
    ownedJourneyQuery(db, owner),
    referenceablePinQuery(db, viewer, pinId),
    imageOwnersQuery(db, imageIds),
    checkinByRequestKeyQuery(db, owner.journeyId, requestKey)
  ]);

  if (!journey) {
    throw new ApiError('NotFound');
  }

  if (recorded) {
    return resentCheckinId(recorded, pinId);
  }

  if (!pin) {
    throw new ApiError('NotFound');
  }

  const now = currentTimestamp();
  const checkedInAt =
    changes.checked_in_at ??
    (changes.arrived_at == null
      ? now
      : arrivalWithinPeriod(journey, changes.arrived_at, now));
  const editorId = viewer.id;

  assertValid([
    ...pinErrors(journey, pin),
    ...periodErrors(journey, checkedInAt)
  ]);
  assertValid(unownedImages(imageOwners, imageIds, editorId));

  const content: CheckinContent = {
    ...spotOf(pin),
    note: changes.note ?? null,
    checkedInAt
  };
  const checkinId = scalar(
    db
      .select({ id: max(journeyCheckins.id).as('id') })
      .from(journeyCheckins)
      .where(eq(journeyCheckins.journeyId, journey.id))
  );

  return db
    .batch([
      db
        .insert(journeyCheckins)
        .values({
          ...content,
          origin: changes.origin,
          journeyId: journey.id,
          requestKey,
          createdAt: now,
          updatedAt: now
        })
        .returning({ id: journeyCheckins.id }),
      ...checkinImagesInsertion(db, { checkinId, imageIds, now })
    ])
    .then(([rows]) => first(rows).id)
    .catch(async (error: unknown) => {
      const [raced] = await checkinByRequestKeyQuery(
        db,
        journey.id,
        requestKey
      );

      if (!raced) {
        throw error;
      }

      return resentCheckinId(raced, pinId);
    });
}

function checkinByRequestKeyQuery(
  db: Database,
  journeyId: number,
  requestKey: string | null
) {
  return db
    .select({ id: journeyCheckins.id, pinId: journeyCheckins.pinId })
    .from(journeyCheckins)
    .where(
      requestKey === null
        ? sql`false`
        : and(
            eq(journeyCheckins.journeyId, journeyId),
            eq(journeyCheckins.requestKey, requestKey)
          )
    );
}

function resentCheckinId(
  recorded: { id: number; pinId: number | null },
  pinId: number
): number {
  if (recorded.pinId !== null && recorded.pinId !== pinId) {
    throw ApiError.refused(['checkin_request_key_reused']);
  }

  return recorded.id;
}

export async function recordedCheckin(
  db: Database,
  { journeyId, checkinId }: { journeyId: number; checkinId: number }
): Promise<CheckinRow> {
  return first(
    await db
      .select()
      .from(journeyCheckins)
      .where(
        and(
          eq(journeyCheckins.id, checkinId),
          eq(journeyCheckins.journeyId, journeyId),
          recorded
        )
      )
  );
}

export async function restoreCheckin(
  db: Database,
  { journeyId, checkinId }: { journeyId: number; checkinId: number }
): Promise<void> {
  const restored = await db
    .insert(journeyCheckinRestorations)
    .select(
      db
        .select({
          id: generatedId(),
          createdAt: selected(currentTimestamp(), 'created_at'),
          journeyCheckinDeletionId: journeyCheckinDeletions.id
        })
        .from(journeyCheckinDeletions)
        .where(
          inArray(
            journeyCheckinDeletions.id,
            unrestoredCheckinDeletion(
              db
                .select({ id: journeyCheckins.id })
                .from(journeyCheckins)
                .where(
                  and(
                    eq(journeyCheckins.id, checkinId),
                    eq(journeyCheckins.journeyId, journeyId)
                  )
                ),
              gt(
                journeyCheckinDeletions.createdAt,
                timestampAgo(CHECKIN_RETENTION_MS)
              )
            )
          )
        )
    )
    .onConflictDoNothing()
    .returning({ id: journeyCheckinRestorations.id });

  first(restored);
}

async function currentCheckinImageIds(
  db: Database,
  checkin: CheckinRow
): Promise<number[]> {
  const rows = await db
    .select({ id: journeyCheckinImages.imageId })
    .from(journeyCheckinImages)
    .where(eq(journeyCheckinImages.journeyCheckinId, checkin.id))
    .orderBy(asc(journeyCheckinImages.imageId));

  return rows.map((row) => row.id);
}

function currentCheckinContent(checkin: CheckinRow): CheckinContent {
  return {
    pinId: checkin.pinId,
    name: checkin.name,
    latitude: checkin.latitude,
    longitude: checkin.longitude,
    note: checkin.note,
    checkedInAt: checkin.checkedInAt
  };
}

type SubmittedImages = { imageIds: number[]; editorId: number };

async function replacedImages(
  db: Database,
  checkin: CheckinRow,
  submitted: SubmittedImages | undefined
): Promise<number[] | undefined> {
  if (
    submitted === undefined ||
    sameIds(submitted.imageIds, await currentCheckinImageIds(db, checkin))
  ) {
    return undefined;
  }

  assertValid(
    await unownedImageErrors(db, submitted.imageIds, submitted.editorId)
  );

  return submitted.imageIds;
}

async function writeCheckin(
  db: Database,
  checkin: CheckinRow,
  {
    content,
    submitted
  }: {
    content: CheckinContent;
    submitted?: SubmittedImages;
  }
): Promise<void> {
  const current = currentCheckinContent(checkin);
  const { pinId, name, latitude, longitude, ...details } = content;
  const changes = {
    ...changedColumns(current, details),
    ...(pinId === current.pinId ? {} : { pinId, name, latitude, longitude })
  };
  const replacement = await replacedImages(db, checkin, submitted);

  if (Object.keys(changes).length === 0 && replacement === undefined) {
    return;
  }

  const now = laterOf(
    currentTimestamp(),
    timestampAgo(-1, Date.parse(checkin.updatedAt))
  );
  const unchanged = and(
    eq(journeyCheckins.updatedAt, checkin.updatedAt),
    recorded
  );

  const [updated] = await db.batch([
    db
      .update(journeyCheckins)
      .set({
        ...changes,
        updatedAt: sql`CASE WHEN ${unchanged} THEN ${now} END`
      })
      .where(eq(journeyCheckins.id, checkin.id))
      .returning({ id: journeyCheckins.id }),
    ...(replacement === undefined
      ? []
      : [
          db
            .delete(journeyCheckinImages)
            .where(eq(journeyCheckinImages.journeyCheckinId, checkin.id)),
          ...checkinImagesInsertion(db, {
            checkinId: checkin.id,
            imageIds: replacement,
            now
          })
        ])
  ]);

  first(updated);
}

async function revisedSpot(
  db: Database,
  viewer: Viewer,
  {
    journey,
    checkin,
    current,
    submitted
  }: {
    journey: JourneyRecord;
    checkin: CheckinRow;
    current: CheckinSpot;
    submitted: number | string | undefined;
  }
): Promise<CheckinSpot> {
  if (submitted === undefined) {
    return current;
  }

  const pinId = optionalId(submitted);

  if (pinId === undefined) {
    throw new ApiError('NotFound');
  }

  if (pinId === current.pinId) {
    return current;
  }

  if (checkin.origin === 'tracked') {
    throw ApiError.refused(['tracked_checkin_pin_fixed']);
  }

  const [pin] = await referenceablePinQuery(db, viewer, pinId);

  if (!pin) {
    throw new ApiError('NotFound');
  }

  assertValid(pinErrors(journey, pin));

  return spotOf(pin);
}

export async function reviseCheckin(
  db: Database,
  readCheckin: () => Promise<CheckinRow>,
  {
    journey,
    viewer,
    changes
  }: {
    journey: JourneyRecord;
    viewer: Viewer;
    changes: z.output<typeof checkinInput>;
  }
): Promise<void> {
  await reviseUntilCurrent(journeyCheckins.updatedAt, async () => {
    const checkin = await readCheckin();
    const current = currentCheckinContent(checkin);
    const checkedInAt =
      changes.checked_in_at === undefined
        ? current.checkedInAt
        : changes.checked_in_at;

    if (checkedInAt !== current.checkedInAt) {
      assertWithinPeriod(journey, checkedInAt);
    }

    const spot = await revisedSpot(db, viewer, {
      journey,
      checkin,
      current,
      submitted: changes.pin_id
    });

    await writeCheckin(db, checkin, {
      content: {
        ...current,
        ...spot,
        note: changes.note === undefined ? current.note : changes.note,
        checkedInAt
      },
      submitted:
        changes.image_ids === undefined
          ? undefined
          : { imageIds: changes.image_ids, editorId: viewer.id }
    });
  });
}

export async function discardCheckin(
  db: Database,
  checkin: CheckinRow
): Promise<void> {
  const discarded = await db
    .insert(journeyCheckinDeletions)
    .select(
      db
        .select({
          id: generatedId(),
          createdAt: selected(currentTimestamp(), 'created_at'),
          journeyCheckinId: journeyCheckins.id
        })
        .from(journeyCheckins)
        .where(and(eq(journeyCheckins.id, checkin.id), recorded))
    )
    .returning({ id: journeyCheckinDeletions.id });

  first(discarded);
}
