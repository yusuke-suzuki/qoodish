import type {
  ApiCursorPage,
  NotifiableType,
  Notification,
  NotificationGroup,
  NotificationKey,
  UserSummary
} from '@qoodish/api-contract';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  lt,
  lte,
  max,
  ne,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql
} from 'drizzle-orm';
import {
  currentTimestamp,
  type Database,
  generatedId,
  inIds,
  selected,
  uniqueIds
} from './db/client.ts';
import {
  chapterRevisionImages,
  chapters,
  comments,
  images,
  mapRevisionImages,
  maps,
  noteRevisionImages,
  noteRevisions,
  notes,
  notifications,
  pinRevisions,
  pins,
  users,
  votes
} from './db/schema.ts';
import { ApiError } from './errors.ts';
import { primaryImage } from './images.ts';
import { first } from './routing.ts';
import { type UserRow, userSummary, usersQuery } from './users.ts';
import {
  type ContentType,
  noBlockBetween,
  shownTo,
  type Viewer,
  visible,
  visibleNote
} from './visibility.ts';

const KEYS: readonly NotificationKey[] = [
  'coauthor_invited',
  'coauthor_joined',
  'liked',
  'note_deleted',
  'comment',
  'published'
];
const PER_PAGE = 20;
const NOTIFIERS_LIMIT = 2;

type Notifiable = {
  status: string;
  imageUrl: string | null;
};

type Summary = {
  key: string | null;
  notifiableType: string | null;
  notifiableId: number | null;
  latestId: number | null;
  read: number | null;
};

function groupKey(row: {
  key: string | null;
  notifiableType: string | null;
  notifiableId: number | null;
}): string {
  return JSON.stringify([row.key, row.notifiableType, row.notifiableId]);
}

function removedNoteNotice(
  db: Database,
  shownMaps: SQLWrapper
): SQL | undefined {
  return and(
    eq(notifications.key, 'note_deleted'),
    eq(notifications.notifiableType, 'Note'),
    exists(
      db
        .select({ id: notes.id })
        .from(notes)
        .innerJoin(pins, eq(pins.id, notes.pinId))
        .where(
          and(
            eq(notes.id, notifications.notifiableId),
            visible(notes.id, 'Note'),
            visible(pins.id, 'Pin'),
            inArray(pins.mapId, shownMaps),
            or(
              and(
                eq(notes.status, 'deleted'),
                exists(
                  db
                    .select({ id: noteRevisions.id })
                    .from(noteRevisions)
                    .where(
                      and(
                        eq(noteRevisions.id, notes.currentRevisionId),
                        eq(noteRevisions.userId, notifications.notifierId)
                      )
                    )
                )
              ),
              and(
                ne(notes.status, 'deleted'),
                eq(pins.status, 'deleted'),
                exists(
                  db
                    .select({ id: pinRevisions.id })
                    .from(pinRevisions)
                    .where(
                      and(
                        eq(pinRevisions.id, pins.currentRevisionId),
                        eq(pinRevisions.userId, notifications.notifierId)
                      )
                    )
                )
              )
            )
          )
        )
    )
  );
}

function displayable(db: Database): SQL | undefined {
  const shownMaps = db
    .select({ id: maps.id })
    .from(maps)
    .where(and(ne(maps.status, 'deleted'), visible(maps.id, 'Map')));
  const shownPins = db
    .select({ id: pins.id })
    .from(pins)
    .where(
      and(
        ne(pins.status, 'deleted'),
        visible(pins.id, 'Pin'),
        inArray(pins.mapId, shownMaps)
      )
    );
  const shownNotes = db
    .select({ id: notes.id })
    .from(notes)
    .where(
      and(
        ne(notes.status, 'deleted'),
        visible(notes.id, 'Note'),
        inArray(notes.pinId, shownPins)
      )
    );
  const shownChapters = db
    .select({ id: chapters.id })
    .from(chapters)
    .where(
      and(
        ne(chapters.status, 'deleted'),
        visible(chapters.id, 'Chapter'),
        or(isNull(chapters.mapId), inArray(chapters.mapId, shownMaps))
      )
    );
  const notifiableIn = (type: string, ids: SQLWrapper) =>
    and(
      eq(notifications.notifiableType, type),
      inArray(notifications.notifiableId, ids)
    );
  const commentOn = (type: string, ids: SQLWrapper) =>
    and(
      eq(comments.commentableType, type),
      inArray(comments.commentableId, ids)
    );

  const shownContent = or(
    notifiableIn('Note', shownNotes),
    notifiableIn('Map', shownMaps),
    notifiableIn('Chapter', shownChapters),
    notifiableIn(
      'Comment',
      db
        .select({ id: comments.id })
        .from(comments)
        .where(
          and(
            ne(comments.status, 'deleted'),
            visible(comments.id, 'Comment'),
            or(
              commentOn('Note', shownNotes),
              commentOn('Chapter', shownChapters)
            )
          )
        )
    )
  );

  return or(
    removedNoteNotice(db, shownMaps),
    and(ne(notifications.key, 'note_deleted'), shownContent)
  );
}

function stillTrue(db: Database): SQL | undefined {
  return and(
    or(
      ne(notifications.key, 'published'),
      inArray(
        notifications.notifiableId,
        db
          .select({ id: chapters.id })
          .from(chapters)
          .where(eq(chapters.status, 'published'))
      )
    ),
    or(
      ne(notifications.key, 'liked'),
      exists(
        db
          .select({ id: votes.id })
          .from(votes)
          .where(
            and(
              eq(votes.votableType, notifications.notifiableType),
              eq(votes.votableId, notifications.notifiableId),
              eq(votes.voterType, notifications.notifierType),
              eq(votes.voterId, notifications.notifierId)
            )
          )
      )
    ),
    or(
      ne(notifications.key, 'comment'),
      eq(notifications.notifiableType, 'Comment'),
      exists(
        db
          .select({ id: comments.id })
          .from(comments)
          .where(
            and(
              eq(comments.commentableType, notifications.notifiableType),
              eq(comments.commentableId, notifications.notifiableId),
              eq(comments.userId, notifications.notifierId),
              ne(comments.status, 'deleted'),
              visible(comments.id, 'Comment')
            )
          )
      )
    )
  );
}

export function stillShown(db: Database): SQL | undefined {
  return and(displayable(db), stillTrue(db));
}

function received(db: Database, viewer: Viewer): SQL | undefined {
  return and(
    eq(notifications.recipientType, 'User'),
    eq(notifications.recipientId, viewer.id),
    inArray(notifications.key, [...KEYS]),
    inArray(notifications.notifierId, db.select({ id: users.id }).from(users)),
    shownTo(viewer, notifications.notifierId),
    stillShown(db)
  );
}

function firstImageUrl(subquery: SQLWrapper) {
  return sql<string | null>`(${subquery})`.as('image_url');
}

type NotifiableLink = { type: string; id: number };

function pathTo(type: string, id: number): string {
  switch (type) {
    case 'Pin':
      return `/pins/${id}`;
    case 'Map':
      return `/maps/${id}`;
    case 'Chapter':
      return `/chapters/${id}`;
    default:
      return '';
  }
}

export function clickAction(
  key: string,
  notifiable: NotifiableLink,
  linked: NotifiableLink | null
): string {
  switch (key) {
    case 'coauthor_invited':
      return '/coauthorship_invitations';
    case 'liked':
    case 'note_deleted':
      return linked ? pathTo(linked.type, linked.id) : '';
    default:
      return pathTo(notifiable.type, notifiable.id);
  }
}

export async function notificationGroups(
  db: Database,
  viewer: Viewer,
  { cursor, unread }: { cursor: number | null; unread: boolean }
): Promise<ApiCursorPage<NotificationGroup>> {
  const summaries: Summary[] = await db
    .select({
      key: notifications.key,
      notifiableType: notifications.notifiableType,
      notifiableId: notifications.notifiableId,
      latestId: max(notifications.id).as('latest_id'),
      read: sql<number | null>`min(${notifications.read})`.as('read')
    })
    .from(notifications)
    .where(received(db, viewer))
    .groupBy(
      notifications.key,
      notifications.notifiableType,
      notifications.notifiableId
    )
    .having(
      and(
        cursor === null ? undefined : lt(max(notifications.id), cursor),
        unread ? sql`min(${notifications.read}) = 0` : undefined
      )
    )
    .orderBy(desc(max(notifications.id)))
    .limit(PER_PAGE);
  const nextCursor =
    summaries.length === PER_PAGE ? String(summaries.at(-1)?.latestId) : null;

  if (summaries.length === 0) {
    return { data: [], next_cursor: nextCursor };
  }

  const latestByNotifier = await db
    .select({
      key: notifications.key,
      notifiableType: notifications.notifiableType,
      notifiableId: notifications.notifiableId,
      notifierId: notifications.notifierId,
      latestId: max(notifications.id).as('latest_id')
    })
    .from(notifications)
    .where(
      and(
        received(db, viewer),
        sql`(${notifications.key}, ${notifications.notifiableType}, ${notifications.notifiableId}) IN (SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(${JSON.stringify(summaries.map((summary) => [summary.key, summary.notifiableType, summary.notifiableId]))}))`
      )
    )
    .groupBy(
      notifications.key,
      notifications.notifiableType,
      notifications.notifiableId,
      notifications.notifierId
    );
  const notifiersByGroup = Map.groupBy(latestByNotifier, groupKey);
  const latestIds = new Map(
    [...notifiersByGroup].map(([key, rows]) => [
      key,
      uniqueIds(rows.map((row) => row.latestId))
        .sort((left, right) => right - left)
        .slice(0, NOTIFIERS_LIMIT)
    ])
  );
  const [records, notifiers, ...notifiableRows] = await db.batch([
    db
      .select()
      .from(notifications)
      .where(inIds(notifications.id, [...latestIds.values()].flat())),
    usersQuery(db, uniqueIds(latestByNotifier.map((row) => row.notifierId))),
    ...notifiableQueries(
      db,
      summaries.map((summary) => ({
        type: summary.notifiableType,
        id: summary.notifiableId
      }))
    )
  ]);

  const recordsById = new Map(records.map((record) => [record.id, record]));
  const notifiersById = new Map(notifiers.map((user) => [user.id, user]));
  const notifiableOf = notifiableResolver(notifiableRows);

  const data = summaries.flatMap((summary): NotificationGroup[] => {
    const ids = latestIds.get(groupKey(summary)) ?? [];
    const notification = recordsById.get(ids[0] ?? 0);
    const notifier =
      notification?.notifierId == null
        ? undefined
        : notifiersById.get(notification.notifierId);
    const rendered =
      notification && notifier
        ? renderNotification(notification, notifier, notifiableOf)
        : null;

    if (!rendered) {
      return [];
    }

    const notifierSummaries = ids.flatMap((notificationId): UserSummary[] => {
      const notifierId = recordsById.get(notificationId)?.notifierId;
      const user =
        notifierId == null ? undefined : notifiersById.get(notifierId);

      return user ? [userSummary(user)] : [];
    });

    return [
      {
        ...rendered,
        read: summary.read === 1,
        notifiers: notifierSummaries,
        notifiers_count: notifiersByGroup.get(groupKey(summary))?.length ?? 0
      }
    ];
  });

  return { data, next_cursor: nextCursor };
}

export function recordNotification(
  db: Database,
  {
    key,
    notifiable,
    notifierId,
    recipientId,
    now,
    condition
  }: {
    key: NotificationKey;
    notifiable: { type: ContentType; id: number };
    notifierId: number;
    recipientId: number;
    now: string;
    condition?: SQL;
  }
) {
  return db
    .insert(notifications)
    .select(
      db
        .select({
          id: generatedId(),
          createdAt: selected(now, 'created_at'),
          key: selected(key, 'key'),
          notifiableId: selected(notifiable.id, 'notifiable_id'),
          notifiableType: selected(notifiable.type, 'notifiable_type'),
          notifierId: selected(notifierId, 'notifier_id'),
          notifierType: selected('User', 'notifier_type'),
          read: selected(false, 'read'),
          recipientId: users.id,
          recipientType: selected('User', 'recipient_type'),
          updatedAt: selected(now, 'updated_at')
        })
        .from(users)
        .where(
          and(
            eq(users.id, recipientId),
            ne(users.id, notifierId),
            noBlockBetween(db, users.id, notifierId),
            condition
          )
        )
    )
    .returning({ id: notifications.id });
}

export function recordNoteDeletions(
  db: Database,
  {
    removed,
    notifierId,
    now
  }: { removed: SQL | undefined; notifierId: number; now: string }
) {
  return db.insert(notifications).select(
    db
      .select({
        id: generatedId(),
        createdAt: selected(now, 'created_at'),
        key: selected('note_deleted', 'key'),
        notifiableId: notes.id,
        notifiableType: selected('Note', 'notifiable_type'),
        notifierId: selected(notifierId, 'notifier_id'),
        notifierType: selected('User', 'notifier_type'),
        read: selected(false, 'read'),
        recipientId: notes.userId,
        recipientType: selected('User', 'recipient_type'),
        updatedAt: selected(now, 'updated_at')
      })
      .from(notes)
      .where(
        and(
          removed,
          visibleNote(),
          ne(notes.userId, notifierId),
          noBlockBetween(db, notes.userId, notifierId),
          notExists(
            db
              .select({ id: notifications.id })
              .from(notifications)
              .where(
                and(
                  eq(notifications.key, 'note_deleted'),
                  eq(notifications.notifiableType, 'Note'),
                  eq(notifications.notifiableId, notes.id),
                  eq(notifications.notifierType, 'User'),
                  eq(notifications.notifierId, notifierId),
                  eq(notifications.recipientType, 'User'),
                  eq(notifications.recipientId, notes.userId)
                )
              )
          )
        )
      )
  );
}

export function notNotifiedYet(
  db: Database,
  {
    key,
    notifiable,
    notifierId,
    recipientId
  }: {
    key: NotificationKey;
    notifiable: { type: ContentType; id: number };
    notifierId?: number;
    recipientId?: number;
  }
): SQL {
  return notExists(
    db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.key, key),
          eq(notifications.notifiableType, notifiable.type),
          eq(notifications.notifiableId, notifiable.id),
          notifierId === undefined
            ? undefined
            : and(
                eq(notifications.notifierType, 'User'),
                eq(notifications.notifierId, notifierId)
              ),
          recipientId === undefined
            ? undefined
            : and(
                eq(notifications.recipientType, 'User'),
                eq(notifications.recipientId, recipientId)
              )
        )
      )
  );
}

type NotifiableRef = { type: string | null; id: number | null };

function notifiableQueries(db: Database, refs: readonly NotifiableRef[]) {
  const idsOf = (type: string) =>
    uniqueIds(refs.filter((ref) => ref.type === type).map((ref) => ref.id));
  const commentIds = idsOf('Comment');
  const commentable = (type: string, column: SQLWrapper) =>
    inArray(
      column,
      db
        .select({ id: comments.commentableId })
        .from(comments)
        .where(
          and(
            eq(comments.commentableType, type),
            inIds(comments.id, commentIds)
          )
        )
    );

  return [
    db
      .select({
        id: notes.id,
        pinId: notes.pinId,
        mapId: pins.mapId,
        status: notes.status,
        imageUrl: firstImageUrl(
          db
            .select({ url: images.url })
            .from(noteRevisionImages)
            .innerJoin(images, eq(images.id, noteRevisionImages.imageId))
            .where(
              eq(noteRevisionImages.noteRevisionId, notes.currentRevisionId)
            )
            .orderBy(asc(images.id))
            .limit(1)
        )
      })
      .from(notes)
      .innerJoin(pins, eq(pins.id, notes.pinId))
      .where(or(inIds(notes.id, idsOf('Note')), commentable('Note', notes.id))),
    db
      .select({
        id: maps.id,
        status: maps.status,
        imageUrl: firstImageUrl(
          db
            .select({ url: images.url })
            .from(mapRevisionImages)
            .innerJoin(images, eq(images.id, mapRevisionImages.imageId))
            .where(eq(mapRevisionImages.mapRevisionId, maps.currentRevisionId))
            .orderBy(asc(images.id))
            .limit(1)
        )
      })
      .from(maps)
      .where(inIds(maps.id, idsOf('Map'))),
    db
      .select({
        id: chapters.id,
        status: chapters.status,
        imageUrl: firstImageUrl(
          db
            .select({ url: images.url })
            .from(chapterRevisionImages)
            .innerJoin(images, eq(images.id, chapterRevisionImages.imageId))
            .where(
              eq(
                chapterRevisionImages.chapterRevisionId,
                chapters.currentRevisionId
              )
            )
            .orderBy(asc(images.id))
            .limit(1)
        )
      })
      .from(chapters)
      .where(
        or(
          inIds(chapters.id, idsOf('Chapter')),
          commentable('Chapter', chapters.id)
        )
      ),
    db
      .select({
        id: comments.id,
        status: comments.status,
        commentableType: comments.commentableType,
        commentableId: comments.commentableId
      })
      .from(comments)
      .where(inIds(comments.id, commentIds))
      .orderBy(asc(comments.id))
  ] as const;
}

type ContentRow = Notifiable & { id: number };

type CommentRef = {
  id: number;
  status: string;
  commentableType: string;
  commentableId: number;
};

type NotifiableRows = readonly [
  (ContentRow & { pinId: number; mapId: number })[],
  ContentRow[],
  ContentRow[],
  CommentRef[]
];

type Shown = {
  imageUrl: string | null;
  subject: NotifiableLink;
  linked: NotifiableLink;
};

type Content = Notifiable & {
  shownAs: NotifiableLink;
  container: NotifiableLink;
};

function notifiableResolver([
  noteRows,
  mapRows,
  chapterRows,
  commentRows
]: NotifiableRows) {
  const shownAsItself =
    (type: string) =>
    (row: ContentRow): [string, Content] => [
      `${type}:${row.id}`,
      { ...row, shownAs: { type, id: row.id }, container: { type, id: row.id } }
    ];
  const contents = new Map<string, Content>([
    ...noteRows.map((row): [string, Content] => [
      `Note:${row.id}`,
      {
        ...row,
        shownAs: { type: 'Pin', id: row.pinId },
        container: { type: 'Map', id: row.mapId }
      }
    ]),
    ...mapRows.map(shownAsItself('Map')),
    ...chapterRows.map(shownAsItself('Chapter'))
  ]);
  const commentsById = new Map(commentRows.map((row) => [row.id, row]));
  const present = (content: Content | undefined): content is Content =>
    content !== undefined && content.status !== 'deleted';

  return (key: string, type: string, id: number): Shown | null => {
    if (key === 'note_deleted') {
      const content = contents.get(`${type}:${id}`);

      return content
        ? {
            imageUrl: content.imageUrl,
            subject: content.shownAs,
            linked: content.container
          }
        : null;
    }

    if (type !== 'Comment') {
      const content = contents.get(`${type}:${id}`);

      return present(content)
        ? {
            imageUrl: content.imageUrl,
            subject: content.shownAs,
            linked: content.shownAs
          }
        : null;
    }

    const comment = commentsById.get(id);
    const parent = comment
      ? contents.get(`${comment.commentableType}:${comment.commentableId}`)
      : undefined;

    if (!comment || comment.status === 'deleted' || !present(parent)) {
      return null;
    }

    return {
      imageUrl: parent.imageUrl,
      subject: { type, id },
      linked: parent.shownAs
    };
  };
}

function renderNotification(
  notification: typeof notifications.$inferSelect,
  notifier: UserRow,
  notifiableOf: ReturnType<typeof notifiableResolver>
): Notification | null {
  const { notifiableType: type, notifiableId: id } = notification;

  if (type === null || id === null) {
    return null;
  }

  const shown = notification.key
    ? notifiableOf(notification.key, type, id)
    : null;

  if (!shown) {
    return null;
  }

  const key = notification.key as NotificationKey;

  return {
    id: notification.id,
    key,
    click_action: clickAction(key, shown.subject, shown.linked),
    notifiable: {
      id: shown.subject.id,
      type: shown.subject.type.toLowerCase() as NotifiableType,
      ...primaryImage(shown.imageUrl ?? undefined)
    },
    notifier: userSummary(notifier),
    read: notification.read === true,
    created_at: notification.createdAt,
    updated_at: notification.updatedAt
  };
}

export async function readNotification(
  db: Database,
  viewer: Viewer,
  id: number
): Promise<Notification> {
  const notification = first(
    await db
      .select()
      .from(notifications)
      .where(and(received(db, viewer), eq(notifications.id, id)))
  );
  const [notifiers, ...notifiableRows] = await db.batch([
    usersQuery(db, uniqueIds([notification.notifierId])),
    ...notifiableQueries(db, [
      { type: notification.notifiableType, id: notification.notifiableId }
    ])
  ]);
  const [notifier] = notifiers;
  const { notifiableType, notifiableId } = notification;

  if (!notifier || notifiableType === null || notifiableId === null) {
    throw new ApiError('NotFound');
  }

  const rendered = renderNotification(
    notification,
    notifier,
    notifiableResolver(notifiableRows)
  );

  if (!rendered) {
    throw new ApiError('NotFound');
  }

  const updated = await db
    .update(notifications)
    .set({ read: true, updatedAt: currentTimestamp() })
    .where(
      and(
        received(db, viewer),
        eq(notifications.key, rendered.key),
        eq(notifications.notifiableType, notifiableType),
        eq(notifications.notifiableId, notifiableId),
        lte(notifications.id, notification.id),
        or(eq(notifications.read, false), isNull(notifications.read))
      )
    )
    .returning({ id: notifications.id, updatedAt: notifications.updatedAt });
  const read = updated.find((row) => row.id === notification.id);

  return {
    ...rendered,
    read: true,
    updated_at: read?.updatedAt ?? rendered.updated_at
  };
}

export function notificationsOnDeletion(
  db: Database,
  type: ContentType,
  notifiableIds: SQLWrapper
) {
  return db
    .delete(notifications)
    .where(
      and(
        eq(notifications.notifiableType, type),
        inArray(notifications.notifiableId, notifiableIds)
      )
    );
}

export function notificationsOfUserDeletion(db: Database, userId: number) {
  return db
    .delete(notifications)
    .where(
      or(
        and(
          eq(notifications.recipientType, 'User'),
          eq(notifications.recipientId, userId)
        ),
        and(
          eq(notifications.notifierType, 'User'),
          eq(notifications.notifierId, userId)
        )
      )
    );
}
