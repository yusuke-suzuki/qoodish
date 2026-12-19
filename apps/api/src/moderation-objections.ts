import type {
  ModeratableType,
  ModerationObjection
} from '@qoodish/api-contract';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  isNotNull,
  lt,
  lte,
  max,
  not,
  notExists,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import {
  constraintViolated,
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
  staffMembers
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import type { MessageKey } from './i18n/index.ts';
import { first } from './routing.ts';
import type { ActingStaffMember } from './staff-members.ts';

const OBJECTABLE_FOR_MONTHS = 6;

const JAPAN_UTC_OFFSET_MS = 9 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

const RECORDING_GRACE_MS = 14 * DAY_MS;

const OBJECTION_PERIOD_INTRODUCED_AT = Date.parse('2027-01-08T00:00:00+09:00');

type CalendarDay = { year: number; month: number; day: number };

function dayInJapan(at: number): CalendarDay {
  const local = new Date(at + JAPAN_UTC_OFFSET_MS);

  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth(),
    day: local.getUTCDate()
  };
}

function shiftedByMonths(
  { year, month, day }: CalendarDay,
  months: number
): CalendarDay {
  const first = new Date(Date.UTC(year, month + months, 1));
  const length = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();

  return {
    year: first.getUTCFullYear(),
    month: first.getUTCMonth(),
    day: Math.min(day, length)
  };
}

function startInJapan({ year, month, day }: CalendarDay): number {
  return Date.UTC(year, month, day) - JAPAN_UTC_OFFSET_MS;
}

function periodStart(decidedAt: number): CalendarDay {
  return dayInJapan(Math.max(decidedAt, OBJECTION_PERIOD_INTRODUCED_AT));
}

export function lastObjectableDay(decidedAt: number): string {
  const last = shiftedByMonths(periodStart(decidedAt), OBJECTABLE_FOR_MONTHS);

  return new Date(startInJapan(last) + JAPAN_UTC_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
}

export function objectableUntil(decidedAt: number): number {
  return (
    startInJapan(
      shiftedByMonths(periodStart(decidedAt), OBJECTABLE_FOR_MONTHS)
    ) + DAY_MS
  );
}

export function heldUntil(decidedAt: number): number {
  return objectableUntil(decidedAt) + RECORDING_GRACE_MS;
}

export function heldSince(at: number): number {
  if (at < heldUntil(OBJECTION_PERIOD_INTRODUCED_AT)) {
    return 0;
  }

  return startInJapan(
    shiftedByMonths(dayInJapan(at - RECORDING_GRACE_MS), -OBJECTABLE_FOR_MONTHS)
  );
}

const objected = alias(moderationDecisions, 'objected');
const later = alias(moderationDecisions, 'later_decisions');
const answered = alias(reports, 'answered_reports');

function pendingObjection(db: Database): SQL {
  return notExists(
    db
      .select({ id: later.id })
      .from(later)
      .where(
        and(
          eq(later.moderatableType, objected.moderatableType),
          eq(later.moderatableId, objected.moderatableId),
          gt(later.id, objected.id)
        )
      )
  );
}

export function objectionPending(
  db: Database,
  type: ModeratableType | SQLWrapper,
  id: SQLWrapper | number
): SQL {
  return exists(
    db
      .select({ id: moderationObjections.id })
      .from(moderationObjections)
      .innerJoin(objected, eq(objected.id, moderationObjections.decisionId))
      .where(
        and(
          eq(objected.moderatableType, type),
          eq(objected.moderatableId, id),
          pendingObjection(db)
        )
      )
  );
}

function reportOn(
  db: Database,
  decision: typeof objected | typeof moderationDecisions
): SQL<number | null> {
  return scalar(
    db
      .select({ id: answered.id })
      .from(answered)
      .where(
        and(
          eq(answered.moderatableType, decision.moderatableType),
          eq(answered.moderatableId, decision.moderatableId),
          lte(answered.createdAt, decision.createdAt)
        )
      )
      .orderBy(desc(answered.createdAt), desc(answered.id))
      .limit(1)
  );
}

function objectionRows(db: Database) {
  return db
    .select({
      id: moderationObjections.id,
      decisionId: moderationObjections.decisionId,
      reportId: reportOn(db, objected).as('report_id'),
      moderatableType: objected.moderatableType,
      moderatableId: objected.moderatableId,
      details: moderationObjections.details,
      recordedBy: staffMembers.email,
      createdAt: moderationObjections.createdAt
    })
    .from(moderationObjections)
    .innerJoin(objected, eq(objected.id, moderationObjections.decisionId))
    .innerJoin(
      staffMembers,
      eq(staffMembers.id, moderationObjections.staffMemberId)
    )
    .$dynamic();
}

function objectionJson(row: {
  id: number;
  decisionId: number;
  reportId: number | null;
  moderatableType: string;
  moderatableId: number;
  details: string;
  recordedBy: string;
  createdAt: string;
}): ModerationObjection {
  return {
    id: row.id,
    decision_id: row.decisionId,
    report_id: row.reportId,
    moderatable_type: row.moderatableType as ModeratableType,
    moderatable_id: row.moderatableId,
    details: row.details,
    recorded_by: row.recordedBy,
    created_at: row.createdAt
  };
}

export async function pendingObjections(
  db: Database
): Promise<ModerationObjection[]> {
  const rows = await objectionRows(db)
    .where(pendingObjection(db))
    .orderBy(asc(moderationObjections.createdAt), asc(moderationObjections.id));

  return rows.map(objectionJson);
}

export async function pendingObjectionOn(
  db: Database,
  type: string,
  id: number
): Promise<ModerationObjection | null> {
  const [row] = await objectionRows(db)
    .where(
      and(
        eq(objected.moderatableType, type),
        eq(objected.moderatableId, id),
        pendingObjection(db)
      )
    )
    .orderBy(asc(moderationObjections.createdAt), asc(moderationObjections.id))
    .limit(1);

  return row ? objectionJson(row) : null;
}

function superseded(db: Database): SQL {
  return exists(
    db
      .select({ id: later.id })
      .from(later)
      .where(
        and(
          eq(later.moderatableType, moderationDecisions.moderatableType),
          eq(later.moderatableId, moderationDecisions.moderatableId),
          gt(later.id, moderationDecisions.id)
        )
      )
  );
}

export function objectionOn(db: Database, decisionId: SQLWrapper): SQL<number> {
  return scalar(
    db
      .select({ id: moderationObjections.id })
      .from(moderationObjections)
      .where(eq(moderationObjections.decisionId, decisionId))
  );
}

export function latestDecisionOn(
  db: Database,
  content: {
    moderatableType: SQLWrapper | string;
    moderatableId: SQLWrapper | number;
  },
  before?: SQLWrapper | number
): SQL<number> {
  return scalar(
    db
      .select({ id: max(later.id) })
      .from(later)
      .where(
        and(
          eq(later.moderatableType, content.moderatableType),
          eq(later.moderatableId, content.moderatableId),
          before === undefined ? undefined : lt(later.id, before)
        )
      )
  );
}

export function answersObjection(db: Database): SQL {
  return isNotNull(
    objectionOn(
      db,
      latestDecisionOn(db, moderationDecisions, moderationDecisions.id)
    )
  );
}

function objectable(db: Database): SQL {
  return and(
    eq(moderationDecisions.outcome, 'removed'),
    isNotNull(reportOn(db, moderationDecisions))
  ) as SQL;
}

export function removalInForce(db: Database): SQL {
  return and(
    eq(moderationDecisions.outcome, 'removed'),
    not(superseded(db))
  ) as SQL;
}

function openToObjection(db: Database): SQL {
  return and(
    removalInForce(db),
    objectable(db),
    not(answersObjection(db))
  ) as SQL;
}

export async function recordObjection(
  db: Database,
  staffMember: ActingStaffMember,
  input: { decisionId: number; details: string }
): Promise<ModerationObjection> {
  const decision = first(
    await db
      .select({
        createdAt: moderationDecisions.createdAt,
        superseded: superseded(db).mapWith(Boolean).as('superseded'),
        objectable: objectable(db).mapWith(Boolean).as('objectable'),
        answersObjection: answersObjection(db)
          .mapWith(Boolean)
          .as('answers_objection')
      })
      .from(moderationDecisions)
      .where(eq(moderationDecisions.id, input.decisionId))
  );
  const refused: MessageKey[] = [];

  if (decision.superseded) {
    refused.push('objection_decision_superseded');
  } else if (!decision.objectable) {
    refused.push('objection_decision_not_objectable');
  } else if (decision.answersObjection) {
    refused.push('objection_already_decided');
  } else if (Date.now() >= heldUntil(Date.parse(decision.createdAt))) {
    refused.push('objection_period_over');
  }

  if (refused.length > 0) {
    throw ApiError.refused(refused);
  }

  const [recorded] = await db
    .insert(moderationObjections)
    .select(
      db
        .select({
          id: generatedId(),
          createdAt: selected(currentTimestamp(), 'created_at'),
          decisionId: moderationDecisions.id,
          details: selected(input.details, 'details'),
          staffMemberId: selected(staffMember.id, 'staff_member_id')
        })
        .from(moderationDecisions)
        .where(
          and(eq(moderationDecisions.id, input.decisionId), openToObjection(db))
        )
    )
    .returning({ id: moderationObjections.id })
    .catch((error: unknown) => {
      if (
        constraintViolated(error, 'UNIQUE', moderationObjections.decisionId)
      ) {
        throw ApiError.refused(['objection_already_pending']);
      }

      throw error;
    });

  if (recorded === undefined) {
    throw ApiError.refused(['objection_decision_superseded']);
  }

  return objectionJson(
    first(
      await objectionRows(db).where(eq(moderationObjections.id, recorded.id))
    )
  );
}
