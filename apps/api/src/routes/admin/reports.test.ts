import { env } from 'cloudflare:test';
import { eq, inArray } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { currentTimestamp, database, timestampAgo } from '../../db/client.ts';
import {
  comments,
  moderationDecisions,
  moderationObjections,
  pinRevisions,
  pins,
  reports,
  users
} from '../../db/schema.ts';
import { sendAsStaff } from '../../test/client.ts';
import { STAFF, seedStaff } from '../../test/staff.ts';
import { at, ids, seedWorld } from '../../test/world.ts';

const db = () => database(env.DB);

const REPORTS = {
  shoyuByBob: 1,
  pinCommentOrphaned: 2,
  decidedMap: 3,
  shoyuByCarol: 4,
  latteByAlice: 5,
  latteByCarol: 6,
  latteByBob: 7,
  chapterComment: 8,
  journal: 9,
  missingPin: 10,
  editedUser: 11
};

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function report(
  id: number,
  moderatableType: string,
  moderatableId: number,
  reporterId: number | null,
  createdAt: string,
  overrides: Partial<typeof reports.$inferInsert> = {}
): typeof reports.$inferInsert {
  return {
    id,
    moderatableType,
    moderatableId,
    reporterId,
    category: 'spam',
    locale: 'en',
    createdAt,
    ...overrides
  };
}

async function file(rows: (typeof reports.$inferInsert)[]): Promise<void> {
  for (const row of rows) {
    await db().insert(reports).values(row);
  }
}

async function recorded(id: number) {
  const [row] = await db()
    .select()
    .from(moderationDecisions)
    .where(eq(moderationDecisions.id, id));

  return row;
}

async function decisionCount() {
  return db().$count(moderationDecisions);
}

function decide(reportId: number | string, body: unknown, language?: string) {
  return sendAsStaff(
    'POST',
    `/admin/reports/${reportId}/decision`,
    STAFF.moderator.email,
    body,
    language
  );
}

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedStaff(env.DB);

  await db()
    .update(users)
    .set({ email: 'alice@example.com', locale: 'ja' })
    .where(eq(users.id, ids.alice));
  await db()
    .update(users)
    .set({ email: 'bob@example.com' })
    .where(eq(users.id, ids.bob));

  await file([
    report(REPORTS.shoyuByBob, 'Pin', ids.shoyu, ids.bob, at(28, 1), {
      reportedRevisionId: 1
    }),
    report(
      REPORTS.pinCommentOrphaned,
      'Comment',
      ids.pinComment,
      null,
      at(28, 2),
      { category: 'hate' }
    ),
    report(REPORTS.decidedMap, 'Map', ids.removedMap, ids.carol, at(16)),
    report(REPORTS.shoyuByCarol, 'Pin', ids.shoyu, ids.carol, at(28, 3)),
    report(REPORTS.latteByAlice, 'Pin', ids.latte, ids.alice, at(10)),
    report(REPORTS.latteByCarol, 'Pin', ids.latte, ids.carol, at(12), {
      category: 'other',
      details: 'Offensive.',
      locale: 'ja'
    }),
    report(REPORTS.latteByBob, 'Pin', ids.latte, ids.bob, at(13)),
    report(
      REPORTS.chapterComment,
      'Comment',
      ids.chapterComment,
      ids.alice,
      at(14)
    ),
    report(REPORTS.journal, 'Journal', 1, ids.bob, at(15)),
    report(REPORTS.missingPin, 'Pin', 999, ids.bob, at(18), {
      reportedRevisionId: 42
    }),
    report(REPORTS.editedUser, 'User', ids.carol, ids.bob, at(19), {
      reportedRevisionId: 5
    })
  ]);
  await db()
    .insert(moderationDecisions)
    .values([
      {
        id: 7,
        moderatableType: 'Pin',
        moderatableId: ids.latte,
        outcome: 'kept',
        reason: 'Not spam.',
        staffMemberId: STAFF.moderator.id,
        createdAt: at(11)
      },
      {
        id: 8,
        moderatableType: 'User',
        moderatableId: ids.carol,
        outcome: 'kept',
        reason: 'Fine.',
        staffMemberId: null,
        reviewedRevisionId: 5,
        createdAt: at(1)
      },
      {
        id: 9,
        moderatableType: 'User',
        moderatableId: ids.carol,
        outcome: 'kept',
        reason: 'Still fine.',
        staffMemberId: STAFF.moderator.id,
        reviewedRevisionId: 6,
        createdAt: at(1, 1)
      }
    ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('admin authorization', () => {
  it('answers 401 without an Access assertion', async () => {
    expect(
      await sendAsStaff('GET', '/admin/reports', undefined, undefined, 'ja')
    ).toEqual({
      status: 401,
      body: {
        title: 'Unauthorized',
        status: 401,
        detail: '認証エラーが発生しました。'
      }
    });
  });

  it('answers 401 for an assertion of another application or a blank email', async () => {
    for (const claims of [
      { email: STAFF.moderator.email, aud: ['another-aud'] },
      { email: '   ' }
    ]) {
      expect((await sendAsStaff('GET', '/admin/reports', claims)).status).toBe(
        401
      );
    }
  });

  it('answers 403 to an Access user who is not active staff or lacks the permission', async () => {
    for (const email of [
      'stranger@example.com',
      STAFF.revoked.email,
      STAFF.roleless.email
    ]) {
      expect(await sendAsStaff('GET', '/admin/reports', email)).toEqual({
        status: 403,
        body: {
          title: 'Forbidden',
          status: 403,
          detail: 'Operation not allowed.'
        }
      });
    }
  });

  it('checks the permission before looking the report up', async () => {
    expect(
      (await sendAsStaff('GET', '/admin/reports/999', STAFF.roleless.email))
        .status
    ).toBe(403);
    expect(
      (await sendAsStaff('GET', '/admin/reports/999', undefined)).status
    ).toBe(401);
  });

  it('finds the staff member regardless of case and surrounding spaces', async () => {
    expect(
      (await sendAsStaff('GET', '/admin/reports', ' Staff@Example.COM ')).status
    ).toBe(200);
  });
});

describe('GET /admin/reports', () => {
  it('lists the pending reports oldest first without the reporter email', async () => {
    const { status, body } = await sendAsStaff(
      'GET',
      '/admin/reports',
      STAFF.reader.email
    );

    expect(status).toBe(200);
    expect(body.map((item: { id: number }) => item.id)).toEqual([
      REPORTS.latteByCarol,
      REPORTS.latteByBob,
      REPORTS.chapterComment,
      REPORTS.journal,
      REPORTS.missingPin,
      REPORTS.editedUser,
      REPORTS.shoyuByBob,
      REPORTS.pinCommentOrphaned,
      REPORTS.shoyuByCarol
    ]);
    expect(body.slice(-3)).toEqual([
      {
        id: REPORTS.shoyuByBob,
        category: 'spam',
        moderatable_type: 'Pin',
        moderatable_id: ids.shoyu,
        reporter: { id: ids.bob, name: 'Bob' },
        created_at: at(28, 1)
      },
      {
        id: REPORTS.pinCommentOrphaned,
        category: 'hate',
        moderatable_type: 'Comment',
        moderatable_id: ids.pinComment,
        reporter: null,
        created_at: at(28, 2)
      },
      expect.objectContaining({ id: REPORTS.shoyuByCarol })
    ]);
  });
});

describe('GET /admin/reports/:id', () => {
  it('shows a report with its snapshot, history and sibling reports', async () => {
    const { status, body } = await sendAsStaff(
      'GET',
      `/admin/reports/${REPORTS.latteByCarol}`,
      STAFF.reader.email
    );

    expect(status).toBe(200);
    expect(body).toEqual({
      id: REPORTS.latteByCarol,
      category: 'other',
      moderatable_type: 'Pin',
      moderatable_id: ids.latte,
      reporter: { id: ids.carol, name: 'Carol' },
      created_at: at(12),
      status: 'pending',
      locale: 'ja',
      details: 'Offensive.',
      content_snapshot: null,
      reported_content: null,
      target_available: true,
      moderatable_parent: null,
      target_author_id: ids.bob,
      target_map_id: ids.cafe,
      edited_since_filed: false,
      decisions: [
        {
          id: 7,
          outcome: 'kept',
          reason: 'Not spam.',
          moderator_email: STAFF.moderator.email,
          created_at: at(11),
          reviewed_as_filed: false
        }
      ],
      other_pending_reports: [
        {
          id: REPORTS.latteByBob,
          category: 'spam',
          moderatable_type: 'Pin',
          moderatable_id: ids.latte,
          reporter: { id: ids.bob, name: 'Bob' },
          created_at: at(13)
        }
      ],
      pending_objection: null
    });
  });

  it('reads the status from the latest decision made since the report', async () => {
    const { body } = await sendAsStaff(
      'GET',
      `/admin/reports/${REPORTS.latteByAlice}`,
      STAFF.reader.email
    );

    expect(body.status).toBe('kept');
    expect(
      body.other_pending_reports.map((item: { id: number }) => item.id)
    ).toEqual([REPORTS.latteByCarol, REPORTS.latteByBob]);
  });

  it('names the content a comment or a journal belongs to', async () => {
    const parentOf = async (reportId: number) =>
      (
        await sendAsStaff(
          'GET',
          `/admin/reports/${reportId}`,
          STAFF.reader.email
        )
      ).body.moderatable_parent;

    expect(await parentOf(REPORTS.pinCommentOrphaned)).toEqual({
      type: 'Pin',
      id: ids.shoyu
    });
    expect(await parentOf(REPORTS.chapterComment)).toEqual({
      type: 'Chapter',
      id: ids.noodleStory
    });
    expect(await parentOf(REPORTS.journal)).toEqual({
      type: 'User',
      id: ids.alice
    });
  });

  it('names the pin of a comment on its note', async () => {
    const [comment] = await db()
      .insert(comments)
      .values({
        commentableType: 'Note',
        commentableId: ids.shoyuNote,
        userId: ids.bob,
        body: 'On the note',
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: comments.id });

    await file([report(100, 'Comment', comment?.id ?? 0, ids.carol, at(30))]);

    try {
      const { body } = await sendAsStaff(
        'GET',
        '/admin/reports/100',
        STAFF.reader.email
      );

      expect(body.moderatable_parent).toEqual({ type: 'Pin', id: ids.shoyu });
    } finally {
      await db().delete(reports).where(eq(reports.id, 100));
      await db()
        .delete(comments)
        .where(eq(comments.id, comment?.id ?? 0));
    }
  });

  it('names the pin of a note', async () => {
    await file([report(104, 'Note', ids.shoyuNote, ids.carol, at(30))]);

    try {
      const { body } = await sendAsStaff(
        'GET',
        '/admin/reports/104',
        STAFF.reader.email
      );

      expect(body).toMatchObject({
        moderatable_type: 'Note',
        moderatable_parent: { type: 'Pin', id: ids.shoyu },
        target_available: true
      });
    } finally {
      await db().delete(reports).where(eq(reports.id, 104));
    }
  });

  it('names the author of the target and the map it appears on', async () => {
    await file([
      report(105, 'Note', ids.shoyuNote, ids.carol, at(30)),
      report(106, 'Chapter', ids.noodleStory, ids.carol, at(30))
    ]);

    const contextOf = async (reportId: number) => {
      const { body } = await sendAsStaff(
        'GET',
        `/admin/reports/${reportId}`,
        STAFF.reader.email
      );

      return { author: body.target_author_id, map: body.target_map_id };
    };

    try {
      expect(await contextOf(REPORTS.shoyuByBob)).toEqual({
        author: ids.alice,
        map: ids.ramen
      });
      expect(await contextOf(105)).toEqual({
        author: ids.alice,
        map: ids.ramen
      });
      expect(await contextOf(REPORTS.pinCommentOrphaned)).toEqual({
        author: ids.bob,
        map: ids.ramen
      });
      expect(await contextOf(REPORTS.chapterComment)).toEqual({
        author: ids.bob,
        map: ids.ramen
      });
      expect(await contextOf(106)).toEqual({
        author: ids.alice,
        map: ids.ramen
      });
      expect(await contextOf(REPORTS.decidedMap)).toEqual({
        author: ids.bob,
        map: ids.removedMap
      });
      expect(await contextOf(REPORTS.journal)).toEqual({
        author: ids.alice,
        map: null
      });
      expect(await contextOf(REPORTS.editedUser)).toEqual({
        author: ids.carol,
        map: null
      });
      expect(await contextOf(REPORTS.missingPin)).toEqual({
        author: null,
        map: null
      });
    } finally {
      await db()
        .delete(reports)
        .where(inArray(reports.id, [105, 106]));
    }
  });

  it('names the editor of its current revision as the author of a pin, or the map owner once that account is gone', async () => {
    const place = { latitude: 35.6, longitude: 139.6, status: 'published' };
    const [pin] = await db()
      .insert(pins)
      .values({
        ...place,
        mapId: ids.ramen,
        name: 'Renamed Ramen',
        createdAt: at(30),
        updatedAt: at(31)
      })
      .returning();
    const [revision] = await db()
      .insert(pinRevisions)
      .values({
        ...place,
        pinId: pin.id,
        userId: ids.carol,
        name: 'Renamed Ramen',
        createdAt: at(31),
        updatedAt: at(31)
      })
      .returning();

    await db()
      .update(pins)
      .set({ currentRevisionId: revision.id })
      .where(eq(pins.id, pin.id));
    await file([report(105, 'Pin', pin.id, ids.bob, at(32))]);

    try {
      const { body } = await sendAsStaff(
        'GET',
        '/admin/reports/105',
        STAFF.reader.email
      );

      expect(body.target_author_id).toBe(ids.carol);

      const decided = await decide(105, {
        outcome: 'removed',
        reason: 'Spam.'
      });

      expect(await recorded(decided.body.id)).toMatchObject({
        authorId: ids.carol,
        reviewedRevisionId: revision.id
      });

      await db()
        .update(pinRevisions)
        .set({ userId: null })
        .where(eq(pinRevisions.id, revision.id));

      expect(
        (await sendAsStaff('GET', '/admin/reports/105', STAFF.reader.email))
          .body.target_author_id
      ).toBe(ids.alice);
    } finally {
      await db()
        .delete(moderationDecisions)
        .where(eq(moderationDecisions.moderatableId, pin.id));
      await db().delete(reports).where(eq(reports.id, 105));
    }
  });

  it('tells a gone target and an edit since the report', async () => {
    const show = async (reportId: number) =>
      (
        await sendAsStaff(
          'GET',
          `/admin/reports/${reportId}`,
          STAFF.reader.email
        )
      ).body;

    expect(await show(REPORTS.missingPin)).toMatchObject({
      target_available: false,
      moderatable_parent: null,
      edited_since_filed: false,
      decisions: [],
      other_pending_reports: []
    });
    expect(await show(REPORTS.shoyuByBob)).toMatchObject({
      content_snapshot: 'Shoyu Ramen',
      reported_content: { body: 'Shoyu Ramen', image_urls: [] },
      target_available: true,
      edited_since_filed: false
    });
    expect(await show(REPORTS.editedUser)).toMatchObject({
      status: 'pending',
      target_available: true,
      edited_since_filed: true,
      decisions: [
        {
          id: 8,
          moderator_email: null,
          reviewed_as_filed: true
        },
        {
          id: 9,
          moderator_email: STAFF.moderator.email,
          reviewed_as_filed: false
        }
      ]
    });
  });

  it('answers 404 for a report that does not exist', async () => {
    for (const reportId of [999, 'x']) {
      expect(
        (
          await sendAsStaff(
            'GET',
            `/admin/reports/${reportId}`,
            STAFF.reader.email
          )
        ).status
      ).toBe(404);
    }
  });
});

describe('POST /admin/reports/:report_id/decision', () => {
  it('removes the content, records it as reviewed now and queues the mails', async () => {
    const filedAt = currentTimestamp();

    await file([
      report(101, 'Map', ids.ramen, ids.bob, at(1)),
      report(102, 'Map', ids.ramen, ids.carol, at(2)),
      report(103, 'Map', ids.ramen, null, at(3))
    ]);

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const { status, body } = await decide(101, {
      outcome: 'removed',
      reason: 'Hate\r\nspeech.',
      staff_member_id: STAFF.administrator.id
    });

    expect(status).toBe(201);
    expect(body).toEqual({
      id: expect.any(Number),
      outcome: 'removed',
      reason: 'Hate\nspeech.',
      moderator_email: STAFF.moderator.email,
      created_at: expect.stringMatching(TIMESTAMP)
    });
    expect(body.created_at >= filedAt).toBe(true);
    expect(await recorded(body.id)).toEqual({
      id: body.id,
      moderatableType: 'Map',
      moderatableId: ids.ramen,
      authorId: ids.alice,
      moderatorId: null,
      staffMemberId: STAFF.moderator.id,
      outcome: 'removed',
      reason: 'Hate\nspeech.',
      reviewedRevisionId: 1,
      createdAt: body.created_at
    });
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
      {
        body: { mail: 'decision_notified', reportId: 101, decisionId: body.id }
      },
      { body: { mail: 'content_removed', decisionId: body.id } }
    ]);
    expect(
      (await sendAsStaff('GET', '/admin/reports/102', STAFF.reader.email)).body
        .status
    ).toBe('removed');
  });

  it('removes a note and tells its author', async () => {
    await file([report(105, 'Note', ids.shoyuNote, ids.bob, at(30))]);

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');

    try {
      const { status, body } = await decide(105, {
        outcome: 'removed',
        reason: 'Spam.'
      });

      expect(status).toBe(201);
      expect(await recorded(body.id)).toMatchObject({
        moderatableType: 'Note',
        moderatableId: ids.shoyuNote,
        authorId: ids.alice,
        outcome: 'removed',
        reviewedRevisionId: 1
      });
      expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
        {
          body: {
            mail: 'decision_notified',
            reportId: 105,
            decisionId: body.id
          }
        },
        { body: { mail: 'content_removed', decisionId: body.id } }
      ]);
    } finally {
      await db()
        .delete(moderationDecisions)
        .where(eq(moderationDecisions.moderatableType, 'Note'));
      await db().delete(reports).where(eq(reports.id, 105));
    }
  });

  it('answers only the reports filed since the previous decision', async () => {
    await file([
      report(104, 'Map', ids.ramen, ids.bob, currentTimestamp()),
      report(105, 'Map', ids.ramen, ids.alice, currentTimestamp())
    ]);

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const { status, body } = await decide(104, {
      outcome: 'kept',
      reason: 'Objection upheld.'
    });

    expect(status).toBe(201);
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
      {
        body: { mail: 'decision_notified', reportId: 104, decisionId: body.id }
      },
      {
        body: { mail: 'decision_notified', reportId: 105, decisionId: body.id }
      }
    ]);
  });

  it('records a decision after the latest one on its content even when the clock that made the other ran ahead', async () => {
    const ahead = timestampAgo(-60 * 60 * 1000);

    await file([report(150, 'Map', ids.ramen, ids.bob, currentTimestamp())]);
    await db().insert(moderationDecisions).values({
      moderatableType: 'Map',
      moderatableId: ids.ramen,
      outcome: 'removed',
      reason: 'Spam.',
      createdAt: ahead
    });

    const { status, body } = await decide(150, {
      outcome: 'kept',
      reason: 'Fine after all.'
    });

    expect(status).toBe(201);
    expect(body.created_at).toBe(ahead);
    expect(
      (await sendAsStaff('GET', '/admin/reports/150', STAFF.reader.email)).body
        .status
    ).toBe('kept');
  });

  it('keeps a journal and tells only the reporters with an address', async () => {
    await file([report(106, 'Journal', 1, null, at(20))]);

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const { status, body } = await decide(106, {
      outcome: 'kept',
      reason: 'Fine.'
    });

    expect(status).toBe(201);
    expect(await recorded(body.id)).toMatchObject({
      moderatableType: 'Journal',
      moderatableId: 1,
      authorId: ids.alice,
      reviewedRevisionId: null
    });
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
      {
        body: {
          mail: 'decision_notified',
          reportId: REPORTS.journal,
          decisionId: body.id
        }
      }
    ]);
  });

  it('queues nothing when nobody has an address to tell', async () => {
    await file([report(109, 'User', ids.bob, null, at(20))]);

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const { status, body } = await decide(109, {
      outcome: 'kept',
      reason: 'Fine.'
    });

    expect(status).toBe(201);
    expect(await recorded(body.id)).toMatchObject({
      moderatableType: 'User',
      moderatableId: ids.bob,
      authorId: ids.bob
    });
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it('removes content whose author has no address without telling the author', async () => {
    await file([
      report(107, 'Comment', ids.removedPinComment, ids.bob, currentTimestamp())
    ]);

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const { status, body } = await decide(107, {
      outcome: 'removed',
      reason: 'Harassment.'
    });

    expect(status).toBe(201);
    expect(await recorded(body.id)).toMatchObject({
      authorId: ids.carol
    });
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
      {
        body: { mail: 'decision_notified', reportId: 107, decisionId: body.id }
      }
    ]);
  });

  it('closes a report whose target is gone with what the report recorded', async () => {
    const { status, body } = await decide(REPORTS.missingPin, {
      outcome: 'unavailable',
      reason: 'The author deleted the pin.'
    });

    expect(status).toBe(201);
    expect(await recorded(body.id)).toMatchObject({
      moderatableType: 'Pin',
      moderatableId: 999,
      authorId: null,
      reviewedRevisionId: 42,
      staffMemberId: STAFF.moderator.id
    });
    expect(
      (
        await sendAsStaff(
          'GET',
          `/admin/reports/${REPORTS.missingPin}`,
          STAFF.reader.email
        )
      ).body
    ).toMatchObject({
      status: 'unavailable',
      decisions: [{ id: body.id, reviewed_as_filed: true }]
    });
  });

  it('answers every reason a decision is refused, with 409 for the state of its target', async () => {
    await file([report(108, 'Pin', 998, ids.bob, at(21))]);

    const before = await decisionCount();
    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const refusalOf = async (
      reportId: number,
      body: unknown,
      language?: string
    ) => {
      const res = await decide(reportId, body, language);

      return {
        status: res.status,
        title: res.body.title,
        detail: res.body.detail,
        type: res.body.type
      };
    };
    const detailOf = async (
      reportId: number,
      body: unknown,
      language?: string
    ) => {
      const refusal = await refusalOf(reportId, body, language);

      expect(refusal.status).toBe(422);
      return refusal.detail;
    };

    expect(
      await detailOf(REPORTS.journal, { outcome: 'removed', reason: 'x' })
    ).toBe(
      'Target type is an account or a journal, which cannot be removed. Choose "Keep the content" instead.'
    );
    expect(
      await detailOf(
        REPORTS.editedUser,
        { outcome: 'removed', reason: 'x' },
        'ja'
      )
    ).toBe(
      '対象の種類がアカウントか手帳の場合は、非表示にできません。「対象を維持する」を選んでください。'
    );
    expect(await refusalOf(108, { outcome: 'kept', reason: 'x' })).toEqual({
      status: 409,
      title:
        'Target is gone. Choose "Close because the content is gone" instead.',
      detail:
        'Target is gone. Choose "Close because the content is gone" instead.',
      type: 'tag:qoodish.com,2026:decision_target_gone'
    });
    expect(
      await refusalOf(REPORTS.shoyuByBob, {
        outcome: 'unavailable',
        reason: 'x'
      })
    ).toEqual({
      status: 409,
      title:
        'Target is still there. Choose "Keep the content" or "Remove the content" instead.',
      detail:
        'Target is still there. Choose "Keep the content" or "Remove the content" instead.',
      type: 'tag:qoodish.com,2026:decision_target_present'
    });
    expect(
      await detailOf(REPORTS.shoyuByBob, { outcome: 'deleted' }, 'ja')
    ).toBe('対応結果を選択してください。理由を入力してください。');
    expect(await detailOf(REPORTS.shoyuByBob, { reason: 'Fine.' })).toBe(
      'Outcome must be selected.'
    );
    for (const reason of [{ text: 'Fine.' }, ' \r\n', null]) {
      expect(
        await detailOf(REPORTS.shoyuByBob, { outcome: 'kept', reason })
      ).toBe('Reason must be filled in.');
    }
    expect(await detailOf(108, { outcome: 1, reason: 'x' })).toBe(
      'Outcome must be selected. Target is gone. Choose "Close because the content is gone" instead.'
    );
    expect(await decisionCount()).toBe(before);
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it('answers 404 for a report that does not exist', async () => {
    for (const reportId of [999, 'x']) {
      expect(
        (await decide(reportId, { outcome: 'kept', reason: 'x' })).status
      ).toBe(404);
    }
  });

  it('forbids staff without the permission to decide', async () => {
    const before = await decisionCount();

    for (const email of [STAFF.reader.email, STAFF.revoked.email]) {
      expect(
        (
          await sendAsStaff(
            'POST',
            `/admin/reports/${REPORTS.shoyuByCarol}/decision`,
            email,
            { outcome: 'kept', reason: 'Fine.' }
          )
        ).status
      ).toBe(403);
    }
    expect(
      (
        await sendAsStaff(
          'POST',
          `/admin/reports/${REPORTS.shoyuByCarol}/decision`,
          undefined,
          { outcome: 'kept', reason: 'Fine.' }
        )
      ).status
    ).toBe(401);
    expect(await decisionCount()).toBe(before);
  });
});

describe('answering an objection', () => {
  async function objected(
    reportId: number,
    moderatableType: string,
    moderatableId: number
  ) {
    await file([
      report(reportId, moderatableType, moderatableId, ids.bob, at(20))
    ]);

    const [removal] = await db()
      .insert(moderationDecisions)
      .values({
        moderatableType,
        moderatableId,
        authorId: ids.alice,
        outcome: 'removed',
        reason: 'Spam.',
        staffMemberId: STAFF.moderator.id,
        createdAt: at(21)
      })
      .returning({ id: moderationDecisions.id });
    const [objection] = await db()
      .insert(moderationObjections)
      .values({
        decisionId: removal?.id ?? 0,
        details: 'It is mine.',
        staffMemberId: STAFF.moderator.id,
        createdAt: at(22)
      })
      .returning({ id: moderationObjections.id });

    return { removalId: removal?.id ?? 0, objectionId: objection?.id ?? 0 };
  }

  it('shows the objection on its report until a decision answers it, and tells the author who objected', async () => {
    const { removalId, objectionId } = await objected(
      201,
      'Comment',
      ids.pinComment
    );
    const before = await sendAsStaff(
      'GET',
      '/admin/reports/201',
      STAFF.reader.email
    );

    expect(before.body.pending_objection).toEqual({
      id: objectionId,
      decision_id: removalId,
      report_id: 201,
      moderatable_type: 'Comment',
      moderatable_id: ids.pinComment,
      details: 'It is mine.',
      recorded_by: STAFF.moderator.email,
      created_at: at(22)
    });

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const { status, body } = await decide(201, {
      outcome: 'kept',
      reason: 'Fine after all.'
    });

    expect(status).toBe(201);
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
      {
        body: {
          mail: 'objection_decided',
          decisionId: body.id,
          objectedDecisionId: removalId
        }
      }
    ]);
    expect(
      (await sendAsStaff('GET', '/admin/reports/201', STAFF.reader.email)).body
    ).toMatchObject({ status: 'kept', pending_objection: null });
  });

  it('tells the author who objected when the content is gone by the time of the decision', async () => {
    const { removalId } = await objected(202, 'Pin', 998);
    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const { status, body } = await decide(202, {
      outcome: 'unavailable',
      reason: 'The pin was deleted.'
    });

    expect(status).toBe(201);
    expect(sendBatch).toHaveBeenCalledWith(
      expect.arrayContaining([
        {
          body: {
            mail: 'objection_decided',
            decisionId: body.id,
            objectedDecisionId: removalId
          }
        }
      ])
    );
  });

  it('refuses a decision made without seeing the objection it would answer', async () => {
    const { objectionId } = await objected(203, 'Pin', 997);
    const stale = await decide(203, {
      outcome: 'unavailable',
      reason: 'Gone.',
      objection_id: null
    });

    expect(stale.status).toBe(409);
    expect(stale.body.detail).toContain('has changed since you opened');

    const seen = await decide(203, {
      outcome: 'unavailable',
      reason: 'Gone.',
      objection_id: objectionId
    });

    expect(seen.status).toBe(201);
  });
});
