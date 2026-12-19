import type {
  Decision,
  ModeratableParent,
  ModeratableType,
  Report,
  ReportCategory,
  ReportDetail,
  ReviewedDecision
} from '@qoodish/api-contract';
import { and, asc, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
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
  staffMembers,
  users
} from '../../db/schema.ts';
import {
  requireStaffPermission,
  type StaffEnv
} from '../../middleware/require-staff-permission.ts';
import {
  contentSnapshot,
  moderatableType,
  revisionContent,
  revisionContents
} from '../../moderated-revisions.ts';
import {
  decideReport,
  MODERATION_OUTCOMES
} from '../../moderation-decisions.ts';
import { pendingObjectionOn } from '../../moderation-objections.ts';
import { answerablePinEditor } from '../../pins.ts';
import { pendingReport } from '../../reports.ts';
import { first } from '../../routing.ts';
import { withoutCarriageReturns } from '../../text.ts';
import { id, jsonBody, pathParams } from '../../validation.ts';

type ModerationTarget = {
  currentRevisionId: number | null;
  parent: ModeratableParent | null;
  authorId: number | null;
  mapId: number | null;
};

const reportSummary = {
  id: reports.id,
  category: reports.category,
  moderatableType: reports.moderatableType,
  moderatableId: reports.moderatableId,
  createdAt: reports.createdAt,
  reporterId: reports.reporterId,
  reporterName: users.name
};

function summaries(db: Database) {
  return db
    .select(reportSummary)
    .from(reports)
    .leftJoin(users, eq(users.id, reports.reporterId))
    .$dynamic();
}

function reportJson(row: {
  id: number;
  category: string;
  moderatableType: string;
  moderatableId: number;
  createdAt: string;
  reporterId: number | null;
  reporterName: string | null;
}): Report {
  return {
    id: row.id,
    category: row.category as ReportCategory,
    moderatable_type: row.moderatableType as ModeratableType,
    moderatable_id: row.moderatableId,
    reporter:
      row.reporterId === null
        ? null
        : { id: row.reporterId, name: row.reporterName },
    created_at: row.createdAt
  };
}

async function pinTarget(
  db: Database,
  targetId: number
): Promise<ModerationTarget | undefined> {
  const [pin] = await db
    .select({
      currentRevisionId: pins.currentRevisionId,
      authorId: answerablePinEditor(),
      mapId: pins.mapId
    })
    .from(pins)
    .leftJoin(pinRevisions, eq(pinRevisions.id, pins.currentRevisionId))
    .where(eq(pins.id, targetId));

  return pin && { ...pin, parent: null };
}

async function mapTarget(
  db: Database,
  targetId: number
): Promise<ModerationTarget | undefined> {
  const [map] = await db
    .select({
      currentRevisionId: maps.currentRevisionId,
      authorId: maps.userId
    })
    .from(maps)
    .where(eq(maps.id, targetId));

  return map && { ...map, parent: null, mapId: targetId };
}

async function chapterTarget(
  db: Database,
  targetId: number
): Promise<ModerationTarget | undefined> {
  const [chapter] = await db
    .select({
      currentRevisionId: chapters.currentRevisionId,
      authorId: chapters.userId,
      mapId: chapters.mapId
    })
    .from(chapters)
    .where(eq(chapters.id, targetId));

  return chapter && { ...chapter, parent: null };
}

async function userTarget(
  db: Database,
  targetId: number
): Promise<ModerationTarget | undefined> {
  const [user] = await db
    .select({ currentRevisionId: users.currentRevisionId })
    .from(users)
    .where(eq(users.id, targetId));

  return user && { ...user, parent: null, authorId: targetId, mapId: null };
}

async function commentTarget(
  db: Database,
  targetId: number
): Promise<ModerationTarget | undefined> {
  const [comment] = await db
    .select({
      currentRevisionId: comments.currentRevisionId,
      authorId: comments.userId,
      pinId: notes.pinId,
      pinMapId: pins.mapId,
      chapterId: chapters.id,
      chapterMapId: chapters.mapId
    })
    .from(comments)
    .leftJoin(
      notes,
      and(
        eq(comments.commentableType, 'Note'),
        eq(notes.id, comments.commentableId)
      )
    )
    .leftJoin(pins, eq(pins.id, notes.pinId))
    .leftJoin(
      chapters,
      and(
        eq(comments.commentableType, 'Chapter'),
        eq(chapters.id, comments.commentableId)
      )
    )
    .where(eq(comments.id, targetId));

  if (!comment) {
    return undefined;
  }

  const parent: ModeratableParent | null =
    comment.pinId !== null
      ? { type: 'Pin', id: comment.pinId }
      : comment.chapterId !== null
        ? { type: 'Chapter', id: comment.chapterId }
        : null;

  return {
    currentRevisionId: comment.currentRevisionId,
    parent,
    authorId: comment.authorId,
    mapId: comment.pinMapId ?? comment.chapterMapId
  };
}

async function noteTarget(
  db: Database,
  targetId: number
): Promise<ModerationTarget | undefined> {
  const [note] = await db
    .select({
      currentRevisionId: notes.currentRevisionId,
      authorId: notes.userId,
      pinId: notes.pinId,
      mapId: pins.mapId
    })
    .from(notes)
    .innerJoin(pins, eq(pins.id, notes.pinId))
    .where(eq(notes.id, targetId));

  return (
    note && {
      currentRevisionId: note.currentRevisionId,
      parent: { type: 'Pin', id: note.pinId },
      authorId: note.authorId,
      mapId: note.mapId
    }
  );
}

async function journalTarget(
  db: Database,
  targetId: number
): Promise<ModerationTarget | undefined> {
  const [journal] = await db
    .select({
      currentRevisionId: journals.currentRevisionId,
      userId: journals.userId
    })
    .from(journals)
    .where(eq(journals.id, targetId));

  return (
    journal && {
      currentRevisionId: journal.currentRevisionId,
      parent: { type: 'User', id: journal.userId },
      authorId: journal.userId,
      mapId: null
    }
  );
}

function moderationTarget(
  db: Database,
  type: string,
  targetId: number
): Promise<ModerationTarget | undefined> {
  switch (moderatableType(type)) {
    case 'Pin':
      return pinTarget(db, targetId);
    case 'Note':
      return noteTarget(db, targetId);
    case 'Map':
      return mapTarget(db, targetId);
    case 'Chapter':
      return chapterTarget(db, targetId);
    case 'User':
      return userTarget(db, targetId);
    case 'Comment':
      return commentTarget(db, targetId);
    case 'Journal':
      return journalTarget(db, targetId);
    case undefined:
      return Promise.resolve(undefined);
  }
}

const decisionBody = z.object({
  outcome: z.enum(MODERATION_OUTCOMES).optional().catch(undefined),
  objection_id: id.nullable().optional(),
  reason: z
    .string()
    .overwrite(withoutCarriageReturns)
    .optional()
    .catch(undefined)
});

const app = new Hono<StaffEnv>();

app.get('/', requireStaffPermission('read_reports'), async (c) => {
  const db = c.get('db');
  const rows = await summaries(db)
    .where(pendingReport(db))
    .orderBy(asc(reports.createdAt), asc(reports.id));

  return c.json<Report[]>(rows.map(reportJson));
});

app.get(
  '/:id',
  requireStaffPermission('read_reports'),
  pathParams(z.object({ id })),
  async (c) => {
    const db = c.get('db');
    const report = first(
      await db
        .select({
          ...reportSummary,
          locale: reports.locale,
          details: reports.details,
          reportedRevisionId: reports.reportedRevisionId
        })
        .from(reports)
        .leftJoin(users, eq(users.id, reports.reporterId))
        .where(eq(reports.id, c.req.valid('param').id))
    );
    const onTarget = (table: typeof reports | typeof moderationDecisions) =>
      and(
        eq(table.moderatableType, report.moderatableType),
        eq(table.moderatableId, report.moderatableId)
      );
    const type = moderatableType(report.moderatableType);
    const reportedRevision = type && {
      type,
      moderatableId: report.moderatableId,
      revisionId: report.reportedRevisionId
    };
    const [[decisions, others], target, contents, objection] =
      await Promise.all([
        db.batch([
          db
            .select({
              id: moderationDecisions.id,
              outcome: moderationDecisions.outcome,
              reason: moderationDecisions.reason,
              moderatorEmail: staffMembers.email,
              createdAt: moderationDecisions.createdAt,
              reviewedRevisionId: moderationDecisions.reviewedRevisionId
            })
            .from(moderationDecisions)
            .leftJoin(
              staffMembers,
              eq(staffMembers.id, moderationDecisions.staffMemberId)
            )
            .where(onTarget(moderationDecisions))
            .orderBy(
              asc(moderationDecisions.createdAt),
              asc(moderationDecisions.id)
            ),
          summaries(db)
            .where(
              and(
                onTarget(reports),
                ne(reports.id, report.id),
                pendingReport(db)
              )
            )
            .orderBy(asc(reports.createdAt), asc(reports.id))
        ]),
        moderationTarget(db, report.moderatableType, report.moderatableId),
        revisionContents(db, reportedRevision ? [reportedRevision] : []),
        pendingObjectionOn(db, report.moderatableType, report.moderatableId)
      ]);
    const reported = reportedRevision
      ? revisionContent(contents, reportedRevision)
      : null;
    const decision = decisions
      .filter((candidate) => candidate.createdAt >= report.createdAt)
      .at(-1);

    return c.json<ReportDetail>({
      ...reportJson(report),
      status: (decision?.outcome as ReportDetail['status']) ?? 'pending',
      locale: report.locale,
      details: report.details,
      content_snapshot: contentSnapshot(reported),
      reported_content: reported && {
        body: reported.body,
        image_urls: reported.imageUrls
      },
      target_available: target !== undefined,
      moderatable_parent: target?.parent ?? null,
      target_author_id: target?.authorId ?? null,
      target_map_id: target?.mapId ?? null,
      edited_since_filed:
        target !== undefined &&
        report.reportedRevisionId !== null &&
        target.currentRevisionId !== report.reportedRevisionId,
      decisions: decisions.map(
        (row): ReviewedDecision => ({
          id: row.id,
          outcome: row.outcome as ReviewedDecision['outcome'],
          reason: row.reason,
          moderator_email: row.moderatorEmail,
          created_at: row.createdAt,
          reviewed_as_filed:
            report.reportedRevisionId !== null &&
            row.reviewedRevisionId === report.reportedRevisionId
        })
      ),
      other_pending_reports: others.map(reportJson),
      pending_objection: objection
    });
  }
);

app.post(
  '/:reportId/decision',
  requireStaffPermission('decide_reports'),
  pathParams(z.object({ reportId: id })),
  jsonBody(decisionBody),
  async (c) => {
    const body = c.req.valid('json');

    return c.json<Decision>(
      await decideReport(c.get('db'), c.env.MAIL_QUEUE, c.get('staffMember'), {
        reportId: c.req.valid('param').reportId,
        outcome: body.outcome,
        reason: body.reason,
        objectionId: body.objection_id
      }),
      201
    );
  }
);

export default app;
