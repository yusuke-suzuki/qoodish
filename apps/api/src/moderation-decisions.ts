import type {
  Decision,
  ModeratableType,
  ModerationOutcome
} from '@qoodish/api-contract';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  lt,
  lte,
  max,
  or,
  type SQL,
  sql
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import {
  currentTimestamp,
  type Database,
  generatedId,
  scalar,
  selected
} from './db/client.ts';
import {
  moderationDecisions,
  moderationObjections,
  reports,
  users
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';
import { enqueueMails, type MailMessage } from './mail.ts';
import { moderatableType } from './moderated-revisions.ts';
import {
  latestDecisionOn,
  objectionOn,
  pendingObjectionOn
} from './moderation-objections.ts';
import { type ModeratableContent, moderatableContent } from './reports.ts';
import { first, present } from './routing.ts';
import type { ActingStaffMember } from './staff-members.ts';

export const MODERATION_OUTCOMES = [
  'kept',
  'removed',
  'unavailable'
] as const satisfies readonly ModerationOutcome[];

const earlier = alias(moderationDecisions, 'earlier_decisions');

const UNREMOVABLE_TYPES: readonly ModeratableType[] = ['User', 'Journal'];

function refusals(
  type: ModeratableType | undefined,
  target: ModeratableContent | undefined,
  outcome: ModerationOutcome | undefined,
  reason: string | undefined
): MessageKey[] {
  const keys: MessageKey[] = [];

  if (outcome === undefined) {
    keys.push('decision_outcome_invalid');
  }

  if (!present(reason)) {
    keys.push('decision_reason_required');
  }

  if (outcome !== 'unavailable' && target === undefined) {
    keys.push('decision_target_gone');
  }

  if (outcome === 'unavailable' && target !== undefined) {
    keys.push('decision_target_present');
  }

  if (
    outcome === 'removed' &&
    type !== undefined &&
    UNREMOVABLE_TYPES.includes(type)
  ) {
    keys.push('decision_type_unremovable');
  }

  return keys;
}

type RecordedDecision = {
  id: number;
  moderatableType: string;
  moderatableId: number;
  createdAt: string;
};

function previousDecisionAt(db: Database, decision: RecordedDecision): SQL {
  const onTarget = and(
    eq(moderationDecisions.moderatableType, decision.moderatableType),
    eq(moderationDecisions.moderatableId, decision.moderatableId)
  );
  const previous = db
    .select({ createdAt: moderationDecisions.createdAt })
    .from(moderationDecisions)
    .where(
      and(
        onTarget,
        or(
          lt(moderationDecisions.createdAt, decision.createdAt),
          and(
            eq(moderationDecisions.createdAt, decision.createdAt),
            lt(moderationDecisions.id, decision.id)
          )
        )
      )
    )
    .orderBy(desc(moderationDecisions.createdAt), desc(moderationDecisions.id))
    .limit(1);

  return sql`coalesce(${scalar(previous)}, '')`;
}

function answeredObjections(db: Database, decision: RecordedDecision) {
  return db
    .select({ objectedDecisionId: moderationObjections.decisionId })
    .from(moderationObjections)
    .where(
      eq(
        moderationObjections.decisionId,
        latestDecisionOn(db, decision, decision.id)
      )
    );
}

function answeredReports(db: Database, decision: RecordedDecision) {
  const previous = previousDecisionAt(db, decision);

  return db
    .select({ id: reports.id, reporterEmail: users.email })
    .from(reports)
    .leftJoin(users, eq(users.id, reports.reporterId))
    .where(
      and(
        eq(reports.moderatableType, decision.moderatableType),
        eq(reports.moderatableId, decision.moderatableId),
        lte(reports.createdAt, decision.createdAt),
        gte(reports.createdAt, previous)
      )
    )
    .orderBy(asc(reports.createdAt), asc(reports.id));
}

export async function decideReport(
  db: Database,
  queue: Queue<MailMessage>,
  staffMember: ActingStaffMember,
  input: {
    reportId: number;
    outcome: ModerationOutcome | undefined;
    reason: string | undefined;
    objectionId?: number | null;
  }
): Promise<Decision> {
  const report = first(
    await db
      .select({
        moderatableType: reports.moderatableType,
        moderatableId: reports.moderatableId,
        reportedRevisionId: reports.reportedRevisionId
      })
      .from(reports)
      .where(eq(reports.id, input.reportId))
  );
  const type = moderatableType(report.moderatableType);
  const target =
    type &&
    (await moderatableContent(db, type, report.moderatableId, undefined));
  const { outcome, reason } = input;
  const refused = refusals(type, target, outcome, reason);

  if (
    input.objectionId !== undefined &&
    input.objectionId !==
      ((
        await pendingObjectionOn(
          db,
          report.moderatableType,
          report.moderatableId
        )
      )?.id ?? null)
  ) {
    refused.push('decision_objection_changed');
  }

  if (refused.length > 0 || outcome === undefined || reason === undefined) {
    throw ApiError.refused(refused);
  }

  const reviewed =
    target && outcome !== 'unavailable'
      ? {
          authorId:
            target.authorId === null
              ? null
              : scalar(
                  db
                    .select({ id: users.id })
                    .from(users)
                    .where(eq(users.id, target.authorId))
                ),
          reviewedRevisionId: target.currentRevisionId
        }
      : {
          authorId: null,
          reviewedRevisionId: report.reportedRevisionId
        };
  const [recorded] = await db
    .insert(moderationDecisions)
    .select(
      db
        .select({
          id: generatedId(),
          authorId: sql<number | null>`${reviewed.authorId}`.as('author_id'),
          createdAt: sql<string>`max(${currentTimestamp()}, coalesce(${scalar(
            db
              .select({ createdAt: max(earlier.createdAt) })
              .from(earlier)
              .where(
                and(
                  eq(earlier.moderatableType, reports.moderatableType),
                  eq(earlier.moderatableId, reports.moderatableId)
                )
              )
          )}, ''))`.as('created_at'),
          moderatableId: reports.moderatableId,
          moderatableType: reports.moderatableType,
          moderatorId: sql<null>`NULL`.as('moderator_id'),
          outcome: selected(outcome, 'outcome'),
          reason: selected(reason, 'reason'),
          reviewedRevisionId: selected(
            reviewed.reviewedRevisionId,
            'reviewed_revision_id'
          ),
          staffMemberId: selected(staffMember.id, 'staff_member_id')
        })
        .from(reports)
        .where(
          and(
            eq(reports.id, input.reportId),
            input.objectionId === undefined
              ? undefined
              : eq(
                  sql`coalesce(${objectionOn(db, latestDecisionOn(db, reports))}, 0)`,
                  input.objectionId ?? 0
                )
          )
        )
    )
    .returning({
      id: moderationDecisions.id,
      createdAt: moderationDecisions.createdAt
    });

  if (recorded === undefined) {
    throw ApiError.refused(['decision_objection_changed']);
  }

  const [answered, objections, author] = await db.batch([
    answeredReports(db, { ...report, ...recorded }),
    answeredObjections(db, { ...report, ...recorded }),
    db
      .select({ email: users.email })
      .from(moderationDecisions)
      .innerJoin(users, eq(users.id, moderationDecisions.authorId))
      .where(eq(moderationDecisions.id, recorded.id))
  ]);

  await enqueueMails(queue, [
    ...answered
      .filter((row) => present(row.reporterEmail))
      .map(
        (row): MailMessage => ({
          mail: 'decision_notified',
          reportId: row.id,
          decisionId: recorded.id
        })
      ),
    ...objections.map(
      (row): MailMessage => ({
        mail: 'objection_decided',
        decisionId: recorded.id,
        objectedDecisionId: row.objectedDecisionId
      })
    ),
    ...(objections.length === 0 &&
    outcome === 'removed' &&
    present(author[0]?.email)
      ? [{ mail: 'content_removed' as const, decisionId: recorded.id }]
      : [])
  ]);

  return {
    id: recorded.id,
    outcome,
    reason,
    moderator_email: staffMember.email,
    created_at: recorded.createdAt
  };
}
