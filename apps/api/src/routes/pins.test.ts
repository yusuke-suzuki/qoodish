import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client.ts';
import {
  blocks,
  coauthorships,
  comments,
  moderationDecisions,
  mutes,
  notifications,
  posts,
  votes
} from '../db/schema.ts';
import { get, send } from '../test/client.ts';
import {
  commentNotifications,
  commentRevisionsOf,
  likedNotifications,
  likesBy,
  pinRevisionsOf,
  postsOf
} from '../test/records.ts';
import { dave, seedDave, seedRelations } from '../test/relations.ts';
import { alice, bob, carol } from '../test/serialized.ts';
import { at, ids, seedWorld } from '../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
  await seedRelations(env.DB);
});

const db = () => database(env.DB);

function bodies(pin: { comments: { body: string }[] }) {
  return pin.comments.map(({ body }) => body);
}

describe('pins', () => {
  it('serializes the viewer state of a pin and its comments', async () => {
    const { status, body } = await get(`/pins/${ids.shoyu}`, 'carol');

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: ids.shoyu,
      author: { ...alice, blocking: false, muting: false },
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
      editable: true,
      liked: true,
      likes_count: 2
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

  it('lists the posts on a pin the viewer may see, oldest first', async () => {
    const post = (userId: number, minute: number, status = 'published') => ({
      pinId: ids.shoyu,
      userId,
      body: `Post ${minute}`,
      status,
      createdAt: at(minute),
      updatedAt: at(minute)
    });
    const added = await db()
      .insert(posts)
      .values([
        post(ids.bob, 40),
        post(dave.id, 41),
        post(ids.carol, 42, 'deleted'),
        post(ids.carol, 43)
      ])
      .returning({ id: posts.id });
    const [bobPost, davePost, , carolPost] = added.map(({ id }) => id);
    const [like] = await db()
      .insert(votes)
      .values({
        votableType: 'Post',
        votableId: bobPost ?? 0,
        voterType: 'User',
        voterId: ids.carol,
        createdAt: at(44),
        updatedAt: at(44)
      })
      .returning({ id: votes.id });

    try {
      const asCarol = await get(`/pins/${ids.shoyu}`, 'carol');

      expect(asCarol.body.posts).toMatchObject([
        {
          id: ids.shoyuPost,
          author: { ...alice, blocking: false, muting: false },
          body: 'Notes on Shoyu Ramen',
          comments: [{ id: ids.pinComment, pin_id: ids.shoyu }],
          editable: false,
          liked: true,
          likes_count: 2
        },
        {
          id: bobPost,
          author: bob,
          body: 'Post 40',
          images: [],
          comments: [],
          editable: false,
          liked: true,
          likes_count: 1,
          created_at: at(40)
        },
        { id: davePost, author: { id: dave.id } },
        { id: carolPost, author: carol, editable: true, liked: false }
      ]);
      expect(asCarol.body).toMatchObject({ liked: true, likes_count: 2 });
      expect(
        (await get(`/pins/${ids.shoyu}`, 'alice')).body.posts.map(
          ({ id }: { id: number }) => id
        )
      ).toEqual([ids.shoyuPost, carolPost]);
    } finally {
      await db()
        .delete(votes)
        .where(eq(votes.id, like?.id ?? 0));
      await db()
        .delete(posts)
        .where(
          inArray(
            posts.id,
            added.map(({ id }) => id)
          )
        );
    }
  });

  it('keeps the post of the pin author whom the viewer mutes', async () => {
    await db()
      .insert(mutes)
      .values({ muterId: ids.carol, mutedId: ids.alice, createdAt: at(45) });

    try {
      expect(
        (await get(`/pins/${ids.shoyu}`, 'carol')).body.posts.map(
          ({ id }: { id: number }) => id
        )
      ).toEqual([ids.shoyuPost]);
    } finally {
      await db().delete(mutes).where(eq(mutes.muterId, ids.carol));
    }
  });

  it('hides comments by users the viewer mutes', async () => {
    const { body } = await get(`/pins/${ids.shoyu}`, 'alice');

    expect(body).toMatchObject({ editable: true, liked: false, comments: [] });
  });

  it('answers likes lists with no content', async () => {
    expect(await get(`/pins/${ids.shoyu}/likes`, 'bob')).toEqual({
      status: 204,
      body: null
    });
    expect(
      await get(`/pins/${ids.shoyu}/comments/${ids.pinComment}/likes`, 'bob')
    ).toEqual({ status: 204, body: null });
    expect((await get(`/pins/${ids.secretPin}/likes`, 'bob')).status).toBe(404);
    expect(
      (
        await get(
          `/pins/${ids.shoyu}/comments/${ids.removedPinComment}/likes`,
          'bob'
        )
      ).status
    ).toBe(404);
  });
});

describe('POST/DELETE /pins/:pinId/like', () => {
  it('likes a pin once and notifies its author once', async () => {
    const path = `/pins/${ids.shoyu}/like`;
    const unliked = await send('DELETE', path, 'bob');
    const missing = await send('DELETE', path, 'bob');
    const liked = await send('POST', path, 'bob');
    const again = await send('POST', path, 'bob');

    await send('DELETE', path, 'bob');
    await send('POST', path, 'bob');

    expect(unliked).toMatchObject({
      status: 200,
      body: { id: ids.shoyu, liked: false, likes_count: 1 }
    });
    expect(missing.status).toBe(404);
    expect(liked.body).toMatchObject({ liked: true, likes_count: 2 });
    expect(again.body).toMatchObject({ liked: true, likes_count: 2 });
    expect(await likesBy(ids.bob, 'Post', ids.shoyuPost)).toHaveLength(1);
    expect(await likedNotifications('Post', ids.shoyuPost)).toEqual([
      { notifierId: ids.bob, recipientId: ids.alice }
    ]);
  });

  it('lets the author like their own pin without a notification', async () => {
    const { body } = await send('POST', `/pins/${ids.shoyu}/like`, 'alice');

    expect(body).toMatchObject({ liked: true, likes_count: 3 });
    expect(await likedNotifications('Post', ids.shoyuPost)).toHaveLength(1);
  });

  it('answers 404 on a pin the user cannot see', async () => {
    expect(
      (await send('POST', `/pins/${ids.secretPin}/like`, 'bob')).status
    ).toBe(404);
  });
});

describe('POST/DELETE /pins/:pinId/comments/:commentId/like', () => {
  it('likes a comment and answers with the pin', async () => {
    const path = `/pins/${ids.shoyu}/comments/${ids.pinComment}/like`;
    const liked = await send('POST', path, 'carol');
    const comment = liked.body.comments.find(
      ({ id }: { id: number }) => id === ids.pinComment
    );

    expect(liked.status).toBe(200);
    expect(comment).toMatchObject({ liked: true, likes_count: 2 });
    expect(await likedNotifications('Comment', ids.pinComment)).toEqual([
      { notifierId: ids.carol, recipientId: ids.bob }
    ]);

    const unliked = await send('DELETE', path, 'carol');

    expect(
      unliked.body.comments.find(
        ({ id }: { id: number }) => id === ids.pinComment
      )
    ).toMatchObject({ liked: false, likes_count: 1 });
  });

  it('answers 404 on a deleted comment', async () => {
    expect(
      (
        await send(
          'POST',
          `/pins/${ids.shoyu}/comments/${ids.deletedPinComment}/like`,
          'carol'
        )
      ).status
    ).toBe(404);
  });
});

describe('comments on a pin', () => {
  let commentId: number;

  it('records a comment with its revision and notifies the author', async () => {
    const { status, body } = await send(
      'POST',
      `/pins/${ids.shoyu}/comments`,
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
      commentableType: 'Post',
      commentableId: ids.shoyuPost
    });
    expect(comment?.currentRevisionId).not.toBeNull();
    expect(await commentNotifications('Post', ids.shoyuPost)).toEqual([
      { notifierId: ids.bob, recipientId: ids.alice }
    ]);
  });

  it('does not notify the author of their own comment', async () => {
    await send('POST', `/pins/${ids.shoyu}/comments`, 'alice', {
      comment: 'Thanks'
    });

    expect(await commentNotifications('Post', ids.shoyuPost)).toHaveLength(1);
  });

  it('answers 422 for a blank or too long comment', async () => {
    const path = `/pins/${ids.shoyu}/comments`;
    const blank = await send('POST', path, 'bob', { comment: '  ' });
    const long = await send('POST', path, 'bob', { comment: 'a'.repeat(501) });

    expect(blank).toMatchObject({
      status: 422,
      body: { detail: 'Comment is required.' }
    });
    expect(long.body.detail).toBe('Comment is too long. (Max: 500)');
  });

  it('lets the author revise the comment, appending nothing for no change', async () => {
    const path = `/pins/${ids.shoyu}/comments/${commentId}`;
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

  it('answers 404 to anyone but the author and under any other post', async () => {
    const elsewhere = `/pins/${ids.latte}/comments/${commentId}`;
    const before = await commentRevisionsOf(commentId);

    expect(
      (await send('PUT', elsewhere, 'bob', { comment: 'Moved' })).status
    ).toBe(404);
    expect((await send('DELETE', elsewhere, 'bob')).status).toBe(404);
    expect(
      (
        await send(
          'DELETE',
          `/pins/${ids.shoyu}/comments/${commentId}`,
          'carol'
        )
      ).status
    ).toBe(404);
    expect(await commentRevisionsOf(commentId)).toEqual(before);
  });

  it('discards the comment as a revision', async () => {
    const { body } = await send(
      'DELETE',
      `/pins/${ids.shoyu}/comments/${commentId}`,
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
    const path = `/pins/${ids.shoyu}/comments/${commentId}`;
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
      `/pins/${ids.shoyu}/comments`,
      'bob',
      { comment: 'Good\u200Bramen' }
    );

    expect(status).toBe(422);
    expect(body.detail).toBe(
      'The text contains characters that cannot be used.'
    );
  });

  it('answers 422 for an edit that sends no comment', async () => {
    const created = await send('POST', `/pins/${ids.shoyu}/comments`, 'bob', {
      comment: 'Again'
    });
    const [comment] = await db()
      .select({ id: comments.id })
      .from(comments)
      .where(eq(comments.body, 'Again'));
    const edit = await send(
      'PUT',
      `/pins/${ids.shoyu}/comments/${comment?.id}`,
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

describe('comments across a block', () => {
  it('answers 422 when the user blocks the author', async () => {
    await db()
      .insert(blocks)
      .values({ blockerId: ids.carol, blockedId: ids.bob, createdAt: at(30) });

    const blocked = await send('POST', `/pins/${ids.latte}/comments`, 'carol', {
      comment: 'Hi'
    });

    expect(blocked).toMatchObject({
      status: 422,
      body: {
        detail:
          'You cannot comment on a post by an account you have blocked or that has blocked you.'
      }
    });
  });
});

describe('likes without a new vote', () => {
  it('records no notification for a like that already stood', async () => {
    await db()
      .delete(notifications)
      .where(inArray(notifications.notifiableType, ['Pin', 'Post']));

    await send('POST', `/pins/${ids.shoyu}/like`, 'bob');

    expect(await likedNotifications('Post', ids.shoyuPost)).toEqual([]);
  });
});

describe('posts on a pin', () => {
  let pinId = 0;
  let carolPost = 0;

  const postIds = async (caller = 'carol') =>
    (await get(`/pins/${pinId}`, caller)).body.posts.map(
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

  it('lets each editor of the map post once on a pin', async () => {
    const path = `/pins/${pinId}/posts`;
    const { status, body } = await send('POST', path, 'carol', {
      body: 'Carol here'
    });

    expect(status).toBe(200);
    expect(body.posts).toMatchObject([
      { author: { id: ids.alice }, body: 'Rich broth', editable: false },
      {
        author: carol,
        body: 'Carol here',
        images: [],
        editable: true,
        likes_count: 0
      }
    ]);
    carolPost = body.posts[1].id;
    expect(await send('POST', path, 'carol', { body: 'Again' })).toMatchObject({
      status: 422,
      body: { detail: 'You have already posted on this pin.' }
    });
    expect((await send('POST', path, 'bob', { body: 'Bob' })).status).toBe(404);
  });

  it('answers 422 for a blank body or an image of someone else', async () => {
    const path = `/pins/${ids.shoyu}/posts`;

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
    expect((await get(`/pins/${ids.shoyu}`, 'carol')).body.posts).toHaveLength(
      1
    );
  });

  it('revises only the own post, mirroring the pin author post on the pin', async () => {
    const carolPath = `/pins/${pinId}/posts/${carolPost}`;

    expect(
      (await send('PATCH', carolPath, 'alice', { body: 'Taken' })).status
    ).toBe(404);

    const revised = await send('PATCH', carolPath, 'carol', {
      body: 'Carol again'
    });

    expect(revised.body.posts[1]).toMatchObject({
      id: carolPost,
      body: 'Carol again'
    });
    expect(revised.body.comment).toBe('Rich broth');

    const [alicePost] = await postIds();
    const mirrored = await send(
      'PUT',
      `/pins/${pinId}/posts/${alicePost}`,
      'alice',
      { body: 'Richer broth', image_ids: [ids.shoyuSecondImage] }
    );

    expect(mirrored.body).toMatchObject({
      comment: 'Richer broth',
      images: [{ id: ids.shoyuSecondImage }],
      posts: [
        {
          id: alicePost,
          body: 'Richer broth',
          images: [{ id: ids.shoyuSecondImage }]
        },
        { id: carolPost }
      ]
    });
  });

  it('likes and comments on a post of its own', async () => {
    const path = `/pins/${pinId}/posts/${carolPost}`;
    const liked = await send('POST', `${path}/like`, 'dave');

    expect(liked.body).toMatchObject({
      likes_count: 0,
      posts: [
        { likes_count: 0 },
        { id: carolPost, liked: true, likes_count: 1 }
      ]
    });
    expect(await likedNotifications('Post', carolPost)).toHaveLength(1);

    const commented = await send('POST', `${path}/comments`, 'dave', {
      comment: 'On Carol'
    });
    const [comment] = commented.body.posts[1].comments;

    expect(comment).toMatchObject({ body: 'On Carol', pin_id: pinId });
    expect(commented.body.comments).toEqual([]);
    expect(
      (await send('POST', `${path}/comments/${comment.id}/like`, 'carol')).body
        .posts[1].comments[0]
    ).toMatchObject({ liked: true, likes_count: 1 });
    expect(
      (await send('DELETE', `${path}/comments/${comment.id}/like`, 'carol'))
        .body.posts[1].comments[0]
    ).toMatchObject({ liked: false, likes_count: 0 });
    expect(
      (
        await send('PUT', `${path}/comments/${comment.id}`, 'dave', {
          comment: 'Still on Carol'
        })
      ).body.posts[1].comments[0].body
    ).toBe('Still on Carol');
    expect(
      (await send('DELETE', `${path}/comments/${comment.id}`, 'dave')).body
        .posts[1].comments
    ).toEqual([]);
    expect(
      (await send('DELETE', `${path}/like`, 'dave')).body.posts[1].likes_count
    ).toBe(0);
  });

  it('hides the posts of others from reactions as from the pin', async () => {
    await db()
      .insert(mutes)
      .values({ muterId: dave.id, mutedId: ids.carol, createdAt: at(50) });

    try {
      expect(
        (await send('POST', `/pins/${pinId}/posts/${carolPost}/like`, 'dave'))
          .status
      ).toBe(404);
      expect(
        (await send('POST', `/pins/${pinId}/posts/999/like`, 'carol')).status
      ).toBe(404);
    } finally {
      await db().delete(mutes).where(eq(mutes.muterId, dave.id));
    }
  });

  it('answers 422 to the second of two posts sent at once', async () => {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Miso',
      comment: 'Thick',
      latitude: 35.6,
      longitude: 139.6
    });
    const path = `/pins/${body.id}/posts`;
    const responses = await Promise.all([
      send('POST', path, 'carol', { body: 'First' }),
      send('POST', path, 'carol', { body: 'Second' })
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 422]);
    expect((await get(`/pins/${body.id}`, 'carol')).body.posts).toHaveLength(2);
  });

  it('keeps the pin of a former editor without a post as it is', async () => {
    const created = await send('POST', `/maps/${ids.ramen}/pins`, 'carol', {
      name: 'Carol Stand',
      comment: 'By Carol',
      latitude: 35.6,
      longitude: 139.6
    });
    const formerPin = created.body.id;
    const [carolOwnPost] = created.body.posts;

    await send('POST', `/pins/${formerPin}/posts`, 'alice', { body: 'Alice' });
    await send(
      'DELETE',
      `/pins/${formerPin}/posts/${carolOwnPost.id}`,
      'carol'
    );

    const [coauthorship] = await db()
      .delete(coauthorships)
      .where(
        and(
          eq(coauthorships.userId, ids.carol),
          eq(coauthorships.mapId, ids.ramen)
        )
      )
      .returning();

    try {
      const edited = await send('PUT', `/me/pins/${formerPin}`, 'carol', {
        name: 'Carol Stall',
        comment: 'Back again'
      });

      expect(edited.body).toMatchObject({ name: 'Carol Stall', comment: '' });
      expect(
        edited.body.posts.map(
          ({ author }: { author: { id: number } }) => author.id
        )
      ).toEqual([ids.alice]);
    } finally {
      if (coauthorship) {
        await db().insert(coauthorships).values(coauthorship);
      }
    }
  });

  it('withdraws posts and keeps the pin after the last one', async () => {
    const [alicePost] = await postIds();

    expect(
      (await send('DELETE', `/pins/${pinId}/posts/${carolPost}`, 'alice'))
        .status
    ).toBe(404);
    expect(
      (await send('DELETE', `/pins/${pinId}/posts/${alicePost}`, 'alice'))
        .status
    ).toBe(204);

    const withdrawn = await get(`/pins/${pinId}`, 'carol');

    expect(withdrawn.body).toMatchObject({
      comment: '',
      images: [],
      comments: [],
      likes_count: 0
    });
    expect(await postIds()).toEqual([carolPost]);
    expect((await send('POST', `/pins/${pinId}/like`, 'bob')).status).toBe(404);

    const withoutPost = await send('PUT', `/me/pins/${pinId}`, 'alice', {
      name: 'Tonkotsu Stand',
      image_ids: [ids.shoyuImage]
    });

    expect(withoutPost.body).toMatchObject({
      name: 'Tonkotsu Stand',
      comment: '',
      images: []
    });

    const reposts = await Promise.all(
      ['Back again', 'Back twice'].map((body) =>
        send('POST', `/pins/${pinId}/posts`, 'alice', {
          body,
          image_ids: [ids.shoyuImage]
        })
      )
    );
    const reposted = await get(`/pins/${pinId}`, 'carol');

    expect(reposts.map(({ status }) => status).sort()).toEqual([200, 422]);
    expect(reposted.body).toMatchObject({
      comment: reposted.body.posts[1].body,
      images: [{ id: ids.shoyuImage }],
      posts: [
        { id: carolPost },
        { author: { id: ids.alice }, images: [{ id: ids.shoyuImage }] }
      ]
    });
    expect(
      (
        await send(
          'DELETE',
          `/pins/${pinId}/posts/${reposted.body.posts[1].id}`,
          'alice'
        )
      ).status
    ).toBe(204);
    expect(
      (await send('DELETE', `/pins/${pinId}/posts/${carolPost}`, 'carol'))
        .status
    ).toBe(204);

    const emptied = await get(`/pins/${pinId}`, 'carol');

    expect(emptied.status).toBe(200);
    expect(emptied.body).toMatchObject({
      name: 'Tonkotsu Stand',
      comment: '',
      images: [],
      posts: []
    });
    expect(
      (await send('DELETE', `/pins/${pinId}/posts/${carolPost}`, 'carol'))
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

  it("lets another map editor change the pin's name, location and tags, leaving the posts alone", async () => {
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
      comment: 'Dipping noodles',
      latitude: 35.7,
      longitude: 139.7,
      images: [{ id: ids.shoyuImage }],
      property_option_ids: []
    });
    expect(revisions.at(-1)).toMatchObject({
      userId: ids.carol,
      name: 'Tsukemen Place',
      comment: 'Dipping noodles',
      imageIds: [ids.shoyuImage],
      propertyOptionIds: []
    });
    expect((await postsOf(pinId))[0]?.revisions).toHaveLength(1);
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
      comment: 'Dipping noodles',
      latitude: 35.6,
      images: [{ id: ids.shoyuImage }],
      property_option_ids: [ids.salty]
    });
    expect(unchanged.status).toBe(200);
    expect(await pinRevisionsOf(pinId)).toHaveLength(2);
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
});

describe('DELETE /pins/:id', () => {
  async function carolPin(withAlice: boolean) {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'carol', {
      name: 'Soba Shop',
      comment: 'Carol on soba',
      latitude: 35.6,
      longitude: 139.6
    });

    if (withAlice) {
      await send('POST', `/pins/${body.id}/posts`, 'alice', {
        body: 'Alice on soba'
      });
    }

    return body.id as number;
  }

  const postStatuses = async (pinId: number) =>
    (
      await db()
        .select({ status: posts.status })
        .from(posts)
        .where(eq(posts.pinId, pinId))
    ).map(({ status }) => status);

  async function emptyPinOfCarol() {
    const pinId = await carolPin(false);
    const [post] = await db()
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.pinId, pinId));

    expect(
      (await send('DELETE', `/pins/${pinId}/posts/${post?.id}`, 'carol')).status
    ).toBe(204);
    expect(await postStatuses(pinId)).toEqual(['deleted']);

    return pinId;
  }

  it('marks the pin deletable for the author of its map, its creator and those with a post on it', async () => {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'carol', {
      name: 'Ramen Stall',
      comment: 'Carol on ramen',
      latitude: 35.6,
      longitude: 139.6
    });
    const responses = await Promise.all(
      (['alice', 'carol', 'dave'] as const).map((user) =>
        get(`/pins/${body.id}`, user)
      )
    );

    expect(
      responses.map(({ status, body }) => [status, body.deletable])
    ).toEqual([
      [200, true],
      [200, true],
      [200, false]
    ]);

    const empty = await emptyPinOfCarol();

    expect(
      (
        await Promise.all(
          (['alice', 'carol', 'dave'] as const).map((user) =>
            get(`/pins/${empty}`, user)
          )
        )
      ).map(({ body }) => body.deletable)
    ).toEqual([true, true, false]);
  });

  it('leaves a pin with notes by others deletable only for the author of its map', async () => {
    const shared = await carolPin(true);
    const responses = await Promise.all(
      (['alice', 'carol'] as const).map((user) => get(`/pins/${shared}`, user))
    );

    expect(responses.map(({ body }) => body.deletable)).toEqual([true, false]);
  });

  it('lets the author of the map delete a pin with every post on it', async () => {
    const pinId = await carolPin(true);

    expect((await send('DELETE', `/pins/${pinId}`, 'alice')).status).toBe(204);
    expect((await get(`/pins/${pinId}`, 'carol')).status).toBe(404);
    expect(await postStatuses(pinId)).toEqual(['deleted', 'deleted']);
    expect((await pinRevisionsOf(pinId)).at(-1)).toMatchObject({
      userId: ids.alice,
      status: 'deleted'
    });
    expect((await send('DELETE', `/pins/${pinId}`, 'alice')).status).toBe(404);
  });

  it('lets a coauthor delete a pin only without notes by others', async () => {
    const shared = await carolPin(true);
    const refused = await send(
      'DELETE',
      `/pins/${shared}`,
      'carol',
      undefined,
      'ja'
    );

    expect(refused.status).toBe(409);
    expect(refused.body.detail).toBe(
      'ほかの人のノートがあるため、このピンは削除できません。自分のノートはノートのメニューから削除できます。'
    );
    expect(await postStatuses(shared)).toEqual(['published', 'published']);

    const own = await carolPin(false);

    expect((await send('DELETE', `/pins/${own}`, 'carol')).status).toBe(204);
    expect((await get(`/pins/${own}`, 'alice')).status).toBe(404);
    expect(await postStatuses(own)).toEqual(['deleted']);

    const empty = await emptyPinOfCarol();

    expect((await send('DELETE', `/pins/${empty}`, 'carol')).status).toBe(204);
    expect((await get(`/pins/${empty}`, 'alice')).status).toBe(404);
    expect((await pinRevisionsOf(empty)).at(-1)).toMatchObject({
      userId: ids.carol,
      status: 'deleted'
    });
  });

  it('answers 404 to someone without a post on the pin who does not own the map', async () => {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Udon Bar',
      comment: 'Alice on udon',
      latitude: 35.6,
      longitude: 139.6
    });

    expect((await send('DELETE', `/pins/${body.id}`, 'bob')).status).toBe(404);
    expect((await send('DELETE', `/pins/${body.id}`, 'carol')).status).toBe(
      404
    );
    expect(await postStatuses(body.id)).toEqual(['published']);
  });
});

describe('posts removed by moderation', () => {
  let decisionDay = 1;

  async function decide(postId: number, outcome: 'removed' | 'kept') {
    await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Post',
        moderatableId: postId,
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
    const posted = await send('POST', `/pins/${body.id}/posts`, 'carol', {
      body: 'Carol on miso'
    });
    const [alicePost, carolPost] = posted.body.posts.map(
      ({ id }: { id: number }) => id
    );

    return { pinId: body.id as number, alicePost, carolPost };
  }

  it('hides a removed post and refuses to react to or revise it', async () => {
    const { pinId, alicePost, carolPost } = await sharedPin();
    const postPath = `/pins/${pinId}/posts/${carolPost}`;

    await send('POST', `${postPath}/like`, 'alice');
    await decide(carolPost, 'removed');

    const { status, body } = await get(`/pins/${pinId}`, 'alice');

    expect(status).toBe(200);
    expect(body.posts.map(({ id }: { id: number }) => id)).toEqual([alicePost]);
    expect((await send('POST', `${postPath}/like`, 'alice')).status).toBe(404);
    expect(
      (await send('POST', `${postPath}/comments`, 'alice', { comment: 'Hi' }))
        .status
    ).toBe(404);
    expect(
      (await send('PATCH', postPath, 'carol', { body: 'Edited' })).status
    ).toBe(404);
    expect((await send('DELETE', postPath, 'carol')).status).toBe(404);
    expect(
      (await send('POST', `/pins/${pinId}/posts`, 'carol', { body: 'Again' }))
        .status
    ).toBe(422);
    expect(
      (await get('/v2/me/pins', 'carol')).body.data.map(
        ({ id }: { id: number }) => id
      )
    ).not.toContain(pinId);
  });

  it('answers the v1 comment and images of the pin author post only while it is shown', async () => {
    const { pinId, carolPost } = await sharedPin();
    const pinAuthorPost = (await postsOf(pinId))[0]?.id ?? 0;

    expect((await get(`/pins/${pinId}`, 'carol')).body).toMatchObject({
      comment: 'Alice on miso',
      images: [{ id: ids.shoyuImage }]
    });

    await decide(pinAuthorPost, 'removed');

    const { status, body } = await get(`/pins/${pinId}`, 'carol');

    expect(status).toBe(200);
    expect(body).toMatchObject({ comment: '', images: [], likes_count: 0 });
    expect(body.posts.map(({ id }: { id: number }) => id)).toEqual([carolPost]);
    expect(
      (await send('PUT', `/me/pins/${pinId}`, 'alice', { comment: 'Back' }))
        .status
    ).toBe(404);
    expect((await send('DELETE', `/me/pins/${pinId}`, 'alice')).status).toBe(
      404
    );
    expect((await postsOf(pinId))[0]?.status).toBe('published');
  });

  it('hides a pin without a shown post until a later decision keeps one', async () => {
    const { body } = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Lonely Ramen',
      comment: 'Only Alice',
      latitude: 35.6,
      longitude: 139.6
    });
    const pinId = body.id as number;
    const postId = (await postsOf(pinId))[0]?.id ?? 0;

    await decide(postId, 'removed');

    expect((await get(`/pins/${pinId}`, 'carol')).status).toBe(404);
    expect((await get(`/guest/pins/${pinId}`)).status).toBe(404);
    expect(
      (await send('PATCH', `/pins/${pinId}`, 'carol', { name: 'Renamed' }))
        .status
    ).toBe(404);

    await decide(postId, 'kept');

    expect((await get(`/pins/${pinId}`, 'carol')).status).toBe(200);
    expect((await get(`/guest/pins/${pinId}`)).status).toBe(200);
  });
});
