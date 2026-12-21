import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { currentTimestamp, database } from '../db/client.ts';
import {
  blocks,
  comments,
  moderationDecisions,
  reports
} from '../db/schema.ts';
import { get, send } from '../test/client.ts';
import { pinNoteOf, pinRevisionsOf } from '../test/records.ts';
import { at, ids, seedWorld } from '../test/world.ts';

const db = () => database(env.DB);

async function filed(id: number) {
  const [row] = await db().select().from(reports).where(eq(reports.id, id));

  return row;
}

async function reportCount() {
  return db().$count(reports);
}

beforeAll(async () => {
  await seedWorld(env.DB);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /reports', () => {
  it('files a report with a snapshot of the content and queues its mails', async () => {
    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');

    const { status, body } = await send('POST', '/reports', 'bob', {
      moderatable_type: 'Pin',
      moderatable_id: ids.shoyu,
      category: 'harassment',
      details: 'Targets me\r\nby name.'
    });

    expect(status).toBe(201);
    expect(body).toEqual({
      id: expect.any(Number),
      category: 'harassment',
      status: 'pending',
      created_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/)
    });
    expect(await filed(body.id)).toMatchObject({
      reporterId: ids.bob,
      moderatableType: 'Pin',
      moderatableId: ids.shoyu,
      category: 'harassment',
      details: 'Targets me\nby name.',
      locale: 'en',
      reportedRevisionId: 1,
      createdAt: body.created_at
    });
    expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
      { body: { mail: 'report_received', reportId: body.id } },
      { body: { mail: 'report_acknowledged', reportId: body.id } }
    ]);
  });

  it('files reports on a note, a comment, a map, a chapter, a journal and a user, recording the revision reported', async () => {
    const targets = [
      ['Note', ids.shoyuNote, 'bob', 1],
      ['Comment', ids.pinComment, 'alice', null],
      ['Comment', ids.chapterComment, 'carol', null],
      ['Map', ids.ramen, 'bob', 1],
      ['Chapter', ids.noodleStory, 'bob', 1],
      ['Journal', 1, 'bob', null],
      ['User', ids.alice, 'bob', null]
    ] as const;

    for (const [type, id, reporter, revisionId] of targets) {
      const { status, body } = await send('POST', '/reports', reporter, {
        moderatable_type: type,
        moderatable_id: String(id),
        category: 'spam'
      });

      expect(status, type).toBe(201);
      expect((await filed(body.id))?.reportedRevisionId, type).toBe(revisionId);
    }
  });

  it('files a report on a comment on the note of a pin the user can see', async () => {
    const comment = async (pinId: number, body: string) => {
      const [row] = await db()
        .insert(comments)
        .values({
          commentableType: 'Note',
          commentableId: await pinNoteOf(pinId),
          userId: ids.alice,
          body,
          createdAt: at(30),
          updatedAt: at(30)
        })
        .returning({ id: comments.id });

      return row?.id ?? 0;
    };
    const reportOn = (id: number) =>
      send('POST', '/reports', 'bob', {
        moderatable_type: 'Comment',
        moderatable_id: String(id),
        category: 'spam'
      });
    const shown = await reportOn(await comment(ids.shoyu, 'On the note'));
    const hidden = await reportOn(await comment(ids.secretPin, 'In secret'));

    expect(shown.status).toBe(201);
    expect(hidden.status).toBe(404);
  });

  it('files a report on a comment on a note besides the pin author one', async () => {
    const posted = await send('POST', `/pins/${ids.shoyu}/notes`, 'carol', {
      body: 'Carol on Shoyu'
    });
    const [comment] = await db()
      .insert(comments)
      .values({
        commentableType: 'Note',
        commentableId: posted.body.notes[1].id,
        userId: ids.alice,
        body: 'On the note of Carol',
        createdAt: at(30),
        updatedAt: at(30)
      })
      .returning({ id: comments.id });
    const { status } = await send('POST', '/reports', 'bob', {
      moderatable_type: 'Comment',
      moderatable_id: String(comment?.id),
      category: 'spam'
    });

    expect(status).toBe(201);
  });

  it('answers 404 on a note the reporter cannot reference', async () => {
    const created = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Ramen to Share',
      comment: 'Alice first',
      latitude: 35.6,
      longitude: 139.6
    });
    const posted = await send(
      'POST',
      `/pins/${created.body.id}/notes`,
      'carol',
      {
        body: 'Carol next'
      }
    );
    const carolNote = posted.body.notes.at(-1).id as number;
    const report = (reporter: string, id: number) =>
      send('POST', '/reports', reporter, {
        moderatable_type: 'Note',
        moderatable_id: id,
        category: 'spam'
      });

    await db()
      .insert(blocks)
      .values({ blockerId: ids.carol, blockedId: ids.bob, createdAt: at(30) });

    try {
      const before = await reportCount();

      expect((await report('bob', carolNote)).status).toBe(404);
      expect((await report('bob', await pinNoteOf(ids.secretPin))).status).toBe(
        404
      );

      await db().insert(moderationDecisions).values({
        moderatableType: 'Note',
        moderatableId: carolNote,
        outcome: 'removed',
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: currentTimestamp()
      });

      expect((await report('alice', carolNote)).status).toBe(404);
      expect(await reportCount()).toBe(before);
    } finally {
      await db().delete(blocks).where(eq(blocks.blockerId, ids.carol));
      await db()
        .delete(moderationDecisions)
        .where(
          and(
            eq(moderationDecisions.moderatableType, 'Note'),
            eq(moderationDecisions.moderatableId, carolNote)
          )
        );
    }
  });

  it('answers 404 on comments by a user who blocks the reporter', async () => {
    await db()
      .insert(blocks)
      .values({ blockerId: ids.bob, blockedId: ids.carol, createdAt: at(30) });

    try {
      const before = await reportCount();

      for (const id of [ids.pinComment, ids.chapterComment]) {
        const { status } = await send('POST', '/reports', 'carol', {
          moderatable_type: 'Comment',
          moderatable_id: id,
          category: 'spam'
        });

        expect(status, String(id)).toBe(404);
      }

      expect(await reportCount()).toBe(before);
    } finally {
      await db().delete(blocks).where(eq(blocks.blockerId, ids.bob));
    }
  });

  it('files reports on content by a user the reporter blocks', async () => {
    await db()
      .insert(blocks)
      .values({
        blockerId: ids.carol,
        blockedId: ids.alice,
        createdAt: at(30)
      });

    const filedIds: number[] = [];

    try {
      const targets = [
        ['Pin', ids.shoyu],
        ['Note', ids.shoyuNote],
        ['Map', ids.ramen],
        ['Chapter', ids.noodleStory]
      ] as const;

      for (const [type, id] of targets) {
        const { status, body } = await send('POST', '/reports', 'carol', {
          moderatable_type: type,
          moderatable_id: id,
          category: 'spam'
        });

        expect(status, type).toBe(201);
        filedIds.push(body.id);
      }
    } finally {
      await db().delete(blocks).where(eq(blocks.blockerId, ids.carol));
      await db().delete(reports).where(inArray(reports.id, filedIds));
    }
  });

  it('records the locale of the request', async () => {
    const { body } = await send(
      'POST',
      '/reports',
      'carol',
      { moderatable_type: 'Pin', moderatable_id: ids.latte, category: 'spam' },
      'ja'
    );

    expect((await filed(body.id))?.locale).toBe('ja');
  });

  it('answers 404 on content the reporter cannot reference', async () => {
    const before = await reportCount();

    for (const moderatable_id of [ids.secretPin, ids.removedPin, 999, 'x']) {
      const { status } = await send('POST', '/reports', 'bob', {
        moderatable_type: 'Pin',
        moderatable_id,
        category: 'spam'
      });

      expect(status).toBe(404);
    }

    expect(await reportCount()).toBe(before);
  });

  it('answers 400 on a type that cannot be reported', async () => {
    expect(
      await send('POST', '/reports', 'bob', {
        moderatable_type: 'Vote',
        moderatable_id: 1,
        category: 'spam'
      })
    ).toEqual({
      status: 400,
      body: {
        title: 'This content cannot be reported.',
        status: 400,
        detail: 'This content cannot be reported.',
        type: 'tag:qoodish.com,2026:report_type_not_supported'
      }
    });
  });

  it('refuses a second report while the first waits for a decision', async () => {
    const report = {
      moderatable_type: 'Chapter',
      moderatable_id: ids.cafeStory,
      category: 'spam'
    };

    expect((await send('POST', '/reports', 'alice', report)).status).toBe(201);

    const sendBatch = vi.spyOn(env.MAIL_QUEUE, 'sendBatch');
    const before = await reportCount();

    expect(
      await send(
        'POST',
        '/reports',
        'alice',
        { ...report, category: 'hate' },
        'ja'
      )
    ).toEqual({
      status: 409,
      body: {
        title:
          '対象はすでに報告を受け付けており、確認が完了するまで再度報告することはできません。',
        status: 409,
        detail:
          '対象はすでに報告を受け付けており、確認が完了するまで再度報告することはできません。',
        type: 'tag:qoodish.com,2026:duplicate_pending_report'
      }
    });
    expect(await reportCount()).toBe(before);
    expect(sendBatch).not.toHaveBeenCalled();
    expect((await send('POST', '/reports', 'carol', report)).status).toBe(201);
  });

  it('files a second report once the first was decided', async () => {
    const report = {
      moderatable_type: 'User',
      moderatable_id: ids.carol,
      category: 'spam'
    };

    expect((await send('POST', '/reports', 'bob', report)).status).toBe(201);

    await db().insert(moderationDecisions).values({
      moderatableType: 'User',
      moderatableId: ids.carol,
      outcome: 'kept',
      reason: 'Not spam.',
      staffMemberId: 1,
      createdAt: currentTimestamp()
    });

    expect(
      (await send('POST', '/reports', 'bob', { ...report, category: 'hate' }))
        .status
    ).toBe(201);
  });

  it('refuses a report on the own content', async () => {
    expect(
      await send('POST', '/reports', 'alice', {
        moderatable_type: 'Pin',
        moderatable_id: ids.shoyu,
        category: 'spam'
      })
    ).toEqual({
      status: 422,
      body: {
        title: 'Reporter is the author and cannot report their own post.',
        status: 422,
        detail: 'Reporter is the author and cannot report their own post.',
        type: 'tag:qoodish.com,2026:report_own_content'
      }
    });
  });

  it('counts the editor of the current pin revision as the author of a pin', async () => {
    const created = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Shared Ramen',
      comment: 'Alice wrote this',
      latitude: 35.6,
      longitude: 139.6
    });
    const pinId = created.body.id as number;
    const report = (reporter: string) =>
      send('POST', '/reports', reporter, {
        moderatable_type: 'Pin',
        moderatable_id: pinId,
        category: 'spam'
      });

    expect(created.body.reportable).toBe(false);
    expect((await report('alice')).status).toBe(422);

    await send('PATCH', `/pins/${pinId}`, 'carol', {
      name: 'Renamed Ramen',
      latitude: 35.6,
      longitude: 139.6,
      property_option_ids: []
    });

    const fromCarol = await report('carol');
    const fromAlice = await report('alice');
    const revisions = await pinRevisionsOf(pinId);

    expect((await get(`/pins/${pinId}`, 'carol')).body.reportable).toBe(false);
    expect((await get(`/pins/${pinId}`, 'alice')).body.reportable).toBe(true);
    expect(fromCarol.status).toBe(422);
    expect(fromAlice.status).toBe(201);
    expect(await filed(fromAlice.body.id)).toMatchObject({
      reportedRevisionId: revisions.at(-1)?.id
    });
  });

  it('answers 422 with the reasons a report is invalid', async () => {
    const target = { moderatable_type: 'Map', moderatable_id: ids.cafe };
    const detailOf = async (
      payload: Record<string, unknown>,
      language?: string
    ) =>
      (
        await send(
          'POST',
          '/reports',
          'alice',
          { ...target, ...payload },
          language
        )
      ).body.detail;

    expect(await detailOf({})).toBe('Reason for reporting must be selected.');
    expect(await detailOf({ category: 'abuse' })).toBe(
      'Reason for reporting must be selected.'
    );
    expect(await detailOf({ category: 'copyright', details: ' ' })).toBe(
      'Details must be filled in.'
    );
    expect(await detailOf({ category: 'other' }, 'ja')).toBe(
      '詳しい内容をご記入ください。'
    );
    expect(
      await detailOf({ category: 'spam', details: 'a'.repeat(2001) })
    ).toBe('Details must be 2000 characters or fewer.');
    expect(
      await detailOf({ category: 'abuse', details: 'a'.repeat(2001) }, 'ja')
    ).toBe(
      '報告の理由を選択してください。詳しい内容は 2000 文字以内でご記入ください。'
    );
    expect(
      await detailOf({ category: 'spam', details: `${'a'.repeat(2000)}\r` })
    ).toBeUndefined();
  });

  it('ignores who the payload claims filed the report', async () => {
    const { status, body } = await send('POST', '/reports', 'carol', {
      moderatable_type: 'Map',
      moderatable_id: ids.ramen,
      category: 'spam',
      reporter_email: 'other@example.com',
      reporter_id: ids.bob,
      evidence_url: 'https://example.com/original'
    });

    expect(status).toBe(201);
    expect((await filed(body.id))?.reporterId).toBe(ids.carol);
  });

  it('answers 401 without authentication', async () => {
    expect(
      (
        await send('POST', '/reports', undefined, {
          moderatable_type: 'Pin',
          moderatable_id: ids.shoyu,
          category: 'spam'
        })
      ).status
    ).toBe(401);
  });
});
