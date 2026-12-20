import { env } from 'cloudflare:test';
import { and, asc, eq, gt, gte, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { chunks, database } from '../../db/client.ts';
import {
  chapters,
  comments,
  moderationDecisions,
  notes,
  notifications,
  pinRevisions,
  pins,
  votes
} from '../../db/schema.ts';
import { get, idsOf, send } from '../../test/client.ts';
import { dave, seedMe } from '../../test/me.ts';
import { bob, carol, variants } from '../../test/serialized.ts';
import {
  at,
  CHAPTER_CONTENT,
  IMAGE_BASE,
  ids,
  MAP_FEATURES,
  seedWorld
} from '../../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedMe(env.DB);
});

describe('GET /v2/me/notifications', () => {
  it('groups the renderable notifications from users the viewer sees', async () => {
    const { status, body } = await get('/v2/me/notifications', 'alice');

    expect(status).toBe(200);
    expect(body).toEqual({
      data: [
        {
          id: 10,
          key: 'coauthor_invited',
          click_action: '/coauthorship_invitations',
          notifiable: { id: ids.cafe, type: 'map', image: null, image_url: '' },
          notifier: bob,
          read: false,
          notifiers: [bob],
          notifiers_count: 1,
          created_at: at(10, 10),
          updated_at: at(10, 10)
        },
        {
          id: 6,
          key: 'published',
          click_action: `/chapters/${ids.secretStory}`,
          notifiable: {
            id: ids.secretStory,
            type: 'chapter',
            image: null,
            image_url: ''
          },
          notifier: carol,
          read: false,
          notifiers: [carol],
          notifiers_count: 1,
          created_at: at(10, 6),
          updated_at: at(10, 6)
        },
        {
          id: 5,
          key: 'liked',
          click_action: `/pins/${ids.shoyu}`,
          notifiable: {
            id: ids.pinComment,
            type: 'comment',
            image: variants('shoyu'),
            image_url: `${IMAGE_BASE}/shoyu/public`
          },
          notifier: carol,
          read: false,
          notifiers: [carol],
          notifiers_count: 1,
          created_at: at(10, 5),
          updated_at: at(10, 5)
        },
        {
          id: 4,
          key: 'comment',
          click_action: `/pins/${ids.shoyu}`,
          notifiable: {
            id: ids.shoyu,
            type: 'pin',
            image: variants('shoyu'),
            image_url: `${IMAGE_BASE}/shoyu/public`
          },
          notifier: bob,
          read: true,
          notifiers: [bob],
          notifiers_count: 1,
          created_at: at(10, 4),
          updated_at: at(10, 4)
        },
        {
          id: 3,
          key: 'liked',
          click_action: `/pins/${ids.shoyu}`,
          notifiable: {
            id: ids.shoyu,
            type: 'pin',
            image: variants('shoyu'),
            image_url: `${IMAGE_BASE}/shoyu/public`
          },
          notifier: bob,
          read: false,
          notifiers: [bob, carol],
          notifiers_count: 2,
          created_at: at(10, 3),
          updated_at: at(10, 3)
        }
      ],
      next_cursor: null
    });
  });

  it('leaves out the notifications on a note removed by moderation', async () => {
    const [decision] = await database(env.DB)
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Note',
        moderatableId: ids.shoyuNote,
        outcome: 'removed',
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: at(30)
      })
      .returning({ id: moderationDecisions.id });

    try {
      expect(await idsOf('/v2/me/notifications', 'alice')).toEqual([10, 6]);
    } finally {
      await database(env.DB)
        .delete(moderationDecisions)
        .where(eq(moderationDecisions.id, decision?.id ?? 0));
    }
  });

  it('pages by the latest id and keeps unread groups only on read=false', async () => {
    expect(await idsOf('/v2/me/notifications?cursor=6', 'alice')).toEqual([
      5, 4, 3
    ]);
    expect(await idsOf('/v2/me/notifications?read=false', 'alice')).toEqual([
      10, 6, 5, 3
    ]);
    expect(await idsOf('/v2/me/notifications?read=true', 'alice')).toEqual([
      10, 6, 5, 4, 3
    ]);
  });

  it('reads the first of repeated parameters and ignores unknown keys', async () => {
    expect(
      await idsOf('/v2/me/notifications?cursor=6&cursor=4', 'alice')
    ).toEqual([5, 4, 3]);
    expect(
      await idsOf('/v2/me/notifications?read=false&read=true', 'alice')
    ).toEqual([10, 6, 5, 3]);
    expect(
      await idsOf('/v2/me/notifications?read=true&read=false', 'alice')
    ).toEqual([10, 6, 5, 4, 3]);
    expect(await idsOf('/v2/me/notifications?other=6', 'alice')).toEqual([
      10, 6, 5, 4, 3
    ]);
  });

  it('reads only the false spellings as unread', async () => {
    for (const read of ['0', 'f', 'F', 'false', 'FALSE', 'off', 'OFF']) {
      expect(await idsOf(`/v2/me/notifications?read=${read}`, 'alice')).toEqual(
        [10, 6, 5, 3]
      );
    }
    for (const read of ['', 'False', 'no', 'Off']) {
      expect(await idsOf(`/v2/me/notifications?read=${read}`, 'alice')).toEqual(
        [10, 6, 5, 4, 3]
      );
    }
  });

  it('pages from the start on a blank cursor and to nothing on an invalid one', async () => {
    for (const cursor of ['', '%20']) {
      expect(
        await idsOf(`/v2/me/notifications?cursor=${cursor}`, 'alice')
      ).toEqual([10, 6, 5, 4, 3]);
    }
    for (const cursor of ['abc', '0', '-1', '1.5']) {
      expect(
        await get(`/v2/me/notifications?cursor=${cursor}`, 'alice')
      ).toEqual({ status: 200, body: { data: [], next_cursor: null } });
    }
  });
  it('leaves out notifications on missing or deleted content before paging', async () => {
    const db = database(env.DB);
    const missing = 9000;
    const hidden: [string, number][] = [
      ['Pin', ids.deletedPin],
      ['Map', ids.deletedMap],
      ['Comment', ids.deletedPinComment],
      ['Comment', ids.deletedChapterComment],
      ...['Pin', 'Map', 'Chapter', 'Comment'].flatMap((type) =>
        Array.from({ length: 4 }, (_, index): [string, number] => [
          type,
          missing + index
        ])
      )
    ];

    const rows = hidden.map(([notifiableType, notifiableId], index) => ({
      id: 101 + index,
      key: 'liked',
      notifiableType,
      notifiableId,
      notifierType: 'User',
      notifierId: ids.bob,
      recipientType: 'User',
      recipientId: ids.alice,
      read: false,
      createdAt: at(11, index),
      updatedAt: at(11, index)
    }));

    for (const group of chunks(rows, 5)) {
      await db.insert(notifications).values(group);
    }

    try {
      expect(await idsOf('/v2/me/notifications', 'alice')).toEqual([
        10, 6, 5, 4, 3
      ]);
      expect(await idsOf('/v2/me/notifications?read=false', 'alice')).toEqual([
        10, 6, 5, 3
      ]);
    } finally {
      await db.delete(notifications).where(gt(notifications.id, 100));
    }
  });

  it('lists a join on a map as a link to the map', async () => {
    const db = database(env.DB);

    await db.insert(notifications).values({
      id: 301,
      key: 'coauthor_joined',
      notifiableType: 'Map',
      notifiableId: ids.ramen,
      notifierType: 'User',
      notifierId: ids.carol,
      recipientType: 'User',
      recipientId: ids.alice,
      read: false,
      createdAt: at(13),
      updatedAt: at(13)
    });

    try {
      const { body } = await get('/v2/me/notifications', 'alice');

      expect(body.data[0]).toMatchObject({
        id: 301,
        key: 'coauthor_joined',
        click_action: `/maps/${ids.ramen}`,
        notifiable: { id: ids.ramen, type: 'map' },
        notifier: carol
      });
    } finally {
      await db.delete(notifications).where(eq(notifications.id, 301));
    }
  });

  it('leaves out a comment once it is deleted', async () => {
    const db = database(env.DB);

    await db.insert(notifications).values({
      id: 301,
      key: 'comment',
      notifiableType: 'Chapter',
      notifiableId: ids.noodleStory,
      notifierType: 'User',
      notifierId: ids.bob,
      recipientType: 'User',
      recipientId: ids.alice,
      read: false,
      createdAt: at(13),
      updatedAt: at(13)
    });

    try {
      expect(await idsOf('/v2/me/notifications', 'alice')).toEqual([
        301, 10, 6, 5, 4, 3
      ]);

      await db
        .update(comments)
        .set({ status: 'deleted' })
        .where(eq(comments.id, ids.chapterComment));

      expect(await idsOf('/v2/me/notifications', 'alice')).toEqual([
        10, 6, 5, 4, 3
      ]);
    } finally {
      await db
        .update(comments)
        .set({ status: 'published' })
        .where(eq(comments.id, ids.chapterComment));
      await db.delete(notifications).where(eq(notifications.id, 301));
    }
  });

  it('leaves out a like once it is taken back', async () => {
    const db = database(env.DB);

    await db.insert(notifications).values({
      id: 301,
      key: 'liked',
      notifiableType: 'Chapter',
      notifiableId: ids.noodleStory,
      notifierType: 'User',
      notifierId: ids.carol,
      recipientType: 'User',
      recipientId: ids.alice,
      read: false,
      createdAt: at(13),
      updatedAt: at(13)
    });

    try {
      expect(await idsOf('/v2/me/notifications', 'alice')).toEqual([
        10, 6, 5, 4, 3
      ]);
    } finally {
      await db.delete(notifications).where(eq(notifications.id, 301));
    }
  });

  it('leaves out the publication of a chapter taken back to a draft', async () => {
    const db = database(env.DB);

    await db.insert(notifications).values({
      id: 301,
      key: 'published',
      notifiableType: 'Chapter',
      notifiableId: ids.draft,
      notifierType: 'User',
      notifierId: ids.carol,
      recipientType: 'User',
      recipientId: ids.alice,
      read: false,
      createdAt: at(13),
      updatedAt: at(13)
    });

    try {
      expect(await idsOf('/v2/me/notifications', 'alice')).toEqual([
        10, 6, 5, 4, 3
      ]);
    } finally {
      await db.delete(notifications).where(eq(notifications.id, 301));
    }
  });

  it('leaves out notifications on removed content and on content of a gone map', async () => {
    const db = database(env.DB);
    const stamp = { createdAt: at(12), updatedAt: at(12) };
    const [removedPinNote] = await db
      .insert(notes)
      .values({
        pinId: ids.removedPin,
        userId: ids.alice,
        body: 'On a removed pin',
        ...stamp
      })
      .returning({ id: notes.id });
    const created: { pinId: number; noteId: number; chapterId: number }[] = [];

    for (const mapId of [ids.deletedMap, ids.removedMap]) {
      const [pin] = await db
        .insert(pins)
        .values({
          mapId,
          name: 'On a gone map',
          latitude: 35,
          longitude: 139,
          ...stamp
        })
        .returning({ id: pins.id });
      const [note] = await db
        .insert(notes)
        .values({
          pinId: pin?.id ?? 0,
          userId: ids.alice,
          body: 'On a gone map',
          ...stamp
        })
        .returning({ id: notes.id });
      const [chapter] = await db
        .insert(chapters)
        .values({
          mapId,
          userId: ids.alice,
          title: 'On a gone map',
          content: JSON.stringify(CHAPTER_CONTENT),
          mapFeatures: JSON.stringify(MAP_FEATURES),
          status: 'published',
          ...stamp
        })
        .returning({ id: chapters.id });

      created.push({
        pinId: pin?.id ?? 0,
        noteId: note?.id ?? 0,
        chapterId: chapter?.id ?? 0
      });
    }

    const hidden: [string, number][] = [
      ['Map', ids.removedMap],
      ['Note', removedPinNote?.id ?? 0],
      ['Comment', ids.removedPinComment],
      ['Comment', ids.removedChapterComment],
      ...created.flatMap(({ noteId, chapterId }): [string, number][] => [
        ['Note', noteId],
        ['Chapter', chapterId]
      ])
    ];

    await db.insert(notifications).values(
      hidden.map(([notifiableType, notifiableId], index) => ({
        id: 201 + index,
        key: 'comment',
        notifiableType,
        notifiableId,
        notifierType: 'User',
        notifierId: ids.bob,
        recipientType: 'User',
        recipientId: ids.alice,
        read: false,
        createdAt: at(12, index),
        updatedAt: at(12, index)
      }))
    );

    try {
      expect(await idsOf('/v2/me/notifications', 'alice')).toEqual([
        10, 6, 5, 4, 3
      ]);
    } finally {
      await db.delete(notifications).where(gt(notifications.id, 200));
      await db.delete(chapters).where(
        inArray(
          chapters.id,
          created.map(({ chapterId }) => chapterId)
        )
      );
      await db
        .delete(notes)
        .where(
          inArray(notes.id, [
            removedPinNote?.id ?? 0,
            ...created.map(({ noteId }) => noteId)
          ])
        );
      await db.delete(pins).where(
        inArray(
          pins.id,
          created.map(({ pinId }) => pinId)
        )
      );
    }
  });
});

describe('notifications on a note', () => {
  it('shows them as notifications on its pin and reads them', async () => {
    const db = database(env.DB);
    const [noteComment] = await db
      .insert(comments)
      .values({
        commentableType: 'Note',
        commentableId: ids.shoyuNote,
        userId: ids.alice,
        body: 'On the note',
        createdAt: at(12),
        updatedAt: at(12)
      })
      .returning({ id: comments.id });
    const [deletedNote] = await db
      .insert(notes)
      .values({
        pinId: ids.shoyu,
        userId: ids.carol,
        body: 'Gone',
        status: 'deleted',
        createdAt: at(12),
        updatedAt: at(12)
      })
      .returning({ id: notes.id });
    const notification = (
      id: number,
      notifiableType: string,
      notifiableId: number,
      notifierId: number
    ) => ({
      id,
      key: 'liked',
      notifiableType,
      notifiableId,
      notifierType: 'User',
      notifierId,
      recipientType: 'User',
      recipientId: ids.alice,
      read: false,
      createdAt: at(12, id),
      updatedAt: at(12, id)
    });

    await db.insert(votes).values({
      votableType: 'Comment',
      votableId: noteComment?.id ?? 0,
      voterType: 'User',
      voterId: ids.carol,
      voteFlag: true,
      createdAt: at(12),
      updatedAt: at(12)
    });
    await db
      .insert(notifications)
      .values([
        notification(201, 'Note', ids.shoyuNote, ids.bob),
        notification(202, 'Comment', noteComment?.id ?? 0, ids.carol),
        notification(203, 'Note', deletedNote?.id ?? 0, ids.bob)
      ]);

    try {
      const { body } = await get('/v2/me/notifications', 'alice');
      const image = {
        image: variants('shoyu'),
        image_url: `${IMAGE_BASE}/shoyu/public`
      };

      expect(body.data.slice(0, 2)).toMatchObject([
        {
          id: 202,
          click_action: `/pins/${ids.shoyu}`,
          notifiable: { id: noteComment?.id, type: 'comment', ...image }
        },
        {
          id: 201,
          click_action: `/pins/${ids.shoyu}`,
          notifiable: { id: ids.shoyu, type: 'pin', ...image }
        }
      ]);

      const read = await send('PUT', '/me/notifications/201', 'alice');
      const stored = await db
        .select({ id: notifications.id, read: notifications.read })
        .from(notifications)
        .where(inArray(notifications.id, [1, 2, 3, 9, 201]))
        .orderBy(asc(notifications.id));

      expect(read.body).toMatchObject({
        id: 201,
        read: true,
        notifiable: { id: ids.shoyu, type: 'pin' }
      });
      expect(stored).toEqual([
        { id: 1, read: true },
        { id: 2, read: true },
        { id: 3, read: true },
        { id: 9, read: false },
        { id: 201, read: true }
      ]);
    } finally {
      await db.delete(notifications).where(gte(notifications.id, 200));
      await db
        .update(notifications)
        .set({ read: false })
        .where(inArray(notifications.id, [1, 2, 3, 9]));
      await db
        .delete(votes)
        .where(
          and(
            eq(votes.votableType, 'Comment'),
            eq(votes.votableId, noteComment?.id ?? 0)
          )
        );
      await db.delete(comments).where(eq(comments.body, 'On the note'));
      await db.delete(notes).where(eq(notes.id, deletedNote?.id ?? 0));
    }
  });
});

describe('notifications on a note whose pin was deleted', () => {
  it('leaves them out, as the note is hidden with its pin', async () => {
    const db = database(env.DB);
    const [hiddenNote] = await db
      .insert(notes)
      .values({
        pinId: ids.deletedPin,
        userId: ids.alice,
        body: 'Hidden with its pin',
        createdAt: at(13),
        updatedAt: at(13)
      })
      .returning({ id: notes.id });

    await db.insert(notifications).values({
      id: 301,
      key: 'liked',
      notifiableType: 'Note',
      notifiableId: hiddenNote?.id ?? 0,
      notifierType: 'User',
      notifierId: ids.bob,
      recipientType: 'User',
      recipientId: ids.alice,
      read: false,
      createdAt: at(13),
      updatedAt: at(13)
    });

    try {
      expect(await idsOf('/v2/me/notifications', 'alice')).not.toContain(301);
    } finally {
      await db.delete(notifications).where(eq(notifications.id, 301));
      await db.delete(notes).where(eq(notes.id, hiddenNote?.id ?? 0));
    }
  });
});

describe('GET /v2/me/pins', () => {
  it('lists once each pin the viewer wrote notes on and may see, newest note first, leaving out a pin they placed but may no longer see', async () => {
    const before = await idsOf('/v2/me/pins', 'alice');
    const db = database(env.DB);
    const [hidden] = await db
      .insert(pins)
      .values({
        mapId: ids.removedMap,
        name: 'On a removed map',
        latitude: 35,
        longitude: 139,
        status: 'published',
        createdAt: at(40),
        updatedAt: at(40)
      })
      .returning({ id: pins.id });

    await db.insert(pinRevisions).values({
      pinId: hidden?.id ?? 0,
      userId: ids.alice,
      name: 'On a removed map',
      latitude: 35,
      longitude: 139,
      createdAt: at(40),
      updatedAt: at(40)
    });

    const added = await db
      .insert(notes)
      .values(
        [ids.latte, hidden?.id ?? 0, ids.latte].map((pinId, index) => ({
          pinId,
          userId: ids.alice,
          body: 'Alice was here',
          createdAt: at(41 + index),
          updatedAt: at(41 + index)
        }))
      )
      .returning({ id: notes.id });

    try {
      expect(await idsOf('/v2/me/pins', 'alice')).toEqual([
        ids.latte,
        ...before
      ]);
    } finally {
      await db.delete(notes).where(
        inArray(
          notes.id,
          added.map(({ id }) => id)
        )
      );
      await db
        .delete(pinRevisions)
        .where(eq(pinRevisions.pinId, hidden?.id ?? 0));
      await db.delete(pins).where(eq(pins.id, hidden?.id ?? 0));
    }
  });

  it('reads the first of repeated cursors and rejects a malformed one', async () => {
    const first = await get('/v2/me/pins', 'alice');

    expect(first.status).toBe(200);
    for (const query of ['?cursor=', '?cursor=&cursor=%25', '?other=%25']) {
      expect(await get(`/v2/me/pins${query}`, 'alice')).toEqual(first);
    }
    for (const query of ['?cursor=%25', '?cursor=%25&cursor=']) {
      expect((await get(`/v2/me/pins${query}`, 'alice')).status).toBe(400);
    }
  });
});

describe('blocked and muted accounts', () => {
  it('lists the accounts under an active block or mute', async () => {
    expect(await get('/v2/me/blocks', 'alice')).toEqual({
      status: 200,
      body: {
        data: [
          {
            id: dave,
            name: 'Dave',
            biography: null,
            image: null,
            image_url: ''
          }
        ],
        next_cursor: null
      }
    });
    expect(await get('/v2/me/mutes', 'carol')).toEqual({
      status: 200,
      body: {
        data: [{ ...bob, biography: null }],
        next_cursor: null
      }
    });
    expect(await idsOf('/v2/me/blocks?cursor=1', 'alice')).toEqual([]);
    expect(await idsOf('/v2/me/blocks?cursor=abc', 'alice')).toEqual([]);
  });

  it('reads the first of repeated cursors and starts over on a blank one', async () => {
    expect(await idsOf('/v2/me/blocks?cursor=', 'alice')).toEqual([dave]);
    expect(await idsOf('/v2/me/blocks?cursor=%20', 'alice')).toEqual([dave]);
    expect(await idsOf('/v2/me/blocks?cursor=&cursor=1', 'alice')).toEqual([
      dave
    ]);
    expect(await idsOf('/v2/me/blocks?cursor=abc&cursor=', 'alice')).toEqual(
      []
    );
    expect(await idsOf('/v2/me/mutes?cursor=&cursor=1', 'carol')).toEqual([
      ids.bob
    ]);
    expect(await idsOf('/v2/me/mutes?cursor=1&cursor=', 'carol')).toEqual([]);
  });
});
