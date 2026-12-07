import type { WebPushPreferences } from '@qoodish/api-contract';
import { and, eq, notExists, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  devicesQuery,
  effectiveWebPush,
  latestPreferencesQuery,
  pushRegistrationsQuery,
  removeDevices,
  removePushRegistrations
} from './accounts.ts';
import {
  forgetServiceAccountToken,
  serviceAccountOf,
  serviceAccountToken
} from './auth/service-account.ts';
import {
  chunks,
  type Database,
  database,
  inIds,
  uniqueIds
} from './db/client.ts';
import {
  comments,
  images,
  mutes,
  notes,
  notifications,
  users
} from './db/schema.ts';
import type { Env } from './env.ts';
import { variantUrl } from './images.ts';
import { clickAction } from './notifications.ts';
import { noBlockBetween } from './visibility.ts';

export type WebPushMessage = {
  notificationId: number;
  deviceIds?: number[];
  registrationIds?: number[];
};

type Outcome = 'sent' | 'stale' | 'retry' | 'dropped';

type Recipient = {
  kind: 'device' | 'registration';
  id: number;
  userId: number;
  target: { token: string } | { fid: string };
};

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const FCM_TIMEOUT_MS = 10_000;
const FCM_CONCURRENCY = 6;
const REDELIVERY_DELAY_SECONDS = 60;

const fcmError = z.object({
  error: z.object({
    details: z
      .array(
        z.object({
          errorCode: z.string().optional(),
          fieldViolations: z
            .array(z.object({ field: z.string().optional() }))
            .optional()
        })
      )
      .optional()
  })
});

export async function enqueueWebPush(
  queue: Queue<WebPushMessage>,
  recorded: readonly { id: number }[]
): Promise<void> {
  if (recorded.length === 0) {
    return;
  }

  try {
    await queue.sendBatch(
      recorded.map(({ id }) => ({ body: { notificationId: id } }))
    );
  } catch (error) {
    console.error('Failed to enqueue web push', error);
  }
}

type PushedNotification = {
  id: number;
  key: string;
  notifiableType: string;
  notifiableId: number;
  notifierId: number;
  recipientId: number;
  notifierName: string | null;
  notifierImageUrl: string | null;
  commentableType: string | null;
  commentableId: number | null;
  notePinId: number | null;
};

type Link = { type: string; id: number };

function shownAs(row: PushedNotification, link: Link): Link {
  return link.type === 'Note' && row.notePinId !== null
    ? { type: 'Pin', id: row.notePinId }
    : link;
}

function subjectOf(row: PushedNotification): Link {
  return row.notifiableType === 'Comment'
    ? { type: row.notifiableType, id: row.notifiableId }
    : shownAs(row, { type: row.notifiableType, id: row.notifiableId });
}

function linkedOf(row: PushedNotification): Link | null {
  if (row.notifiableType !== 'Comment') {
    return subjectOf(row);
  }

  return row.commentableType === null || row.commentableId === null
    ? null
    : shownAs(row, { type: row.commentableType, id: row.commentableId });
}

function pushData(
  row: PushedNotification,
  webEndpoint: string
): Record<string, string> {
  const subject = subjectOf(row);

  return {
    icon:
      row.notifierImageUrl === null
        ? ''
        : variantUrl(row.notifierImageUrl, 'avatar'),
    click_action: `${webEndpoint}${clickAction(row.key, subject, linkedOf(row))}`,
    notification_id: String(row.id),
    key: row.key,
    notifier_id: String(row.notifierId),
    notifier_name: row.notifierName ?? '',
    notifiable_id: String(subject.id),
    notifiable_type: subject.type.toLowerCase()
  };
}

async function pushedNotifications(
  db: Database,
  notificationIds: readonly number[]
): Promise<PushedNotification[]> {
  const rows = await db
    .select({
      id: notifications.id,
      key: notifications.key,
      notifiableType: notifications.notifiableType,
      notifiableId: notifications.notifiableId,
      notifierId: sql<number>`${users.id}`.as('notifier_user_id'),
      recipientId: notifications.recipientId,
      notifierName: users.name,
      notifierImageUrl: images.url,
      commentableType: comments.commentableType,
      commentableId: comments.commentableId,
      notePinId: notes.pinId
    })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.notifierId))
    .leftJoin(images, eq(images.id, users.imageId))
    .leftJoin(
      comments,
      and(
        eq(notifications.notifiableType, 'Comment'),
        eq(comments.id, notifications.notifiableId)
      )
    )
    .leftJoin(
      notes,
      or(
        and(
          eq(notifications.notifiableType, 'Note'),
          eq(notes.id, notifications.notifiableId)
        ),
        and(
          eq(comments.commentableType, 'Note'),
          eq(notes.id, comments.commentableId)
        )
      )
    )
    .where(
      and(
        inIds(notifications.id, notificationIds),
        eq(notifications.notifierType, 'User'),
        eq(notifications.recipientType, 'User'),
        noBlockBetween(db, notifications.recipientId, notifications.notifierId),
        notExists(
          db
            .select({ id: mutes.id })
            .from(mutes)
            .where(
              and(
                eq(mutes.muterId, notifications.recipientId),
                eq(mutes.mutedId, notifications.notifierId)
              )
            )
        )
      )
    );

  return rows.flatMap(
    ({ key, notifiableType, notifiableId, recipientId, ...row }) =>
      key === null ||
      notifiableType === null ||
      notifiableId === null ||
      recipientId === null
        ? []
        : [{ ...row, key, notifiableType, notifiableId, recipientId }]
  );
}

async function errorDetails(response: Response): Promise<string[]> {
  const parsed = fcmError.safeParse(await response.json().catch(() => null));

  return parsed.success
    ? (parsed.data.error.details ?? []).flatMap((detail) => [
        ...(detail.errorCode === undefined ? [] : [detail.errorCode]),
        ...(detail.fieldViolations ?? []).flatMap((violation) =>
          violation.field === undefined ? [] : [violation.field]
        )
      ])
    : [];
}

async function outcomeOf(response: Response): Promise<Outcome> {
  if (response.ok) {
    return 'sent';
  }

  if (response.status === 404) {
    return 'stale';
  }

  if (response.status === 400 || response.status === 403) {
    const details = await errorDetails(response);

    if (
      details.includes('SENDER_ID_MISMATCH') ||
      (response.status === 400 &&
        (details.includes('message.token') || details.includes('message.fid')))
    ) {
      return 'stale';
    }
  }

  if ([401, 429].includes(response.status) || response.status >= 500) {
    return 'retry';
  }

  console.error(`FCM rejected a web push with ${response.status}`);
  return 'dropped';
}

async function postToFcm(
  env: Env,
  accessToken: string,
  message: Recipient['target'] & { data: Record<string, string> }
): Promise<Outcome> {
  let response: Response;

  try {
    response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${env.GOOGLE_PROJECT_ID}/messages:send`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(FCM_TIMEOUT_MS)
      }
    );
  } catch (error) {
    console.warn(`FCM request failed: ${String(error)}`);
    return 'retry';
  }

  if (response.status === 401) {
    forgetServiceAccountToken(serviceAccountOf(env), FCM_SCOPE);
  }

  return outcomeOf(response);
}

export async function deliverWebPush(
  batch: MessageBatch<WebPushMessage>,
  env: Env
): Promise<void> {
  const db = database(env.DB);
  const rows = await pushedNotifications(
    db,
    uniqueIds(batch.messages.map((message) => message.body.notificationId))
  );

  if (rows.length === 0) {
    batch.ackAll();
    return;
  }

  const recipientIds = uniqueIds(rows.map((row) => row.recipientId));
  const [recipientDevices, recipientRegistrations, preferences] =
    await db.batch([
      devicesQuery(db, recipientIds),
      pushRegistrationsQuery(db, recipientIds),
      latestPreferencesQuery(db, recipientIds)
    ]);
  const recipients: Recipient[] = [
    ...recipientDevices.map(({ id, userId, registrationToken }) => ({
      kind: 'device' as const,
      id,
      userId,
      target: { token: registrationToken }
    })),
    ...recipientRegistrations.map(({ id, userId, fid }) => ({
      kind: 'registration' as const,
      id,
      userId,
      target: { fid }
    }))
  ];
  const storedWebPush = new Map(
    preferences.map((preference) => [preference.userId, preference.webPush])
  );
  const recipientsOf = Map.groupBy(recipients, (recipient) => recipient.userId);
  const allowedRows = new Map(
    rows
      .filter(
        (row) =>
          effectiveWebPush(storedWebPush.get(row.recipientId))[
            row.key as keyof WebPushPreferences
          ] === true
      )
      .map((row) => [row.id, row])
  );
  const deliveries = batch.messages.flatMap((message) => {
    const row = allowedRows.get(message.body.notificationId);
    const { deviceIds, registrationIds } = message.body;
    const targeted =
      deviceIds === undefined && registrationIds === undefined
        ? null
        : {
            device: new Set(deviceIds),
            registration: new Set(registrationIds)
          };

    return row === undefined
      ? []
      : (recipientsOf.get(row.recipientId) ?? [])
          .filter(
            (recipient) =>
              targeted === null || targeted[recipient.kind].has(recipient.id)
          )
          .map((recipient) => ({ message, row, recipient }));
  });

  if (deliveries.length === 0) {
    batch.ackAll();
    return;
  }

  let accessToken: string;

  try {
    accessToken = await serviceAccountToken(serviceAccountOf(env), FCM_SCOPE);
  } catch (error) {
    console.error('Failed to get an FCM access token', error);
    batch.retryAll({ delaySeconds: REDELIVERY_DELAY_SECONDS });
    return;
  }

  const outcomes: {
    message: Message<WebPushMessage>;
    recipient: Recipient;
    outcome: Outcome;
  }[] = [];

  for (const group of chunks(deliveries, FCM_CONCURRENCY)) {
    outcomes.push(
      ...(await Promise.all(
        group.map(async ({ message, row, recipient }) => ({
          message,
          recipient,
          outcome: await postToFcm(env, accessToken, {
            ...recipient.target,
            data: pushData(row, env.WEB_ENDPOINT)
          })
        }))
      ))
    );
  }

  const staleIds = (kind: Recipient['kind']) =>
    uniqueIds(
      outcomes
        .filter(
          ({ outcome, recipient }) =>
            outcome === 'stale' && recipient.kind === kind
        )
        .map(({ recipient }) => recipient.id)
    );

  try {
    await removeDevices(db, staleIds('device'));
  } catch (error) {
    console.error('Failed to remove stale devices', error);
  }

  try {
    await removePushRegistrations(db, staleIds('registration'));
  } catch (error) {
    console.error('Failed to remove stale push registrations', error);
  }

  const outcomesOf = Map.groupBy(outcomes, ({ message }) => message);
  const retried: Message<WebPushMessage>[] = [];
  const redelivered: Message<WebPushMessage>[] = [];
  const redeliveries: MessageSendRequest<WebPushMessage>[] = [];

  for (const message of batch.messages) {
    const attempted = outcomesOf.get(message) ?? [];
    const failed = attempted.filter(({ outcome }) => outcome === 'retry');

    if (failed.length > 0 && failed.length === attempted.length) {
      retried.push(message);
    } else if (failed.length > 0) {
      redelivered.push(message);
      const idsOf = (kind: Recipient['kind']) =>
        failed
          .filter(({ recipient }) => recipient.kind === kind)
          .map(({ recipient }) => recipient.id);

      redeliveries.push({
        body: {
          notificationId: message.body.notificationId,
          deviceIds: idsOf('device'),
          registrationIds: idsOf('registration')
        },
        delaySeconds: REDELIVERY_DELAY_SECONDS
      });
    }
  }

  if (redeliveries.length > 0) {
    try {
      await env.WEB_PUSH_QUEUE.sendBatch(redeliveries);
    } catch (error) {
      console.error('Failed to redeliver web push', error);
      retried.push(...redelivered);
    }
  }

  for (const message of batch.messages) {
    if (retried.includes(message)) {
      message.retry({ delaySeconds: REDELIVERY_DELAY_SECONDS });
    } else {
      message.ack();
    }
  }
}
