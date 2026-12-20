import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';
import { database } from '../../db/client.ts';
import {
  maps,
  moderationDecisions,
  moderationObjections,
  reports,
  users
} from '../../db/schema.ts';
import { underModeration } from '../../reports.ts';
import { sendAsStaff } from '../../test/client.ts';
import { STAFF, seedStaff } from '../../test/staff.ts';
import { at, ids, seedWorld } from '../../test/world.ts';

const db = () => database(env.DB);

const DECISIONS = { removed: 31, kept: 32, superseded: 33, latest: 34 };

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function object(body: unknown, email: string = STAFF.moderator.email) {
  return sendAsStaff('POST', '/admin/moderation_objections', email, body);
}

const WITHIN_EVERY_PERIOD = Date.parse('2027-03-01T00:00:00Z');
const AFTER_EVERY_PERIOD = Date.parse('2027-09-01T00:00:00Z');

async function held(mapId: number): Promise<boolean> {
  const [row] = await db()
    .select({ id: maps.id })
    .from(maps)
    .where(
      and(
        eq(maps.id, mapId),
        underModeration(db(), 'Map', maps.id, AFTER_EVERY_PERIOD)
      )
    );

  return row !== undefined;
}

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedStaff(env.DB);
  await db()
    .update(users)
    .set({ email: 'alice@example.com' })
    .where(eq(users.id, ids.alice));
  await db()
    .insert(reports)
    .values([
      {
        id: 41,
        moderatableType: 'Map',
        moderatableId: ids.ramen,
        reporterId: ids.bob,
        category: 'spam',
        locale: 'en',
        createdAt: at(1)
      },
      {
        id: 42,
        moderatableType: 'Pin',
        moderatableId: ids.shoyu,
        reporterId: ids.bob,
        category: 'spam',
        locale: 'en',
        createdAt: at(1)
      }
    ]);
  await db()
    .insert(moderationDecisions)
    .values([
      {
        id: DECISIONS.removed,
        moderatableType: 'Map',
        moderatableId: ids.ramen,
        authorId: ids.alice,
        outcome: 'removed',
        reason: 'Spam.',
        staffMemberId: STAFF.moderator.id,
        createdAt: at(2)
      },
      {
        id: DECISIONS.kept,
        moderatableType: 'Pin',
        moderatableId: ids.shoyu,
        outcome: 'kept',
        reason: 'Fine.',
        staffMemberId: STAFF.moderator.id,
        createdAt: at(2)
      },
      {
        id: DECISIONS.superseded,
        moderatableType: 'Comment',
        moderatableId: ids.pinComment,
        outcome: 'removed',
        reason: 'Hate.',
        staffMemberId: STAFF.moderator.id,
        createdAt: at(2)
      },
      {
        id: DECISIONS.latest,
        moderatableType: 'Comment',
        moderatableId: ids.pinComment,
        outcome: 'kept',
        reason: 'Reinstated.',
        staffMemberId: STAFF.moderator.id,
        createdAt: at(3)
      }
    ]);
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(WITHIN_EVERY_PERIOD);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('POST /admin/moderation_objections', () => {
  it('records an objection that holds the removed content until a decision answers it', async () => {
    expect(await held(ids.ramen)).toBe(false);

    const { status, body } = await object({
      decision_id: DECISIONS.removed,
      details: 'It is\r\nmy own photo.'
    });

    expect(status).toBe(201);
    expect(body).toEqual({
      id: expect.any(Number),
      decision_id: DECISIONS.removed,
      report_id: 41,
      moderatable_type: 'Map',
      moderatable_id: ids.ramen,
      details: 'It is\nmy own photo.',
      recorded_by: STAFF.moderator.email,
      created_at: expect.stringMatching(TIMESTAMP)
    });
    expect(await held(ids.ramen)).toBe(true);
    expect(
      (
        await sendAsStaff(
          'GET',
          '/admin/moderation_objections',
          STAFF.reader.email
        )
      ).body
    ).toEqual([body]);

    const again = await object({
      decision_id: DECISIONS.removed,
      details: 'x'
    });

    expect(again.status).toBe(409);
    expect(again.body.detail).toContain('has already been recorded');

    const upheld = await sendAsStaff(
      'POST',
      '/admin/reports/41/decision',
      STAFF.moderator.email,
      { outcome: 'removed', reason: 'Not their own photo.' }
    );

    expect(
      (
        await sendAsStaff(
          'GET',
          '/admin/moderation_objections',
          STAFF.reader.email
        )
      ).body
    ).toEqual([]);

    const second = await object({
      decision_id: `#${upheld.body.id}`,
      details: 'Still mine.'
    });

    expect(second.status).toBe(409);
    expect(second.body.detail).toContain('decided only once');
  });

  it('refuses an objection to a decision that removed nothing or is no longer the latest', async () => {
    const kept = await object({ decision_id: DECISIONS.kept, details: 'x' });
    const superseded = await object({
      decision_id: DECISIONS.superseded,
      details: 'x'
    });

    expect(kept.status).toBe(409);
    expect(kept.body.detail).toContain('cannot be objected to');
    expect(superseded.status).toBe(409);
    expect(superseded.body.detail).toContain('A later decision');
    expect(await db().$count(moderationObjections)).toBe(1);
  });

  it('refuses an objection to a decision that answers no report', async () => {
    const [decision] = await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Note',
        moderatableId: ids.shoyuNote,
        outcome: 'removed',
        reason: 'Spam.',
        createdAt: at(2)
      })
      .returning({ id: moderationDecisions.id });
    const { status, body } = await object({
      decision_id: decision?.id,
      details: 'x'
    });

    expect(status).toBe(409);
    expect(body.detail).toContain('cannot be objected to');
  });

  it('answers 422 for a malformed number or a blank objection, and 404 for a decision that does not exist', async () => {
    const prefixed = await object({ decision_id: '31a', details: 'x' });
    const blank = await object({
      decision_id: DECISIONS.removed,
      details: ' '
    });
    const missing = await object({ decision_id: 999, details: 'x' });

    expect(prefixed.status).toBe(422);
    expect(prefixed.body.detail).toContain('Decision number must be');
    expect(blank.status).toBe(422);
    expect(blank.body.detail).toBe('Details must be filled in.');
    expect(missing.status).toBe(404);
  });

  it('refuses an objection once the time to record one has passed', async () => {
    await db()
      .insert(reports)
      .values({
        moderatableType: 'Pin',
        moderatableId: ids.latte,
        reporterId: ids.bob,
        category: 'spam',
        locale: 'en',
        createdAt: at(4)
      });
    const [decision] = await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Pin',
        moderatableId: ids.latte,
        outcome: 'removed',
        reason: 'Spam.',
        createdAt: at(5)
      })
      .returning({ id: moderationDecisions.id });

    vi.setSystemTime(AFTER_EVERY_PERIOD);

    const { status, body } = await object({
      decision_id: decision?.id,
      details: 'x'
    });

    expect(status).toBe(409);
    expect(body.detail).toContain('can no longer be recorded');
  });

  it('forbids staff who cannot decide reports', async () => {
    const { status } = await object(
      { decision_id: DECISIONS.removed, details: 'x' },
      STAFF.reader.email
    );

    expect(status).toBe(403);
  });
});
