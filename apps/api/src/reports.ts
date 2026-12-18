import type {
  ModeratableType,
  ReportCategory,
  ReportReceipt
} from '@qoodish/api-contract';
import {
  and,
  eq,
  exists,
  gte,
  inArray,
  ne,
  not,
  notExists,
  or,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { commentsOn } from './comments.ts';
import {
  currentTimestamp,
  type Database,
  generatedId,
  selected,
  timestampAgo
} from './db/client.ts';
import {
  chapters,
  comments,
  journals,
  maps,
  moderationDecisions,
  notes,
  pinRevisions,
  pins,
  reports,
  users
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { Locale } from './i18n/index.ts';
import { enqueueMails, type MailMessage } from './mail.ts';
import {
  answersObjection,
  heldSince,
  objectionPending,
  removalInForce
} from './moderation-objections.ts';
import { noteIdsOn, notesOn } from './notes.ts';
import { answerablePinEditor } from './pins.ts';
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

export type ModeratableContent = {
  authorId: number;
  currentRevisionId: number | null;
};

async function moderatablePin(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [pin] = await db
    .select({
      authorId: answerablePinEditor(),
      currentRevisionId: pins.currentRevisionId
    })
    .from(pins)
    .leftJoin(pinRevisions, eq(pinRevisions.id, pins.currentRevisionId))
    .where(and(eq(pins.id, id), viewer && referenceablePin(viewer)));

  return pin;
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
  const [note] = await db
    .select({
      authorId: notes.userId,
      currentRevisionId: notes.currentRevisionId
    })
    .from(notes)
    .where(and(eq(notes.id, id), viewer && reportableNote(db, viewer)));

  return note;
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
      currentRevisionId: comments.currentRevisionId
    })
    .from(comments)
    .where(and(eq(comments.id, id), viewer && reportableComment(db, viewer)));

  return comment;
}

async function moderatableMap(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [map] = await db
    .select({
      authorId: maps.userId,
      currentRevisionId: maps.currentRevisionId
    })
    .from(maps)
    .where(and(eq(maps.id, id), viewer && referenceableMap(viewer)));

  return map;
}

async function moderatableChapter(
  db: Database,
  id: number,
  viewer: Viewer | undefined
): Promise<ModeratableContent | undefined> {
  const [chapter] = await db
    .select({
      authorId: chapters.userId,
      currentRevisionId: chapters.currentRevisionId
    })
    .from(chapters)
    .where(and(eq(chapters.id, id), viewer && referenceableChapter(viewer)));

  return chapter;
}

async function moderatableJournal(
  db: Database,
  id: number
): Promise<ModeratableContent | undefined> {
  const [journal] = await db
    .select({
      authorId: journals.userId,
      currentRevisionId: journals.currentRevisionId
    })
    .from(journals)
    .where(eq(journals.id, id));

  return journal;
}

async function moderatableUser(
  db: Database,
  id: number
): Promise<ModeratableContent | undefined> {
  const [user] = await db
    .select({
      authorId: users.id,
      currentRevisionId: users.currentRevisionId
    })
    .from(users)
    .where(eq(users.id, id));

  return user;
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
  const [report] = await db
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
    .returning({ id: reports.id, createdAt: reports.createdAt });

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

export function underModeration(
  db: Database,
  type: ModeratableType,
  id: SQLWrapper,
  at: number
): SQL {
  return or(
    exists(
      db
        .select({ id: reports.id })
        .from(reports)
        .where(
          and(
            eq(reports.moderatableType, type),
            eq(reports.moderatableId, id),
            pendingReport(db)
          )
        )
    ),
    and(
      exists(
        db
          .select({ id: moderationDecisions.id })
          .from(moderationDecisions)
          .where(
            and(
              eq(moderationDecisions.moderatableType, type),
              eq(moderationDecisions.moderatableId, id),
              gte(
                moderationDecisions.createdAt,
                timestampAgo(0, heldSince(at))
              ),
              eq(moderationDecisions.outcome, 'removed'),
              not(answersObjection(db))
            )
          )
      ),
      exists(
        db
          .select({ id: moderationDecisions.id })
          .from(moderationDecisions)
          .where(
            and(
              eq(moderationDecisions.moderatableType, type),
              eq(moderationDecisions.moderatableId, id),
              removalInForce(db)
            )
          )
      )
    ),
    objectionPending(db, type, id)
  ) as SQL;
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
