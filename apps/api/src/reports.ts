import type {
  ModeratableType,
  ReportCategory,
  ReportReceipt
} from '@qoodish/api-contract';
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  ne,
  notExists,
  or,
  type SQL,
  sql
} from 'drizzle-orm';
import { commentsOn } from './comments.ts';
import {
  currentTimestamp,
  type Database,
  generatedId,
  selected
} from './db/client.ts';
import {
  chapterRevisionImages,
  chapters,
  comments,
  images,
  journals,
  mapRevisionImages,
  maps,
  moderationDecisions,
  noteRevisionImages,
  notes,
  pinRevisions,
  pins,
  reportContentSnapshots,
  reports,
  users
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { Locale } from './i18n/index.ts';
import { enqueueMails, type MailMessage } from './mail.ts';
import { noteIdsOn, notesOn } from './notes.ts';
import { answerablePinEditor } from './pins.ts';
import { present } from './routing.ts';
import { truncate } from './text.ts';
import {
  notBlocking,
  referenceableChapter,
  referenceableMap,
  referenceablePin,
  type Viewer,
  visible,
  visibleNote
} from './visibility.ts';

export const REPORT_CATEGORIES = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'violence',
  'illegal',
  'privacy',
  'copyright',
  'impersonation',
  'other'
] as const satisfies readonly ReportCategory[];

export const DETAILS_REQUIRED_CATEGORIES: readonly ReportCategory[] = [
  'copyright',
  'privacy',
  'other'
];

export const MAX_REPORT_DETAILS_LENGTH = 2000;

const MAX_CONTENT_SNAPSHOT_LENGTH = 1000;

export const MODERATABLE_TYPES = [
  'Pin',
  'Note',
  'Comment',
  'Map',
  'Chapter',
  'Journal',
  'User'
] as const satisfies readonly ModeratableType[];

export type ModeratableContent = {
  authorId: number;
  currentRevisionId: number | null;
  body: string;
  imageUrls: string[];
};

function urls(rows: readonly { url: string }[]): string[] {
  return rows.map((row) => row.url);
}

async function moderatablePin(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [pin] = await db
    .select({
      authorId: answerablePinEditor(),
      currentRevisionId: pins.currentRevisionId,
      body: pins.name
    })
    .from(pins)
    .leftJoin(pinRevisions, eq(pinRevisions.id, pins.currentRevisionId))
    .where(and(eq(pins.id, id), viewer && referenceablePin(viewer)));

  return pin && { ...pin, imageUrls: [] };
}

function reportableNote(db: Database, viewer: Viewer) {
  return and(
    visibleNote(),
    inArray(
      notes.pinId,
      db.select({ id: pins.id }).from(pins).where(referenceablePin(viewer))
    ),
    notBlocking(viewer, notes.userId)
  );
}

async function moderatableNote(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [[note], noteImages] = await db.batch([
    db
      .select({
        authorId: notes.userId,
        currentRevisionId: notes.currentRevisionId,
        body: notes.body
      })
      .from(notes)
      .where(and(eq(notes.id, id), viewer && reportableNote(db, viewer))),
    db
      .select({ url: images.url })
      .from(notes)
      .innerJoin(
        noteRevisionImages,
        eq(noteRevisionImages.noteRevisionId, notes.currentRevisionId)
      )
      .innerJoin(images, eq(images.id, noteRevisionImages.imageId))
      .where(eq(notes.id, id))
      .orderBy(asc(images.id))
  ]);

  return note && { ...note, imageUrls: urls(noteImages) };
}

function reportableComment(db: Database, viewer: Viewer) {
  const referenceablePins = db
    .select({ id: pins.id })
    .from(pins)
    .where(referenceablePin(viewer));

  const referenceableChapters = db
    .select({ id: chapters.id })
    .from(chapters)
    .where(referenceableChapter(viewer));

  return and(
    ne(comments.status, 'deleted'),
    visible(comments.id, 'Comment'),
    notBlocking(viewer, comments.userId),
    or(
      commentsOn('Note', noteIdsOn(db, notesOn(referenceablePins))),
      commentsOn('Chapter', referenceableChapters)
    )
  );
}

async function moderatableComment(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [comment] = await db
    .select({
      authorId: comments.userId,
      currentRevisionId: comments.currentRevisionId,
      body: comments.body
    })
    .from(comments)
    .where(and(eq(comments.id, id), viewer && reportableComment(db, viewer)));

  return comment && { ...comment, imageUrls: [] };
}

async function moderatableMap(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [[map], mapImages] = await db.batch([
    db
      .select({
        authorId: maps.userId,
        currentRevisionId: maps.currentRevisionId,
        name: maps.name,
        description: maps.description
      })
      .from(maps)
      .where(and(eq(maps.id, id), viewer && referenceableMap(viewer))),
    db
      .select({ url: images.url })
      .from(maps)
      .innerJoin(
        mapRevisionImages,
        eq(mapRevisionImages.mapRevisionId, maps.currentRevisionId)
      )
      .innerJoin(images, eq(images.id, mapRevisionImages.imageId))
      .where(eq(maps.id, id))
      .orderBy(asc(images.id))
  ]);

  return (
    map && {
      ...map,
      body: [map.name, map.description].join('\n'),
      imageUrls: urls(mapImages)
    }
  );
}

async function moderatableChapter(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [[chapter], chapterImages] = await db.batch([
    db
      .select({
        authorId: chapters.userId,
        currentRevisionId: chapters.currentRevisionId,
        title: chapters.title,
        text: sql<
          string | null
        >`(SELECT group_concat(value, ' ') FROM (SELECT value FROM json_tree(${chapters.content}) WHERE key = 'text' ORDER BY id))`
      })
      .from(chapters)
      .where(and(eq(chapters.id, id), viewer && referenceableChapter(viewer))),
    db
      .select({ url: images.url })
      .from(chapters)
      .innerJoin(
        chapterRevisionImages,
        eq(chapterRevisionImages.chapterRevisionId, chapters.currentRevisionId)
      )
      .innerJoin(images, eq(images.id, chapterRevisionImages.imageId))
      .where(eq(chapters.id, id))
      .orderBy(asc(images.id))
  ]);

  return (
    chapter && {
      ...chapter,
      body: [chapter.title, chapter.text ?? ''].join('\n'),
      imageUrls: urls(chapterImages)
    }
  );
}

async function moderatableJournal(
  db: Database,
  id: number
): Promise<ModeratableContent | undefined> {
  const [journal] = await db
    .select({
      authorId: journals.userId,
      currentRevisionId: journals.currentRevisionId,
      title: journals.title,
      description: journals.description
    })
    .from(journals)
    .where(eq(journals.id, id));

  return (
    journal && {
      ...journal,
      body: [journal.title, journal.description ?? ''].join('\n'),
      imageUrls: []
    }
  );
}

async function moderatableUser(
  db: Database,
  id: number
): Promise<ModeratableContent | undefined> {
  const [user] = await db
    .select({
      authorId: users.id,
      currentRevisionId: users.currentRevisionId,
      name: users.name,
      biography: users.biography,
      imageUrl: images.url
    })
    .from(users)
    .leftJoin(images, eq(images.id, users.imageId))
    .where(eq(users.id, id));

  return (
    user && {
      ...user,
      body: [user.name ?? '', user.biography ?? ''].join('\n'),
      imageUrls: user.imageUrl === null ? [] : [user.imageUrl]
    }
  );
}

export function moderatableType(type: string): ModeratableType | undefined {
  return MODERATABLE_TYPES.find((candidate) => candidate === type);
}

export function moderatableContent(
  db: Database,
  type: ModeratableType,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  switch (type) {
    case 'Pin':
      return moderatablePin(db, id, viewer);
    case 'Note':
      return moderatableNote(db, id, viewer);
    case 'Comment':
      return moderatableComment(db, id, viewer);
    case 'Map':
      return moderatableMap(db, id, viewer);
    case 'Chapter':
      return moderatableChapter(db, id, viewer);
    case 'Journal':
      return moderatableJournal(db, id);
    case 'User':
      return moderatableUser(db, id);
  }
}

export function reportSnapshot() {
  return sql<
    string | null
  >`coalesce(${reportContentSnapshots.body}, "reports"."content_snapshot")`.as(
    'report_snapshot'
  );
}

export function contentSnapshot({
  body,
  imageUrls
}: ModeratableContent): string | null {
  const lines = [
    truncate(body, MAX_CONTENT_SNAPSHOT_LENGTH),
    ...imageUrls
  ].filter(present);

  return lines.length > 0 ? lines.join('\n') : null;
}

export async function fileReport(
  db: Database,
  queue: Queue<MailMessage>,
  viewer: Viewer,
  input: {
    moderatableType: ModeratableType | undefined;
    moderatableId: number | undefined;
    category: ReportCategory;
    details: string | null | undefined;
    locale: Locale;
  }
): Promise<ReportReceipt> {
  const { moderatableType, moderatableId } = input;

  if (moderatableType === undefined) {
    throw new ApiError('BadRequest', undefined, ['report_type_not_supported']);
  }

  if (moderatableId === undefined) {
    throw new ApiError('NotFound');
  }

  const content = await moderatableContent(
    db,
    moderatableType,
    moderatableId,
    viewer
  );

  if (content === undefined) {
    throw new ApiError('NotFound');
  }

  if (content.authorId === viewer.id) {
    throw ApiError.refused(['report_own_content']);
  }

  const now = currentTimestamp();
  const snapshot = contentSnapshot(content);
  const [[report]] = await db.batch([
    db
      .insert(reports)
      .select(
        db
          .select({
            id: generatedId(),
            category: selected(input.category, 'category'),
            createdAt: selected(now, 'created_at'),
            details: selected(input.details ?? null, 'details'),
            locale: selected(input.locale, 'locale'),
            moderatableId: selected(moderatableId, 'moderatable_id'),
            moderatableType: selected(moderatableType, 'moderatable_type'),
            reportedRevisionId: selected(
              content.currentRevisionId,
              'reported_revision_id'
            ),
            reporterId: users.id
          })
          .from(users)
          .where(
            and(
              eq(users.id, viewer.id),
              notExists(
                pendingReportBy(db, viewer.id, moderatableType, moderatableId)
              )
            )
          )
      )
      .returning({ id: reports.id, createdAt: reports.createdAt }),
    db
      .insert(reportContentSnapshots)
      .select(
        db
          .select({
            reportId: reports.id,
            body: selected(snapshot ?? '', 'body')
          })
          .from(reports)
          .where(
            and(
              present(snapshot) ? undefined : sql`false`,
              eq(reports.reporterId, viewer.id),
              eq(reports.moderatableType, moderatableType),
              eq(reports.moderatableId, moderatableId),
              eq(reports.createdAt, now)
            )
          )
      )
      .onConflictDoNothing()
  ]);

  if (report === undefined) {
    throw ApiError.refused(['duplicate_pending_report']);
  }

  await enqueueMails(queue, [
    { mail: 'report_received', reportId: report.id },
    { mail: 'report_acknowledged', reportId: report.id }
  ]);

  return {
    id: report.id,
    category: input.category,
    status: 'pending',
    created_at: report.createdAt
  };
}

export function pendingReport(db: Database): SQL {
  return notExists(
    db
      .select({ id: moderationDecisions.id })
      .from(moderationDecisions)
      .where(
        and(
          eq(moderationDecisions.moderatableType, reports.moderatableType),
          eq(moderationDecisions.moderatableId, reports.moderatableId),
          gte(moderationDecisions.createdAt, reports.createdAt)
        )
      )
  );
}

function pendingReportBy(
  db: Database,
  reporterId: number,
  moderatableType: ModeratableType,
  moderatableId: number
) {
  return db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.reporterId, reporterId),
        eq(reports.moderatableType, moderatableType),
        eq(reports.moderatableId, moderatableId),
        pendingReport(db)
      )
    );
}

export function detachReportsFromUser(db: Database, userId: number) {
  return [
    db
      .update(reports)
      .set({ reporterId: null })
      .where(eq(reports.reporterId, userId)),
    db
      .update(moderationDecisions)
      .set({ authorId: null })
      .where(eq(moderationDecisions.authorId, userId)),
    db
      .update(moderationDecisions)
      .set({ moderatorId: null })
      .where(eq(moderationDecisions.moderatorId, userId))
  ] as const;
}
