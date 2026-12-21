import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { database, timestampAgo } from '../db/client.ts';
import {
  blocks,
  commentRevisions,
  comments,
  moderationDecisions,
  mutes,
  noteRevisions,
  notes,
  notifications,
  pinRevisions,
  pins,
  votes
} from '../db/schema.ts';
import { get, send } from '../test/client.ts';
import {
  commentNotifications,
  commentRevisionsOf,
  likedNotifications,
  likesBy,
  notesOf,
  pinNoteOf,
  pinRevisionsOf
} from '../test/records.ts';
import { dave, seedDave, seedRelations } from '../test/relations.ts';
import { alice, bob, carol } from '../test/serialized.ts';
import { at, ids, seedWorld } from '../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
  await seedRelations(env.DB);
});

const DAY_MS = 24 * 60 * 60 * 1000;
const db = () => database(env.DB);

type NoteBody = {
  id: number;
  liked: boolean;
  likes_count: number;
  comments: { id: number; body: string; liked: boolean; likes_count: number }[];
};

function shoyuNoteIn(pin: { notes: NoteBody[] }): NoteBody | undefined {
  return pin.notes.find(({ id }) => id === ids.shoyuNote);
}

function bodies(pin: { notes: NoteBody[] }) {
  return (shoyuNoteIn(pin)?.comments ?? []).map(({ body }) => body);
}

describe('pins', () => {
  it('serializes the viewer state of a pin and its comments', async () => {
    const { status, body } = await get(`/pins/${ids.shoyu}`, 'carol');

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: ids.shoyu,
      editable: true,
      notes: [
        {
          id: ids.shoyuNote,
          comments: [
            {
              id: ids.pinComment,
              author: bob,
              body: `Comment ${ids.pinComment}`,
              liked: false,
              likes_count: 1,
              pin_id: ids.shoyu
            }
          ],
          liked: true,
          likes_count: 2
        }
      ]
    });
  });

  it('marks the pin editable for every editor of its map and for no one else', async () => {
    const responses = await Promise.all(
      (['alice', 'carol', 'bob'] as const).map((user) =>
        get(`/pins/${ids.shoyu}`, user)
      )
    );

    expect(
      responses.map(({ status, body }) => [status, body.editable])
    ).toEqual([
      [200, true],
      [200, true],
      [200, false]
    ]);
  });

  it('lists the notes on a pin the viewer may see, oldest first', async () => {
    const note = (userId: number, minute: number, status = 'published') => ({
      pinId: ids.shoyu,
      userId,
      body: `Note ${minute}`,
      status,
      createdAt: at(minute),
      updatedAt: at(minute)
    });
    const added = await db()
      .insert(notes)
      .values([
        note(ids.bob, 40),
        note(dave.id, 41),
        note(ids.carol, 42, 'deleted'),
        note(ids.carol, 43)
      ])
      .returning({ id: notes.id });
    const [bobNote, daveNote, , carolNote] = added.map(({ id }) => id);
    const [like] = await db()
      .insert(votes)
      .values({
        votableType: 'Note',
        votableId: bobNote ?? 0,
        voterType: 'User',
        voterId: ids.carol,
        createdAt: at(44),
        updatedAt: at(44)
      })
      .returning({ id: votes.id });

    try {
      const asCarol = await get(`/pins/${ids.shoyu}`, 'carol');

      expect(asCarol.body.notes).toMatchObject([
        {
          id: ids.shoyuNote,
          author: { ...alice, blocking: false, muting: false },
          body: 'Notes on Shoyu Ramen',
          comments: [{ id: ids.pinComment, pin_id: ids.shoyu }],
          editable: false,
          liked: true,
          likes_count: 2
        },
        {
          id: bobNote,
          author: bob,
          body: 'Note 40',
          images: [],
          comments: [],
          editable: false,
          liked: true,
          likes_count: 1,
          created_at: at(40)
        },
        { id: daveNote, author: { id: dave.id } },
        { id: carolNote, author: carol, editable: true, liked: false }
      ]);
      expect(
        (await get(`/pins/${ids.shoyu}`, 'alice')).body.notes.map(
          ({ id }: { id: number }) => id
        )
      ).toEqual([ids.shoyuNote, carolNote]);
    } finally {
      await db()
        .delete(votes)
        .where(eq(votes.id, like?.id ?? 0));
      await db()
        .delete(notes)
        .where(
          inArray(
            notes.id,
            added.map(({ id }) => id)
          )
        );
    }
  });

  it('hides the note of a writer the viewer mutes, whoever placed the pin', async () => {
    await db()
      .insert(mutes)
      .values({ muterId: ids.carol, mutedId: ids.alice, createdAt: at(45) });

    try {
      expect(
        (await get(`/pins/${ids.shoyu}`, 'carol')).body.notes.map(
          ({ id }: { id: number }) => id
        )
      ).toEqual([]);
    } finally {
      await db().delete(mutes).where(eq(mutes.muterId, ids.carol));
    }
  });

  it('shows a pin placed by someone who blocks the viewer, on a map the viewer may read', async () => {
    const [pin] = await db()
      .insert(pins)
      .values({
        mapId: ids.ramen,
        name: 'Placed by Bob',
        latitude: 35,
        longitude: 139,
        createdAt: at(40),
        updatedAt: at(40)
      })
      .returning({ id: pins.id });
    const pinId = pin?.id ?? 0;

    await db()
      .insert(pinRevisions)
      .values({
        pinId,
        userId: ids.bob,
        name: 'Placed by Bob',
        latitude: 35,
        longitude: 139,
        createdAt: at(40),
        updatedAt: at(40)
      });
    await db()
      .insert(notes)
      .values({
        pinId,
        userId: ids.alice,
        body: 'Alice writes',
        createdAt: at(41),
        updatedAt: at(41)
      });
    await db()
      .insert(blocks)
      .values({ blockerId: ids.bob, blockedId: ids.carol, createdAt: at(42) });

    try {
      const { status, body } = await get(`/pins/${pinId}`, 'carol');

      expect(status).toBe(200);
      expect(body.notes).toMatchObject([{ body: 'Alice writes' }]);
    } finally {
      await db()
        .delete(blocks)
        .where(
          and(eq(blocks.blockerId, ids.bob), eq(blocks.blockedId, ids.carol))
        );
      await db().delete(notes).where(eq(notes.pinId, pinId));
      await db().delete(pinRevisions).where(eq(pinRevisions.pinId, pinId));
      await db().delete(pins).where(eq(pins.id, pinId));
    }
  });

  it('hides comments by users the viewer mutes', async () => {
    const { body } = await get(`/pins/${ids.shoyu}`, 'alice');

    expect(body).toMatchObject({
      editable: true,
      notes: [{ liked: false, comments: [] }]
    });
  });
});

describe('POST/DELETE /pins/:pinId/notes/:noteId/like', () => {
  it('likes a pin once and notifies its author once', async () => {
    const path = `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/like`;
    const unliked = await send('DELETE', path, 'bob');
    const missing = await send('DELETE', path, 'bob');
    const liked = await send('POST', path, 'bob');
    const again = await send('POST', path, 'bob');

    await send('DELETE', path, 'bob');
    await send('POST', path, 'bob');

    expect(unliked).toMatchObject({
      status: 200,
      body: { id: ids.shoyu }
    });
    expect(shoyuNoteIn(unliked.body)).toMatchObject({
      liked: false,
      likes_count: 1
    });
    expect(missing.status).toBe(404);
    expect(shoyuNoteIn(liked.body)).toMatchObject({
      liked: true,
      likes_count: 2
    });
    expect(shoyuNoteIn(again.body)).toMatchObject({
      liked: true,
      likes_count: 2
    });
    expect(await likesBy(ids.bob, 'Note', ids.shoyuNote)).toHaveLength(1);
    expect(await likedNotifications('Note', ids.shoyuNote)).toEqual([
      { notifierId: ids.bob, recipientId: ids.alice }
    ]);
  });

  it('lets the author like their own pin without a notification', async () => {
    const { body } = await send(
      'POST',
      `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/like`,
      'alice'
    );

    expect(shoyuNoteIn(body)).toMatchObject({ liked: true, likes_count: 3 });
    expect(await likedNotifications('Note', ids.shoyuNote)).toHaveLength(1);
  });

  it('answers 404 on a pin the user cannot see', async () => {
    expect(
      (
        await send(
          'POST',
          `/pins/${ids.secretPin}/notes/${await pinNoteOf(ids.secretPin)}/like`,
          'bob'
        )
      ).status
    ).toBe(404);
  });
});

describe('POST/DELETE /pins/:pinId/notes/:noteId/comments/:commentId/like', () => {
  it('likes a comment and answers with the pin', async () => {
    const path = `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments/${ids.pinComment}/like`;
    const liked = await send('POST', path, 'carol');
    const comment = shoyuNoteIn(liked.body)?.comments.find(
      ({ id }: { id: number }) => id === ids.pinComment
    );

    expect(liked.status).toBe(200);
    expect(comment).toMatchObject({ liked: true, likes_count: 2 });
    expect(await likedNotifications('Comment', ids.pinComment)).toEqual([
      { notifierId: ids.carol, recipientId: ids.bob }
    ]);

    const unliked = await send('DELETE', path, 'carol');

    expect(
      shoyuNoteIn(unliked.body)?.comments.find(
        ({ id }: { id: number }) => id === ids.pinComment
      )
    ).toMatchObject({ liked: false, likes_count: 1 });
  });

  it('answers 404 on a deleted comment', async () => {
    expect(
      (
        await send(
          'POST',
          `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments/${ids.deletedPinComment}/like`,
          'carol'
        )
      ).status
    ).toBe(404);
  });
});

describe('comments on a note', () => {
  let commentId: number;

  it('records a comment with its revision and notifies the author', async () => {
    const { status, body } = await send(
      'POST',
      `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments`,
      'bob',
      { comment: 'Nice\r\nbowl' }
    );
    const [comment] = await db()
      .select()
      .from(comments)
      .where(eq(comments.body, 'Nice\nbowl'));

    commentId = comment?.id ?? 0;

    expect(status).toBe(200);
    expect(body.id).toBe(ids.shoyu);
    expect(bodies(body)).toContain('Nice\nbowl');
    expect(await commentRevisionsOf(commentId)).toEqual([
      { body: 'Nice\nbowl', status: 'published', userId: ids.bob }
    ]);
    expect(comment).toMatchObject({
      commentableType: 'Note',
      commentableId: ids.shoyuNote
    });
    expect(comment?.currentRevisionId).not.toBeNull();
    expect(await commentNotifications('Note', ids.shoyuNote)).toEqual([
      { notifierId: ids.bob, recipientId: ids.alice }
    ]);
  });

  it('does not notify the author of their own comment', async () => {
    await send(
      'POST',
      `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments`,
      'alice',
      {
        comment: 'Thanks'
      }
    );

    expect(await commentNotifications('Note', ids.shoyuNote)).toHaveLength(1);
  });

  it('answers 422 for a blank or too long comment', async () => {
    const path = `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments`;
    const blank = await send('POST', path, 'bob', { comment: '  ' });
    const long = await send('POST', path, 'bob', { comment: 'a'.repeat(501) });

    expect(blank).toMatchObject({
      status: 422,
      body: { detail: 'Comment is required.' }
    });
    expect(long.body.detail).toBe('Comment is too long. (Max: 500)');
  });

  it('lets the author revise the comment, appending nothing for no change', async () => {
    const path = `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments/${commentId}`;
    const revised = await send('PUT', path, 'bob', { comment: 'Great bowl' });

    await send('PATCH', path, 'bob', { comment: 'Great bowl' });

    expect(bodies(revised.body)).toContain('Great bowl');
    expect(
      (await commentRevisionsOf(commentId)).map(({ body }) => body)
    ).toEqual(['Nice\nbowl', 'Great bowl']);
    expect((await send('PUT', path, 'carol', { comment: 'Mine' })).status).toBe(
      404
    );
  });

  it('answers 404 to anyone but the author and under any other note', async () => {
    const elsewhere = `/pins/${ids.latte}/notes/${await pinNoteOf(ids.latte)}/comments/${commentId}`;
    const before = await commentRevisionsOf(commentId);

    expect(
      (await send('PUT', elsewhere, 'bob', { comment: 'Moved' })).status
    ).toBe(404);
    expect((await send('DELETE', elsewhere, 'bob')).status).toBe(404);
    expect(
      (
        await send(
          'DELETE',
          `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments/${commentId}`,
          'carol'
        )
      ).status
    ).toBe(404);
    expect(await commentRevisionsOf(commentId)).toEqual(before);
  });

  it('discards the comment as a revision', async () => {
    const { body } = await send(
      'DELETE',
      `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments/${commentId}`,
      'bob'
    );
    const [comment] = await db()
      .select({ status: comments.status })
      .from(comments)
      .where(eq(comments.id, commentId));

    expect(bodies(body)).not.toContain('Great bowl');
    expect(comment?.status).toBe('deleted');
    expect((await commentRevisionsOf(commentId)).at(-1)).toMatchObject({
      status: 'deleted',
      body: 'Great bowl'
    });
  });

  it('answers 404 on a comment already discarded', async () => {
    const path = `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments/${commentId}`;
    const before = await commentRevisionsOf(commentId);

    expect((await send('PUT', path, 'bob', { comment: 'Back' })).status).toBe(
      404
    );
    expect((await send('DELETE', path, 'bob')).status).toBe(404);
    expect(await commentRevisionsOf(commentId)).toHaveLength(before.length);
  });

  it('answers 422 for a comment hiding a zero width space', async () => {
    const { status, body } = await send(
      'POST',
      `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments`,
      'bob',
      { comment: 'Good\u200Bramen' }
    );

    expect(status).toBe(422);
    expect(body.detail).toBe(
      'The text contains characters that cannot be used.'
    );
  });

  it('answers 422 for an edit that sends no comment', async () => {
    const created = await send(
      'POST',
      `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments`,
      'bob',
      {
        comment: 'Again'
      }
    );
    const [comment] = await db()
      .select({ id: comments.id })
      .from(comments)
      .where(eq(comments.body, 'Again'));
    const edit = await send(
      'PUT',
      `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments/${comment?.id}`,
      'bob',
      {}
    );

    expect(created.status).toBe(200);
    expect(edit).toMatchObject({
      status: 422,
      body: { detail: 'Comment is required.' }
    });
  });
});

describe('comments removed by the author of the note', () => {
  it('lets the note author delete a comment of another user', async () => {
    const path = `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments`;
    const created = await send('POST', path, 'carol', {
      comment: 'Off topic'
    });
    const [comment] = await db()
      .select({ id: comments.id })
      .from(comments)
      .where(eq(comments.body, 'Off topic'));
    const listed = (body: typeof created.body) =>
      body.notes
        .find(({ id }: { id: number }) => id === ids.shoyuNote)
        ?.comments.find(({ id }: { id: number }) => id === comment?.id);

    expect(listed(created.body)).toMatchObject({ deletable: true });
    expect(
      listed((await get(`/pins/${ids.shoyu}`, 'alice')).body)
    ).toMatchObject({ deletable: true });
    expect(listed((await get(`/pins/${ids.shoyu}`, 'bob')).body)).toMatchObject(
      { deletable: false }
    );
    expect((await send('DELETE', `${path}/${comment?.id}`, 'bob')).status).toBe(
      404
    );
    expect(
      (
        await send('PUT', `${path}/${comment?.id}`, 'alice', {
          comment: 'Mine'
        })
      ).status
    ).toBe(404);

    const removed = await send('DELETE', `${path}/${comment?.id}`, 'alice');

    expect(removed.status).toBe(200);
    expect(listed(removed.body)).toBeUndefined();
    expect(await commentRevisionsOf(comment?.id ?? 0)).toEqual([
      { body: 'Off topic', status: 'published', userId: ids.carol },
      { body: 'Off topic', status: 'deleted', userId: ids.alice }
    ]);

    expect(
      (await send('POST', `${path}/${comment?.id}/restore`, 'carol')).status
    ).toBe(404);

    const restored = await send(
      'POST',
      `${path}/${comment?.id}/restore`,
      'alice'
    );

    expect(restored.status).toBe(200);
    expect(listed(restored.body)).toMatchObject({ deletable: true });
    expect((await commentRevisionsOf(comment?.id ?? 0)).at(-1)).toEqual({
      body: 'Off topic',
      status: 'published',
      userId: ids.alice
    });
  });

  it('stops restoring a comment a day after it was deleted', async () => {
    const path = `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/comments`;

    await send('POST', path, 'carol', { comment: 'Too late' });
    const [comment] = await db()
      .select({ id: comments.id })
      .from(comments)
      .where(eq(comments.body, 'Too late'));

    await send('DELETE', `${path}/${comment?.id}`, 'carol');
    await db()
      .update(commentRevisions)
      .set({ createdAt: timestampAgo(DAY_MS + 60 * 1000) })
      .where(
        and(
          eq(commentRevisions.commentId, comment?.id ?? 0),
          eq(commentRevisions.status, 'deleted')
        )
      );

    expect(
      (await send('POST', `${path}/${comment?.id}/restore`, 'carol')).status
    ).toBe(404);
  });
});

describe('comments across a block', () => {
  it('answers 404 for a note by an account the user has blocked, whoever placed the pin', async () => {
    await db()
      .insert(blocks)
      .values({ blockerId: ids.carol, blockedId: ids.bob, createdAt: at(30) });

    try {
      const blocked = await send(
        'POST',
        `/pins/${ids.latte}/notes/${await pinNoteOf(ids.latte)}/comments`,
        'carol',
        {
          comment: 'Hi'
        }
      );

      expect(blocked.status).toBe(404);
    } finally {
      await db().delete(blocks).where(eq(blocks.blockerId, ids.carol));
    }
  });
});

describe('likes without a new vote', () => {
  it('records no notification for a like that already stood', async () => {
    await db()
      .delete(notifications)
      .where(inArray(notifications.notifiableType, ['Pin', 'Note']));

    await send('POST', `/pins/${ids.shoyu}/notes/${ids.shoyuNote}/like`, 'bob');

    expect(await likedNotifications('Note', ids.shoyuNote)).toEqual([]);
  });
});

describe('notes on a pin', () => {
  let pinId = 0;
  let carolNote = 0;

  const noteIds = async (caller = 'carol') =>
    (await get(`/pins/${pinId}`, caller)).body.notes.map(
      ({ id }: { id: number }) => id
    );

  beforeAll(async () => {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Tonkotsu',
      comment: 'Rich broth',
      latitude: 35.6,
      longitude: 139.6,
      image_ids: [ids.shoyuImage]
    });

    pinId = body.id;
  });

  it('lets each editor of the map write notes on a pin', async () => {
    const path = `/pins/${pinId}/notes`;
    const { status, body } = await send('POST', path, 'carol', {
      body: 'Carol here'
    });

    expect(status).toBe(200);
    expect(body.notes).toMatchObject([
      { author: { id: ids.alice }, body: 'Rich broth', editable: false },
      {
        author: carol,
        body: 'Carol here',
        images: [],
        editable: true,
        likes_count: 0
      }
    ]);
    carolNote = body.notes[1].id;

    const again = await send('POST', path, 'carol', { body: 'Again' });

    expect(again).toMatchObject({
      status: 200,
      body: {
        notes: [
          { body: 'Rich broth' },
          { id: carolNote },
          { author: carol, body: 'Again', editable: true }
        ]
      }
    });
    expect(
      (await send('DELETE', `${path}/${again.body.notes[2].id}`, 'carol'))
        .status
    ).toBe(204);
    expect((await send('POST', path, 'bob', { body: 'Bob' })).status).toBe(404);
  });

  it('answers 422 for a blank body or an image of someone else', async () => {
    const path = `/pins/${ids.shoyu}/notes`;

    expect(await send('POST', path, 'carol', { body: ' ' })).toMatchObject({
      status: 422,
      body: { detail: 'Comment is required.' }
    });
    expect(
      await send('POST', path, 'carol', {
        body: 'With a photo',
        image_ids: [ids.shoyuImage]
      })
    ).toMatchObject({
      status: 422,
      body: { detail: 'The image was not uploaded by you.' }
    });
    expect((await get(`/pins/${ids.shoyu}`, 'carol')).body.notes).toHaveLength(
      1
    );
  });

  it('revises only the own note, leaving the pin alone', async () => {
    const carolPath = `/pins/${pinId}/notes/${carolNote}`;

    expect(
      (await send('PATCH', carolPath, 'alice', { body: 'Taken' })).status
    ).toBe(404);

    const revised = await send('PATCH', carolPath, 'carol', {
      body: 'Carol again'
    });

    expect(revised.body.notes[1]).toMatchObject({
      id: carolNote,
      body: 'Carol again'
    });

    const [aliceNote] = await noteIds();
    const revisionsBefore = await pinRevisionsOf(pinId);
    const ownRevised = await send(
      'PUT',
      `/pins/${pinId}/notes/${aliceNote}`,
      'alice',
      { body: 'Richer broth', image_ids: [ids.shoyuSecondImage] }
    );

    expect(ownRevised.body).toMatchObject({
      notes: [
        {
          id: aliceNote,
          body: 'Richer broth',
          images: [{ id: ids.shoyuSecondImage }]
        },
        { id: carolNote }
      ]
    });
    expect(await pinRevisionsOf(pinId)).toEqual(revisionsBefore);
  });

  it('likes and comments on a note of its own', async () => {
    const path = `/pins/${pinId}/notes/${carolNote}`;
    const liked = await send('POST', `${path}/like`, 'bob');

    expect(liked.body.notes[1]).toMatchObject({
      id: carolNote,
      liked: true,
      likes_count: 1
    });
    expect(await likedNotifications('Note', carolNote)).toHaveLength(1);

    const commented = await send('POST', `${path}/comments`, 'bob', {
      comment: 'On Carol'
    });
    const [comment] = commented.body.notes[1].comments;

    expect(comment).toMatchObject({ body: 'On Carol', pin_id: pinId });
    expect(
      (await send('POST', `${path}/comments/${comment.id}/like`, 'carol')).body
        .notes[1].comments[0]
    ).toMatchObject({ liked: true, likes_count: 1 });
    expect(
      (await send('DELETE', `${path}/comments/${comment.id}/like`, 'carol'))
        .body.notes[1].comments[0]
    ).toMatchObject({ liked: false, likes_count: 0 });
    expect(
      (
        await send('PUT', `${path}/comments/${comment.id}`, 'bob', {
          comment: 'Still on Carol'
        })
      ).body.notes[1].comments[0].body
    ).toBe('Still on Carol');
    expect(
      (await send('DELETE', `${path}/comments/${comment.id}`, 'bob')).body
        .notes[1].comments
    ).toEqual([]);
    expect(
      (await send('DELETE', `${path}/like`, 'bob')).body.notes[1].likes_count
    ).toBe(0);
  });

  it('lets the viewer react to a note by a user they mute', async () => {
    await db()
      .insert(mutes)
      .values({ muterId: ids.bob, mutedId: ids.carol, createdAt: at(50) });

    try {
      const path = `/pins/${pinId}/notes/${carolNote}`;

      expect((await send('POST', `${path}/like`, 'bob')).status).toBe(200);
      expect((await send('DELETE', `${path}/like`, 'bob')).status).toBe(200);
      expect(
        (await send('POST', `/pins/${pinId}/notes/999/like`, 'carol')).status
      ).toBe(404);
    } finally {
      await db().delete(mutes).where(eq(mutes.muterId, ids.bob));
    }
  });

  it('records both of two notes sent at once', async () => {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Miso',
      comment: 'Thick',
      latitude: 35.6,
      longitude: 139.6
    });
    const path = `/pins/${body.id}/notes`;
    const responses = await Promise.all([
      send('POST', path, 'carol', { body: 'First' }),
      send('POST', path, 'carol', { body: 'Second' })
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect((await get(`/pins/${body.id}`, 'carol')).body.notes).toHaveLength(3);
  });

  it('withdraws notes and keeps the pin after the last one', async () => {
    const [aliceNote] = await noteIds();

    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${aliceNote}`, 'carol'))
        .status
    ).toBe(404);
    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${aliceNote}`, 'alice'))
        .status
    ).toBe(204);

    expect(await noteIds()).toEqual([carolNote]);
    expect(
      (await send('POST', `/pins/${pinId}/notes/${aliceNote}/like`, 'bob'))
        .status
    ).toBe(404);

    const withoutNote = await send('PATCH', `/pins/${pinId}`, 'alice', {
      name: 'Tonkotsu Stand'
    });

    expect(withoutNote.body).toMatchObject({
      name: 'Tonkotsu Stand',
      notes: [{ id: carolNote }]
    });

    const reposted = await send('POST', `/pins/${pinId}/notes`, 'alice', {
      body: 'Back again',
      image_ids: [ids.shoyuImage]
    });

    expect(reposted.body).toMatchObject({
      notes: [
        { id: carolNote },
        { author: { id: ids.alice }, images: [{ id: ids.shoyuImage }] }
      ]
    });
    expect(
      (
        await send(
          'DELETE',
          `/pins/${pinId}/notes/${reposted.body.notes[1].id}`,
          'alice'
        )
      ).status
    ).toBe(204);
    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'carol'))
        .status
    ).toBe(204);

    const emptied = await get(`/pins/${pinId}`, 'carol');

    expect(emptied.status).toBe(200);
    expect(emptied.body).toMatchObject({
      name: 'Tonkotsu Stand',
      notes: []
    });
    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'carol'))
        .status
    ).toBe(404);
  });
});

describe('PATCH /pins/:id', () => {
  async function alicePin() {
    const pin = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Tsukemen',
      comment: 'Dipping noodles',
      latitude: 35.6,
      longitude: 139.6,
      image_ids: [ids.shoyuImage],
      property_option_ids: [ids.salty]
    });

    return pin.body.id as number;
  }

  it("lets another map editor change the pin's name, location and tags, leaving the notes alone", async () => {
    const pinId = await alicePin();
    const { status, body } = await send('PATCH', `/pins/${pinId}`, 'carol', {
      name: 'Tsukemen Place',
      latitude: 35.7,
      longitude: 139.7,
      property_option_ids: []
    });
    const revisions = await pinRevisionsOf(pinId);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      name: 'Tsukemen Place',
      latitude: 35.7,
      longitude: 139.7,
      property_option_ids: [],
      notes: [{ body: 'Dipping noodles', images: [{ id: ids.shoyuImage }] }]
    });
    expect(revisions.at(-1)).toMatchObject({
      userId: ids.carol,
      name: 'Tsukemen Place',
      propertyOptionIds: []
    });
    expect((await notesOf(pinId))[0]?.revisions).toHaveLength(1);
  });

  it('keeps what the request leaves out and writes no revision when nothing changes', async () => {
    const pinId = await alicePin();
    const renamed = await send('PATCH', `/pins/${pinId}`, 'carol', {
      name: 'Renamed',
      comment: 'Not a pin field',
      image_ids: []
    });
    const unchanged = await send('PATCH', `/pins/${pinId}`, 'alice', {});

    expect(renamed.body).toMatchObject({
      name: 'Renamed',
      latitude: 35.6,
      property_option_ids: [ids.salty],
      notes: [{ body: 'Dipping noodles', images: [{ id: ids.shoyuImage }] }]
    });
    expect(unchanged.status).toBe(200);
    expect(await pinRevisionsOf(pinId)).toHaveLength(2);
  });

  it('keeps the Google place of a pin until it moves, unless the move names one', async () => {
    const created = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Tsukemen',
      comment: 'Dipping noodles',
      latitude: 35.6,
      longitude: 139.6,
      google_place_id: 'ChIJ-tsukemen'
    });
    const pinId = created.body.id as number;
    const revise = (changes: Record<string, unknown>) =>
      send('PATCH', `/pins/${pinId}`, 'carol', changes);

    expect((await revise({ name: 'Tsukemen Place' })).body).toMatchObject({
      google_place_id: 'ChIJ-tsukemen'
    });
    expect(
      (await revise({ latitude: 35.7, longitude: 139.7 })).body
    ).toMatchObject({ latitude: 35.7, google_place_id: null });
    expect(
      (
        await revise({
          latitude: 35.8,
          longitude: 139.8,
          google_place_id: 'ChIJ-new-stand'
        })
      ).body
    ).toMatchObject({ google_place_id: 'ChIJ-new-stand' });
    expect(
      (
        await revise({
          latitude: 35.80001,
          longitude: 139.80001,
          google_place_id: 'ChIJ-new-stand'
        })
      ).body
    ).toMatchObject({ google_place_id: 'ChIJ-new-stand' });
    expect((await get(`/pins/${pinId}`, 'carol')).body).toMatchObject({
      google_place_id: 'ChIJ-new-stand'
    });
    expect(
      (await pinRevisionsOf(pinId)).map(({ googlePlaceId }) => googlePlaceId)
    ).toEqual([
      'ChIJ-tsukemen',
      'ChIJ-tsukemen',
      null,
      'ChIJ-new-stand',
      'ChIJ-new-stand'
    ]);
  });

  it('answers 422 for a Google place that is not a usable ID', async () => {
    const pinId = await alicePin();
    const [blank, tooLong] = await Promise.all([
      send('PATCH', `/pins/${pinId}`, 'carol', { google_place_id: '' }),
      send('PATCH', `/pins/${pinId}`, 'carol', {
        google_place_id: 'x'.repeat(1001)
      })
    ]);

    expect([blank.status, tooLong.status]).toEqual([422, 422]);
    expect(blank.body).toMatchObject({
      detail:
        'The chosen place could not be read. Please choose the place again.'
    });
  });

  it('answers 404 to someone who cannot edit the map or for a pin no longer published, and 422 for an invalid change', async () => {
    const pinId = await alicePin();
    const [outsider, deleted, removed, blank, retired] = await Promise.all([
      send('PATCH', `/pins/${pinId}`, 'bob', { name: 'Outsider' }),
      send('PATCH', `/pins/${ids.deletedPin}`, 'alice', { name: 'Gone' }),
      send('PATCH', `/pins/${ids.removedPin}`, 'alice', { name: 'Removed' }),
      send('PATCH', `/pins/${pinId}`, 'carol', { name: ' ' }),
      send('PATCH', `/pins/${pinId}`, 'carol', {
        property_option_ids: [ids.sweet]
      })
    ]);

    expect(outsider.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(removed.status).toBe(404);
    expect(blank.status).toBe(422);
    expect(retired.status).toBe(422);
    expect(await pinRevisionsOf(pinId)).toHaveLength(1);
  });

  it('answers 422 for a cleared location or one that is not a number, and rounds it to six decimals', async () => {
    const pinId = await alicePin();
    const rejected = await Promise.all(
      ['north', null, '', ' ', true, [35.6]].map(async (latitude) =>
        send('PATCH', `/pins/${pinId}`, 'carol', { latitude })
      )
    );
    const combined = await send('PATCH', `/pins/${pinId}`, 'carol', {
      name: '',
      latitude: 'north'
    });

    for (const response of rejected) {
      expect(response).toMatchObject({
        status: 422,
        body: { detail: 'Please choose where the pin is.' }
      });
    }
    expect(combined.status).toBe(422);
    expect(combined.body.detail).toContain('Please choose where the pin is.');
    expect(await pinRevisionsOf(pinId)).toHaveLength(1);

    const { body } = await send('PATCH', `/pins/${pinId}`, 'carol', {
      latitude: 35.6812362,
      longitude: '139.7671248'
    });

    expect(body).toMatchObject({
      latitude: 35.681236,
      longitude: 139.767125
    });
  });
});

describe('DELETE /pins/:id', () => {
  async function pinBy(user: 'alice' | 'carol', withOther: boolean) {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, user, {
      name: 'Soba Shop',
      comment: `${user} on soba`,
      latitude: 35.6,
      longitude: 139.6
    });

    if (withOther) {
      await send(
        'POST',
        `/pins/${body.id}/notes`,
        user === 'alice' ? 'carol' : 'alice',
        { body: 'Another view' }
      );
    }

    return body.id as number;
  }

  const notesOn = (pinId: number) =>
    db()
      .select({ id: notes.id, userId: notes.userId, status: notes.status })
      .from(notes)
      .where(eq(notes.pinId, pinId))
      .orderBy(notes.id);

  async function emptyPinBy(user: 'alice' | 'carol') {
    const pinId = await pinBy(user, false);
    const [note] = await notesOn(pinId);

    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${note?.id}`, user)).status
    ).toBe(204);

    return pinId;
  }

  it('refuses a coauthor a pin that still has notes', async () => {
    const pinId = await pinBy('carol', true);

    expect(
      (
        await Promise.all(
          (['alice', 'carol'] as const).map((user) =>
            get(`/pins/${pinId}`, user)
          )
        )
      ).map(({ body }) => body.deletable)
    ).toEqual([true, false]);

    const refused = await send(
      'DELETE',
      `/pins/${pinId}`,
      'carol',
      undefined,
      'ja'
    );

    expect(refused.status).toBe(409);
    expect(refused.body.detail).toBe(
      'ノートが残っているため、このピンは削除できません。'
    );
    expect((await get(`/pins/${pinId}`, 'carol')).status).toBe(200);
  });

  it('lets the author delete a pin with its notes, even those a block hides from them', async () => {
    const pinId = await pinBy('alice', true);

    await db()
      .insert(blocks)
      .values({
        blockerId: ids.carol,
        blockedId: ids.alice,
        createdAt: at(30)
      });

    const seen = await get(`/pins/${pinId}`, 'alice');

    expect(seen.status).toBe(200);
    expect(seen.body.notes).toHaveLength(1);
    expect(seen.body.deletable).toBe(true);
    expect((await send('DELETE', `/pins/${pinId}`, 'alice')).status).toBe(204);
    expect((await get(`/pins/${pinId}`, 'alice')).status).toBe(404);
    expect((await notesOn(pinId)).map(({ status }) => status)).toEqual([
      'published',
      'published'
    ]);

    await db().delete(blocks).where(eq(blocks.blockerId, ids.carol));
  });

  it('tells whether a pin has notes, even when a mute hides them all', async () => {
    const noted = await pinBy('alice', true);
    const own = (await notesOn(noted)).find(
      ({ userId }) => userId === ids.alice
    );

    expect(
      (await send('DELETE', `/pins/${noted}/notes/${own?.id}`, 'alice')).status
    ).toBe(204);

    const empty = await emptyPinBy('alice');

    await db()
      .insert(mutes)
      .values({ muterId: ids.alice, mutedId: ids.carol, createdAt: at(30) });

    try {
      const [seenNoted, seenEmpty] = await Promise.all(
        [noted, empty].map((pinId) => get(`/pins/${pinId}`, 'alice'))
      );

      expect(seenNoted.body.notes).toEqual([]);
      expect(seenNoted.body.has_notes).toBe(true);
      expect(seenEmpty.body.has_notes).toBe(false);
    } finally {
      await db().delete(mutes).where(eq(mutes.muterId, ids.alice));
    }
  });

  it('lets the author and the coauthors delete a pin without notes, whoever added it', async () => {
    const byAlice = await emptyPinBy('alice');

    expect(
      (
        await Promise.all(
          (['alice', 'carol', 'bob'] as const).map((user) =>
            get(`/pins/${byAlice}`, user)
          )
        )
      ).map(({ status, body }) => [status, body.deletable])
    ).toEqual([
      [200, true],
      [200, true],
      [200, false]
    ]);
    expect((await send('DELETE', `/pins/${byAlice}`, 'carol')).status).toBe(
      204
    );
    expect((await get(`/pins/${byAlice}`, 'alice')).status).toBe(404);
    expect((await pinRevisionsOf(byAlice)).at(-1)).toMatchObject({
      userId: ids.carol,
      status: 'deleted'
    });
    expect((await send('DELETE', `/pins/${byAlice}`, 'carol')).status).toBe(
      404
    );

    const byCarol = await emptyPinBy('carol');

    expect((await send('DELETE', `/pins/${byCarol}`, 'alice')).status).toBe(
      204
    );
    expect((await get(`/pins/${byCarol}`, 'carol')).status).toBe(404);
  });

  it('answers 404 to someone who is neither the author nor a coauthor of the map', async () => {
    const pinId = await emptyPinBy('carol');

    expect((await send('DELETE', `/pins/${pinId}`, 'bob')).status).toBe(404);
    expect((await send('DELETE', `/pins/${pinId}`, 'dave')).status).toBe(404);
    expect((await get(`/pins/${pinId}`, 'carol')).status).toBe(200);
  });

  it('lets the author of the map delete the notes of others, and a coauthor only their own', async () => {
    const pinId = await pinBy('carol', true);
    const [carolNote, aliceNote] = await notesOn(pinId);
    const deletableNotes = async (user: 'alice' | 'carol') =>
      (await get(`/pins/${pinId}`, user)).body.notes.map(
        ({ deletable }: { deletable: boolean }) => deletable
      );

    expect(await deletableNotes('alice')).toEqual([true, true]);
    expect(await deletableNotes('carol')).toEqual([true, false]);
    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${aliceNote?.id}`, 'carol'))
        .status
    ).toBe(404);
    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${carolNote?.id}`, 'alice'))
        .status
    ).toBe(204);
    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${aliceNote?.id}`, 'alice'))
        .status
    ).toBe(204);
    expect((await notesOn(pinId)).map(({ status }) => status)).toEqual([
      'deleted',
      'deleted'
    ]);
    expect((await send('DELETE', `/pins/${pinId}`, 'alice')).status).toBe(204);
  });
});

describe('restoring deleted pins and notes', () => {
  async function sharedPin() {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Udon Bar',
      comment: 'Alice on udon',
      latitude: 35.6,
      longitude: 139.6
    });
    const posted = await send('POST', `/pins/${body.id}/notes`, 'carol', {
      body: 'Carol on udon'
    });
    const [aliceNote, carolNote] = posted.body.notes.map(
      ({ id }: { id: number }) => id as number
    );

    return { pinId: body.id as number, aliceNote, carolNote };
  }

  it('lets whoever deleted a pin restore it with the notes it hid', async () => {
    const { pinId, carolNote } = await sharedPin();

    expect((await send('DELETE', `/pins/${pinId}`, 'alice')).status).toBe(204);

    for (const user of ['carol', 'bob'] as const) {
      expect((await send('POST', `/pins/${pinId}/restore`, user)).status).toBe(
        404
      );
    }

    const restored = await send('POST', `/pins/${pinId}/restore`, 'alice');

    expect(restored.status).toBe(200);
    expect(restored.body.notes.map(({ id }: { id: number }) => id)).toContain(
      carolNote
    );
    expect((await get(`/pins/${pinId}`, 'carol')).status).toBe(200);
    expect((await pinRevisionsOf(pinId)).at(-1)).toMatchObject({
      userId: ids.alice,
      status: 'published'
    });
    expect((await send('POST', `/pins/${pinId}/restore`, 'alice')).status).toBe(
      404
    );
  });

  it('restores a pin whose notes were all removed while it was deleted', async () => {
    const { pinId, aliceNote, carolNote } = await sharedPin();

    await send('DELETE', `/pins/${pinId}`, 'alice');
    await db()
      .insert(moderationDecisions)
      .values(
        [aliceNote, carolNote].map((noteId) => ({
          moderatableType: 'Note',
          moderatableId: noteId ?? 0,
          outcome: 'removed',
          reason: 'Reviewed',
          staffMemberId: 1,
          createdAt: at(40)
        }))
      );

    expect((await send('POST', `/pins/${pinId}/restore`, 'alice')).status).toBe(
      200
    );
    expect((await get(`/pins/${pinId}`, 'alice')).body.notes).toEqual([]);
  });

  it('leaves deleted a note that was deleted before its pin', async () => {
    const { pinId, carolNote } = await sharedPin();

    await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'carol');
    await send('DELETE', `/pins/${pinId}`, 'alice');
    await send('POST', `/pins/${pinId}/restore`, 'alice');

    const { body } = await get(`/pins/${pinId}`, 'alice');

    expect(body.notes.map(({ id }: { id: number }) => id)).not.toContain(
      carolNote
    );
  });

  it('lets only whoever deleted a note restore it', async () => {
    const { pinId, carolNote } = await sharedPin();
    const restore = (user: 'alice' | 'carol') =>
      send('POST', `/pins/${pinId}/notes/${carolNote}/restore`, user);

    await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'carol');
    expect((await restore('alice')).status).toBe(404);
    expect((await restore('carol')).status).toBe(200);

    await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'alice');
    expect((await restore('carol')).status).toBe(404);

    const restored = await restore('alice');

    expect(restored.status).toBe(200);
    expect(restored.body.notes.map(({ id }: { id: number }) => id)).toContain(
      carolNote
    );
    expect((await restore('alice')).status).toBe(404);
  });

  it('stops restoring a note 30 days after it was deleted', async () => {
    const { pinId, carolNote } = await sharedPin();

    await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'carol');
    await db()
      .update(noteRevisions)
      .set({ createdAt: timestampAgo(30 * DAY_MS + 60 * 1000) })
      .where(
        and(
          eq(noteRevisions.noteId, carolNote ?? 0),
          eq(noteRevisions.status, 'deleted')
        )
      );

    expect(
      (await send('POST', `/pins/${pinId}/notes/${carolNote}/restore`, 'carol'))
        .status
    ).toBe(404);
  });

  it('stops restoring a pin 30 days after it was deleted', async () => {
    const { pinId } = await sharedPin();

    await send('DELETE', `/pins/${pinId}`, 'alice');
    await db()
      .update(pinRevisions)
      .set({ createdAt: timestampAgo(30 * DAY_MS + 60 * 1000) })
      .where(
        and(eq(pinRevisions.pinId, pinId), eq(pinRevisions.status, 'deleted'))
      );

    expect((await send('POST', `/pins/${pinId}/restore`, 'alice')).status).toBe(
      404
    );
  });

  const deletionNotices = (noteId: number | undefined) =>
    db()
      .select({
        notifierId: notifications.notifierId,
        recipientId: notifications.recipientId
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.key, 'note_deleted'),
          eq(notifications.notifiableType, 'Note'),
          eq(notifications.notifiableId, noteId ?? 0)
        )
      );

  const listedDeletions = async (pinId: number) =>
    (await get('/v2/me/notifications', 'carol')).body.data.filter(
      ({ key, notifiable }: { key: string; notifiable: { id: number } }) =>
        key === 'note_deleted' && notifiable.id === pinId
    );

  it('tells the writer, without a push, that the author of the map deleted their note, until it is restored', async () => {
    const { pinId, carolNote } = await sharedPin();
    const sendBatch = vi.spyOn(env.WEB_PUSH_QUEUE, 'sendBatch');

    try {
      await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'alice');

      expect(sendBatch).not.toHaveBeenCalled();
      expect(await listedDeletions(pinId)).toEqual([
        expect.objectContaining({
          click_action: `/maps/${ids.ramen}`,
          notifiable: expect.objectContaining({ id: pinId, type: 'pin' }),
          notifier: expect.objectContaining({ id: ids.alice })
        })
      ]);

      await send('POST', `/pins/${pinId}/notes/${carolNote}/restore`, 'alice');
      expect(await listedDeletions(pinId)).toEqual([]);

      await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'alice');
      expect(await listedDeletions(pinId)).toHaveLength(1);
      expect(await deletionNotices(carolNote)).toHaveLength(1);
    } finally {
      sendBatch.mockRestore();
      await send('POST', `/pins/${pinId}/notes/${carolNote}/restore`, 'alice');
    }
  });

  it('tells nobody about a note its writer deleted', async () => {
    const { pinId, carolNote } = await sharedPin();

    await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'carol');

    expect(await deletionNotices(carolNote)).toEqual([]);
  });

  it('tells the writers whose notes a deleted pin hides, until it is restored', async () => {
    const { pinId, aliceNote, carolNote } = await sharedPin();

    await send('DELETE', `/pins/${pinId}`, 'alice');

    expect(await deletionNotices(aliceNote)).toEqual([]);
    expect(await deletionNotices(carolNote)).toEqual([
      { notifierId: ids.alice, recipientId: ids.carol }
    ]);
    expect(await listedDeletions(pinId)).toEqual([
      expect.objectContaining({
        click_action: `/maps/${ids.ramen}`,
        notifiable: expect.objectContaining({ id: pinId, type: 'pin' })
      })
    ]);

    await send('POST', `/pins/${pinId}/restore`, 'alice');
    expect(await listedDeletions(pinId)).toEqual([]);
  });
});

describe('notes removed by moderation', () => {
  let decisionDay = 1;

  async function decide(noteId: number, outcome: 'removed' | 'kept') {
    await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Note',
        moderatableId: noteId,
        outcome,
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: `2030-01-${String(decisionDay++).padStart(2, '0')}T00:00:00.000Z`
      });
  }

  async function sharedPin() {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Miso Corner',
      comment: 'Alice on miso',
      latitude: 35.6,
      longitude: 139.6,
      image_ids: [ids.shoyuImage]
    });
    const posted = await send('POST', `/pins/${body.id}/notes`, 'carol', {
      body: 'Carol on miso'
    });
    const [aliceNote, carolNote] = posted.body.notes.map(
      ({ id }: { id: number }) => id
    );

    return { pinId: body.id as number, aliceNote, carolNote };
  }

  it('hides a removed note and refuses to react to or revise it', async () => {
    const { pinId, aliceNote, carolNote } = await sharedPin();
    const notePath = `/pins/${pinId}/notes/${carolNote}`;

    await send('POST', `${notePath}/like`, 'alice');
    await decide(carolNote, 'removed');

    const { status, body } = await get(`/pins/${pinId}`, 'alice');

    expect(status).toBe(200);
    expect(body.notes.map(({ id }: { id: number }) => id)).toEqual([aliceNote]);
    expect((await send('POST', `${notePath}/like`, 'alice')).status).toBe(404);
    expect(
      (await send('POST', `${notePath}/comments`, 'alice', { comment: 'Hi' }))
        .status
    ).toBe(404);
    expect(
      (await send('PATCH', notePath, 'carol', { body: 'Edited' })).status
    ).toBe(404);
    expect((await send('DELETE', notePath, 'carol')).status).toBe(404);
    expect(
      (await get('/v2/me/pins', 'carol')).body.data.map(
        ({ id }: { id: number }) => id
      )
    ).not.toContain(pinId);
    expect(
      (await send('POST', `/pins/${pinId}/notes`, 'carol', { body: 'Again' }))
        .status
    ).toBe(200);
  });

  it('leaves a removed note of the pin author out of the pin', async () => {
    const { pinId, carolNote } = await sharedPin();
    const pinAuthorNote = (await notesOf(pinId))[0]?.id ?? 0;

    expect(
      (await get(`/pins/${pinId}`, 'carol')).body.notes.map(
        ({ id }: { id: number }) => id
      )
    ).toEqual([pinAuthorNote, carolNote]);

    await decide(pinAuthorNote, 'removed');

    const { status, body } = await get(`/pins/${pinId}`, 'carol');

    expect(status).toBe(200);
    expect(body.notes.map(({ id }: { id: number }) => id)).toEqual([carolNote]);
    expect(
      (
        await send('PUT', `/pins/${pinId}/notes/${pinAuthorNote}`, 'alice', {
          body: 'Back'
        })
      ).status
    ).toBe(404);
    expect(
      (await send('DELETE', `/pins/${pinId}/notes/${pinAuthorNote}`, 'alice'))
        .status
    ).toBe(404);
    expect((await notesOf(pinId))[0]?.status).toBe('published');
    await send('DELETE', `/pins/${pinId}/notes/${carolNote}`, 'carol');
    expect((await send('DELETE', `/pins/${pinId}`, 'carol')).status).toBe(204);
  });

  it('keeps a pin shown when its only note is removed', async () => {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Lonely Ramen',
      comment: 'Only Alice',
      latitude: 35.6,
      longitude: 139.6
    });
    const pinId = body.id as number;
    const noteId = (await notesOf(pinId))[0]?.id ?? 0;

    await decide(noteId, 'removed');

    const shown = await get(`/pins/${pinId}`, 'carol');

    expect(shown.status).toBe(200);
    expect(shown.body.notes).toEqual([]);
    expect((await get(`/guest/pins/${pinId}`)).status).toBe(200);
  });
});
