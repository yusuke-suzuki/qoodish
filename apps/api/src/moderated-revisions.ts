import type { ModeratableType } from '@qoodish/api-contract';
import { asc, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { type Database, inIds } from './db/client.ts';
import {
  chapterRevisionImages,
  chapterRevisions,
  commentRevisions,
  images,
  journalRevisions,
  mapRevisionImages,
  mapRevisions,
  noteRevisionImages,
  noteRevisions,
  pinRevisions,
  userRevisions
} from './db/schema.ts';
import { present } from './routing.ts';
import { truncate } from './text.ts';

export const MODERATABLE_TYPES = [
  'Pin',
  'Note',
  'Comment',
  'Map',
  'Chapter',
  'Journal',
  'User'
] as const satisfies readonly ModeratableType[];

export function moderatableType(type: string): ModeratableType | undefined {
  return MODERATABLE_TYPES.find((candidate) => candidate === type);
}

export type RevisionRef = {
  type: ModeratableType;
  moderatableId: number;
  revisionId: number | null;
};

export type RevisionContent = { body: string; imageUrls: string[] };

type RevisionRow = { id: number; parentId: number; body: string };

type ImageRow = { revisionId: number; url: string };

const MAX_SNAPSHOT_LENGTH = 1000;

function revisionQueries(
  db: Database,
  type: ModeratableType,
  ids: readonly number[]
) {
  switch (type) {
    case 'Pin':
      return {
        rows: db
          .select({
            id: pinRevisions.id,
            parentId: pinRevisions.pinId,
            body: pinRevisions.name
          })
          .from(pinRevisions)
          .where(inIds(pinRevisions.id, ids))
      };
    case 'Note':
      return {
        rows: db
          .select({
            id: noteRevisions.id,
            parentId: noteRevisions.noteId,
            body: noteRevisions.body
          })
          .from(noteRevisions)
          .where(inIds(noteRevisions.id, ids)),
        images: db
          .select({
            revisionId: noteRevisionImages.noteRevisionId,
            url: images.url
          })
          .from(noteRevisionImages)
          .innerJoin(images, eq(images.id, noteRevisionImages.imageId))
          .where(inIds(noteRevisionImages.noteRevisionId, ids))
          .orderBy(asc(images.id))
      };
    case 'Comment':
      return {
        rows: db
          .select({
            id: commentRevisions.id,
            parentId: commentRevisions.commentId,
            body: commentRevisions.body
          })
          .from(commentRevisions)
          .where(inIds(commentRevisions.id, ids))
      };
    case 'Map':
      return {
        rows: db
          .select({
            id: mapRevisions.id,
            parentId: mapRevisions.mapId,
            body: sql<string>`${mapRevisions.name} || char(10) || ${mapRevisions.description}`.as(
              'body'
            )
          })
          .from(mapRevisions)
          .where(inIds(mapRevisions.id, ids)),
        images: db
          .select({
            revisionId: mapRevisionImages.mapRevisionId,
            url: images.url
          })
          .from(mapRevisionImages)
          .innerJoin(images, eq(images.id, mapRevisionImages.imageId))
          .where(inIds(mapRevisionImages.mapRevisionId, ids))
          .orderBy(asc(images.id))
      };
    case 'Chapter':
      return {
        rows: db
          .select({
            id: chapterRevisions.id,
            parentId: chapterRevisions.chapterId,
            body: sql<string>`${chapterRevisions.title} || char(10) || coalesce((SELECT group_concat(value, ' ') FROM (SELECT value FROM json_tree(${chapterRevisions.content}) WHERE key = 'text' ORDER BY id)), '')`.as(
              'body'
            )
          })
          .from(chapterRevisions)
          .where(inIds(chapterRevisions.id, ids)),
        images: db
          .select({
            revisionId: chapterRevisionImages.chapterRevisionId,
            url: images.url
          })
          .from(chapterRevisionImages)
          .innerJoin(images, eq(images.id, chapterRevisionImages.imageId))
          .where(inIds(chapterRevisionImages.chapterRevisionId, ids))
          .orderBy(asc(images.id))
      };
    case 'Journal':
      return {
        rows: db
          .select({
            id: journalRevisions.id,
            parentId: journalRevisions.journalId,
            body: sql<string>`${journalRevisions.title} || char(10) || coalesce(${journalRevisions.description}, '')`.as(
              'body'
            )
          })
          .from(journalRevisions)
          .where(inIds(journalRevisions.id, ids))
      };
    case 'User':
      return {
        rows: db
          .select({
            id: userRevisions.id,
            parentId: userRevisions.userId,
            body: sql<string>`coalesce(${userRevisions.name}, '') || char(10) || coalesce(${userRevisions.biography}, '')`.as(
              'body'
            )
          })
          .from(userRevisions)
          .where(inIds(userRevisions.id, ids)),
        images: db
          .select({ revisionId: userRevisions.id, url: images.url })
          .from(userRevisions)
          .innerJoin(images, eq(images.id, userRevisions.imageId))
          .where(inIds(userRevisions.id, ids))
      };
  }
}

function key(type: ModeratableType, revisionId: number): string {
  return `${type}:${revisionId}`;
}

export async function revisionContents(
  db: Database,
  refs: readonly RevisionRef[]
): Promise<Map<string, RevisionContent>> {
  const idsByType = new Map<ModeratableType, number[]>();

  for (const { type, revisionId } of refs) {
    if (revisionId !== null) {
      idsByType.set(type, [...(idsByType.get(type) ?? []), revisionId]);
    }
  }

  const planned = [...idsByType].map(([type, ids]) => ({
    type,
    ...revisionQueries(db, type, ids)
  }));
  const [first, ...rest] = planned.flatMap((plan): BatchItem<'sqlite'>[] =>
    'images' in plan && plan.images ? [plan.rows, plan.images] : [plan.rows]
  );

  if (first === undefined) {
    return new Map();
  }

  const results = (await db.batch([first, ...rest])) as unknown as (
    | RevisionRow[]
    | ImageRow[]
  )[];
  const contents = new Map<string, RevisionContent & { parentId: number }>();
  let index = 0;

  for (const plan of planned) {
    const rows = results[index++] as RevisionRow[];
    const imageRows =
      'images' in plan && plan.images ? (results[index++] as ImageRow[]) : [];

    for (const row of rows) {
      contents.set(key(plan.type, row.id), {
        parentId: row.parentId,
        body: row.body,
        imageUrls: imageRows
          .filter((image) => image.revisionId === row.id)
          .map((image) => image.url)
      });
    }
  }

  return new Map(
    refs.flatMap(({ type, moderatableId, revisionId }) => {
      if (revisionId === null) {
        return [];
      }

      const content = contents.get(key(type, revisionId));

      return content?.parentId === moderatableId
        ? [
            [
              key(type, revisionId),
              { body: content.body, imageUrls: content.imageUrls }
            ] as const
          ]
        : [];
    })
  );
}

export function revisionContent(
  contents: ReadonlyMap<string, RevisionContent>,
  { type, revisionId }: RevisionRef
): RevisionContent | null {
  return revisionId === null
    ? null
    : (contents.get(key(type, revisionId)) ?? null);
}

export function contentSnapshot(
  content: RevisionContent | null
): string | null {
  if (content === null) {
    return null;
  }

  const lines = [
    truncate(content.body, MAX_SNAPSHOT_LENGTH),
    ...content.imageUrls
  ].filter(present);

  return lines.length > 0 ? lines.join('\n') : null;
}
