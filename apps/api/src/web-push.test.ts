import {
  createExecutionContext,
  createMessageBatch,
  env,
  getQueueResult
} from 'cloudflare:test';
import { asc, eq } from 'drizzle-orm';
import { exportPKCS8, generateKeyPair, jwtVerify } from 'jose';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEVELOPMENT } from '../environments.ts';
import { GOOGLE_TOKEN_URL } from './auth/service-account.ts';
import { database } from './db/client.ts';
import {
  blocks,
  comments,
  mutes,
  noteRevisions,
  notes,
  notifications,
  pushRegistrations,
  userPreferences,
  users,
  votes
} from './db/schema.ts';
import worker from './index.ts';
import { at, IMAGE_BASE, ids, seedWorld } from './test/world.ts';
import { enqueueWebPush, type WebPushMessage } from './web-push.ts';

const FCM_URL = `https://fcm.googleapis.com/v1/projects/${env.GOOGLE_PROJECT_ID}/messages:send`;
const ACCESS_TOKEN = 'fcm-access-token';
const dave = 4;
const erin = 5;
const stamp = { createdAt: at(28), updatedAt: at(28) };

const db = () => database(env.DB);

const fidOf = (name: string) => name.padEnd(22, '0');
const nameOf = (fid: string) => fid.replace(/0+$/, '');

const registration = (userId: number, name: string) => ({
  userId,
  fid: fidOf(name),
  ...stamp
});

async function serviceAccount() {
  const { privateKey, publicKey } = await generateKeyPair('RS256', {
    extractable: true
  });

  return {
    publicKey,
    pem: await exportPKCS8(privateKey)
  };
}

let account: Awaited<ReturnType<typeof serviceAccount>>;

const notificationIds: Record<string, number> = {};

async function recordNotification(
  name: string,
  row: {
    key: string;
    notifiableType: string;
    notifiableId: number;
    notifierId: number;
    recipientId: number;
  }
) {
  const [inserted] = await db()
    .insert(notifications)
    .values({
      ...row,
      notifierType: 'User',
      recipientType: 'User',
      read: false,
      ...stamp
    })
    .returning({ id: notifications.id });

  notificationIds[name] = inserted?.id ?? 0;
}

beforeAll(async () => {
  await seedWorld(env.DB);
  account = await serviceAccount();
  await db()
    .insert(users)
    .values([
      { id: dave, uid: 'dave', name: 'Dave', ...stamp },
      { id: erin, uid: 'erin', name: 'Erin', ...stamp }
    ]);
  await db()
    .insert(pushRegistrations)
    .values([
      registration(ids.alice, 'alice-browser'),
      registration(ids.bob, 'bob-phone'),
      registration(ids.bob, 'bob-laptop'),
      registration(ids.carol, 'carol-browser'),
      registration(dave, 'dave-gone'),
      registration(dave, 'dave-invalid'),
      registration(dave, 'dave-ok'),
      registration(erin, 'erin-unavailable')
    ]);
  await db()
    .insert(userPreferences)
    .values({ userId: ids.carol, webPush: '{"liked":false}', ...stamp });
  await db()
    .insert(blocks)
    .values({ blockerId: ids.alice, blockedId: ids.carol, createdAt: at(28) });
  await db()
    .insert(mutes)
    .values({ muterId: ids.carol, mutedId: ids.bob, createdAt: at(28) });

  await recordNotification('likedComment', {
    key: 'liked',
    notifiableType: 'Comment',
    notifiableId: ids.pinComment,
    notifierId: ids.alice,
    recipientId: ids.bob
  });
  await recordNotification('comment', {
    key: 'comment',
    notifiableType: 'Chapter',
    notifiableId: ids.noodleStory,
    notifierId: ids.bob,
    recipientId: ids.alice
  });
  await recordNotification('invited', {
    key: 'coauthor_invited',
    notifiableType: 'Map',
    notifiableId: ids.ramen,
    notifierId: dave,
    recipientId: ids.alice
  });
  await recordNotification('deletedSubject', {
    key: 'comment',
    notifiableType: 'Comment',
    notifiableId: ids.deletedPinComment,
    notifierId: ids.bob,
    recipientId: ids.alice
  });
  await recordNotification('likedOff', {
    key: 'liked',
    notifiableType: 'Pin',
    notifiableId: ids.shoyu,
    notifierId: dave,
    recipientId: ids.carol
  });
  await recordNotification('blockedByRecipient', {
    key: 'comment',
    notifiableType: 'Note',
    notifiableId: ids.shoyuNote,
    notifierId: ids.carol,
    recipientId: ids.alice
  });
  await recordNotification('blockedByNotifier', {
    key: 'comment',
    notifiableType: 'Note',
    notifiableId: ids.shoyuNote,
    notifierId: ids.alice,
    recipientId: ids.carol
  });
  await recordNotification('muted', {
    key: 'comment',
    notifiableType: 'Note',
    notifiableId: ids.shoyuNote,
    notifierId: ids.bob,
    recipientId: ids.carol
  });
  await recordNotification('toDave', {
    key: 'comment',
    notifiableType: 'Note',
    notifiableId: ids.shoyuNote,
    notifierId: ids.alice,
    recipientId: dave
  });
  await recordNotification('toErin', {
    key: 'comment',
    notifiableType: 'Note',
    notifiableId: ids.shoyuNote,
    notifierId: ids.alice,
    recipientId: erin
  });
  const [noteComment] = await db()
    .insert(comments)
    .values({
      commentableType: 'Note',
      commentableId: ids.shoyuNote,
      userId: ids.bob,
      body: 'On the note',
      ...stamp
    })
    .returning({ id: comments.id });
  await db()
    .insert(comments)
    .values(
      [ids.alice, ids.carol].map((userId) => ({
        commentableType: 'Note',
        commentableId: ids.shoyuNote,
        userId,
        body: 'Also on the note',
        ...stamp
      }))
    );

  await db()
    .insert(votes)
    .values({
      votableType: 'Comment',
      votableId: noteComment?.id ?? 0,
      voterType: 'User',
      voterId: ids.alice,
      voteFlag: true,
      ...stamp
    });
  await recordNotification('likedNote', {
    key: 'liked',
    notifiableType: 'Note',
    notifiableId: ids.shoyuNote,
    notifierId: ids.bob,
    recipientId: ids.alice
  });
  const [deletedNote] = await db()
    .insert(notes)
    .values({
      pinId: ids.shoyu,
      userId: ids.bob,
      body: 'Removed by the author',
      status: 'deleted',
      ...stamp
    })
    .returning({ id: notes.id });
  const [deletion] = await db()
    .insert(noteRevisions)
    .values({
      noteId: deletedNote?.id ?? 0,
      userId: ids.alice,
      body: 'Removed by the author',
      status: 'deleted',
      ...stamp
    })
    .returning({ id: noteRevisions.id });

  await db()
    .update(notes)
    .set({ currentRevisionId: deletion?.id })
    .where(eq(notes.id, deletedNote?.id ?? 0));
  await recordNotification('noteDeleted', {
    key: 'note_deleted',
    notifiableType: 'Note',
    notifiableId: deletedNote?.id ?? 0,
    notifierId: ids.alice,
    recipientId: ids.bob
  });
  await recordNotification('likedNoteComment', {
    key: 'liked',
    notifiableType: 'Comment',
    notifiableId: noteComment?.id ?? 0,
    notifierId: ids.alice,
    recipientId: ids.bob
  });
});

type Sent = { fid: string; data: Record<string, string> };

const invalidFid = Response.json(
  {
    error: {
      code: 400,
      status: 'INVALID_ARGUMENT',
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.BadRequest',
          fieldViolations: [{ field: 'message.fid' }]
        }
      ]
    }
  },
  { status: 400 }
);

function mockGoogle(
  statusOf: (name: string) => number | Response | Error = () => 200
) {
  const sent: Sent[] = [];
  const tokenRequests: FormData[] = [];
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const request = new Request(input, init);

      if (request.url === GOOGLE_TOKEN_URL) {
        tokenRequests.push(await request.formData());
        return Response.json({ access_token: ACCESS_TOKEN, expires_in: 3599 });
      }

      expect(request.url).toBe(FCM_URL);
      expect(request.headers.get('authorization')).toBe(
        `Bearer ${ACCESS_TOKEN}`
      );

      const { message } = (await request.json()) as { message: Sent };
      const status = statusOf(nameOf(message.fid));

      if (status instanceof Error) {
        throw status;
      }

      sent.push(message);
      return status instanceof Response
        ? status.clone()
        : Response.json({}, { status });
    });

  return { fetch, sent, tokenRequests };
}

async function deliver(
  names: string[],
  {
    privateKey = account.pem,
    registrationIds
  }: {
    privateKey?: string;
    registrationIds?: number[];
  } = {}
) {
  const batch = createMessageBatch<WebPushMessage>(
    DEVELOPMENT.webPushQueue,
    names.map((name) => ({
      id: name,
      timestamp: new Date(),
      attempts: 1,
      body: {
        notificationId: notificationIds[name] ?? 0,
        registrationIds
      }
    }))
  );
  const ctx = createExecutionContext();
  const redelivered = vi.spyOn(env.WEB_PUSH_QUEUE, 'sendBatch');

  await worker.queue(batch, {
    ...env,
    GOOGLE_PRIVATE_KEY: privateKey
  });

  return { ...(await getQueueResult(batch, ctx)), redelivered };
}

async function registrationIdsOf(userId: number, names: string[]) {
  const rows = await db()
    .select({ id: pushRegistrations.id, fid: pushRegistrations.fid })
    .from(pushRegistrations)
    .where(eq(pushRegistrations.userId, userId));

  return rows
    .filter((row) => names.includes(nameOf(row.fid)))
    .map((row) => row.id);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('enqueueWebPush', () => {
  it('sends at most 100 messages a batch and keeps on when one fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const sendBatch = vi
      .spyOn(env.WEB_PUSH_QUEUE, 'sendBatch')
      .mockRejectedValueOnce(new Error('Queue unavailable'));
    const recorded = Array.from({ length: 201 }, (_, index) => ({
      id: index + 1
    }));

    await enqueueWebPush(env.WEB_PUSH_QUEUE, recorded);

    expect(
      sendBatch.mock.calls.map(([messages]) =>
        [...messages].map(({ body }) => body.notificationId)
      )
    ).toEqual([
      recorded.slice(0, 100).map(({ id }) => id),
      recorded.slice(100, 200).map(({ id }) => id),
      [201]
    ]);
  });
});

describe('deliverWebPush', () => {
  it('sends the notification data to every push registration of the recipient', async () => {
    const { sent } = mockGoogle();
    const result = await deliver(['likedComment', 'comment', 'invited']);
    const likedComment = {
      icon: `${IMAGE_BASE}/alice/avatar`,
      click_action: `${env.WEB_ENDPOINT}/pins/${ids.shoyu}`,
      notification_id: String(notificationIds.likedComment),
      key: 'liked',
      notifier_id: String(ids.alice),
      recipient_uid: 'bob',
      notifier_name: 'Alice',
      notifiable_id: String(ids.pinComment),
      notifiable_type: 'comment'
    };

    expect(sent).toHaveLength(4);
    expect(sent).toEqual(
      expect.arrayContaining([
        { fid: fidOf('bob-phone'), data: likedComment },
        { fid: fidOf('bob-laptop'), data: likedComment },
        {
          fid: fidOf('alice-browser'),
          data: {
            icon: '',
            click_action: `${env.WEB_ENDPOINT}/chapters/${ids.noodleStory}`,
            notification_id: String(notificationIds.comment),
            key: 'comment',
            notifier_id: String(ids.bob),
            recipient_uid: 'alice',
            notifier_name: 'Bob',
            notifiable_id: String(ids.noodleStory),
            notifiable_type: 'chapter'
          }
        },
        {
          fid: fidOf('alice-browser'),
          data: {
            icon: '',
            click_action: `${env.WEB_ENDPOINT}/coauthorship_invitations`,
            notification_id: String(notificationIds.invited),
            key: 'coauthor_invited',
            notifier_id: String(dave),
            recipient_uid: 'alice',
            notifier_name: 'Dave',
            notifiable_id: String(ids.ramen),
            notifiable_type: 'map'
          }
        }
      ])
    );
    expect(result.explicitAcks.sort()).toEqual([
      'comment',
      'invited',
      'likedComment'
    ]);
    expect(result.retryMessages).toEqual([]);
  });

  it('sends a notification on a note as one on its pin', async () => {
    const { sent } = mockGoogle();

    await deliver(['likedNote', 'likedNoteComment']);

    expect(sent).toEqual(
      expect.arrayContaining([
        {
          fid: fidOf('alice-browser'),
          data: expect.objectContaining({
            click_action: `${env.WEB_ENDPOINT}/pins/${ids.shoyu}`,
            notification_id: String(notificationIds.likedNote),
            notifiable_id: String(ids.shoyu),
            notifiable_type: 'pin'
          })
        },
        {
          fid: fidOf('bob-phone'),
          data: expect.objectContaining({
            click_action: `${env.WEB_ENDPOINT}/pins/${ids.shoyu}`,
            notification_id: String(notificationIds.likedNoteComment),
            notifiable_type: 'comment'
          })
        }
      ])
    );
  });

  it.each([
    ['the recipient turned the key off', 'likedOff'],
    ['it reports a deleted note', 'noteDeleted'],
    ['the recipient blocks the notifier', 'blockedByRecipient'],
    ['the notifier blocks the recipient', 'blockedByNotifier'],
    ['the recipient mutes the notifier', 'muted'],
    ['its content was deleted before the push', 'deletedSubject'],
    ['the notification does not exist', 'missing']
  ])('sends nothing and acknowledges when %s', async (_, name) => {
    const { fetch } = mockGoogle();
    const result = await deliver([name]);

    expect(fetch).not.toHaveBeenCalled();
    expect(result.explicitAcks.length + Number(result.ackAll)).toBe(1);
    expect(result.retryMessages).toEqual([]);
  });

  it('keeps the registration and drops the push when FCM rejects the message itself', async () => {
    mockGoogle((name) => (name === 'alice-browser' ? 400 : 200));
    const result = await deliver(['comment']);

    expect(result.explicitAcks).toEqual(['comment']);
    expect(result.retryMessages).toEqual([]);
    expect(
      await db()
        .select({ fid: pushRegistrations.fid })
        .from(pushRegistrations)
        .where(eq(pushRegistrations.userId, ids.alice))
    ).toEqual([{ fid: fidOf('alice-browser') }]);
  });

  it('removes a registration made under another sender', async () => {
    mockGoogle((name) =>
      name === 'erin-unavailable'
        ? Response.json(
            {
              error: {
                code: 403,
                details: [
                  {
                    '@type':
                      'type.googleapis.com/google.firebase.fcm.v1.FcmError',
                    errorCode: 'SENDER_ID_MISMATCH'
                  }
                ]
              }
            },
            { status: 403 }
          )
        : 200
    );
    const result = await deliver(['toErin']);

    expect(result.explicitAcks).toEqual(['toErin']);
    expect(
      await db()
        .select()
        .from(pushRegistrations)
        .where(eq(pushRegistrations.userId, erin))
    ).toEqual([]);
    await db()
      .insert(pushRegistrations)
      .values(registration(erin, 'erin-unavailable'));
  });

  it('retries the whole batch later when no access token can be had', async () => {
    const result = await deliver(['comment'], { privateKey: 'not a key' });

    expect(result.retryBatch.retry).toBe(true);
    expect(result.explicitAcks).toEqual([]);
  });

  it('signs in again and retries when FCM refuses the access token', async () => {
    const fresh = await serviceAccount();
    let refused = false;
    const { tokenRequests } = mockGoogle(() => {
      if (refused) {
        return 200;
      }

      refused = true;
      return 401;
    });

    const first = await deliver(['comment'], { privateKey: fresh.pem });
    await deliver(['comment'], { privateKey: fresh.pem });

    expect(first.retryMessages).toEqual([{ msgId: 'comment' }]);
    expect(tokenRequests).toHaveLength(2);
  });

  it('removes the registrations FCM reports as unregistered or invalid', async () => {
    const { sent } = mockGoogle(
      (name) => ({ 'dave-gone': 404, 'dave-invalid': invalidFid })[name] ?? 200
    );
    const result = await deliver(['toDave']);

    expect(sent.map(({ fid }) => nameOf(fid)).sort()).toEqual([
      'dave-gone',
      'dave-invalid',
      'dave-ok'
    ]);
    expect(
      await db()
        .select({ fid: pushRegistrations.fid })
        .from(pushRegistrations)
        .where(eq(pushRegistrations.userId, dave))
        .orderBy(asc(pushRegistrations.id))
    ).toEqual([{ fid: fidOf('dave-ok') }]);
    expect(result.explicitAcks).toEqual(['toDave']);
  });

  it.each([
    ['FCM is unavailable', 503],
    ['FCM throttles', 429],
    ['the request fails', new TypeError('Network connection lost')]
  ])(
    'retries only the message whose push failed when %s',
    async (_, failure) => {
      mockGoogle((name) => (name === 'erin-unavailable' ? failure : 200));
      const result = await deliver(['toErin', 'likedComment']);

      expect(result.retryMessages).toEqual([{ msgId: 'toErin' }]);
      expect(result.explicitAcks).toEqual(['likedComment']);
      expect(result.redelivered).not.toHaveBeenCalled();
      expect(
        await db()
          .select({ fid: pushRegistrations.fid })
          .from(pushRegistrations)
          .where(eq(pushRegistrations.userId, erin))
      ).toEqual([{ fid: fidOf('erin-unavailable') }]);
    }
  );

  it('redelivers only to the registrations whose push failed', async () => {
    const { sent } = mockGoogle((name) => (name === 'bob-laptop' ? 503 : 200));
    const result = await deliver(['likedComment']);

    expect(sent.map(({ fid }) => nameOf(fid)).sort()).toEqual([
      'bob-laptop',
      'bob-phone'
    ]);
    expect(result.explicitAcks).toEqual(['likedComment']);
    expect(result.retryMessages).toEqual([]);
    expect(result.redelivered).toHaveBeenCalledWith([
      {
        body: {
          notificationId: notificationIds.likedComment,
          registrationIds: await registrationIdsOf(ids.bob, ['bob-laptop'])
        },
        delaySeconds: 60
      }
    ]);
  });

  it('sends a redelivery only to the registrations it names', async () => {
    const { sent } = mockGoogle();
    const result = await deliver(['likedComment'], {
      registrationIds: await registrationIdsOf(ids.bob, ['bob-laptop'])
    });

    expect(sent.map(({ fid }) => nameOf(fid))).toEqual(['bob-laptop']);
    expect(result.explicitAcks).toEqual(['likedComment']);
  });

  it('signs in as the service account once and reuses the access token', async () => {
    const fresh = await serviceAccount();
    const { tokenRequests } = mockGoogle();

    await deliver(['likedComment'], { privateKey: fresh.pem });
    await deliver(['comment'], { privateKey: fresh.pem });

    expect(tokenRequests).toHaveLength(1);
    expect(tokenRequests[0]?.get('grant_type')).toBe(
      'urn:ietf:params:oauth:grant-type:jwt-bearer'
    );

    const { payload } = await jwtVerify(
      String(tokenRequests[0]?.get('assertion')),
      fresh.publicKey,
      {
        issuer: env.GOOGLE_CLIENT_EMAIL,
        audience: GOOGLE_TOKEN_URL
      }
    );

    expect(payload.scope).toBe(
      'https://www.googleapis.com/auth/firebase.messaging'
    );
  });

  it('accepts a private key whose newlines are stored escaped', async () => {
    const fresh = await serviceAccount();
    const { sent } = mockGoogle();

    await deliver(['comment'], {
      privateKey: fresh.pem.replaceAll('\n', '\\n')
    });

    expect(sent.map(({ fid }) => nameOf(fid))).toEqual(['alice-browser']);
  });
});
