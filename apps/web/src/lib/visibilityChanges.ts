import type {
  ModeratableParent,
  ModeratableType,
  ReportDetail
} from '@qoodish/api-contract';
import {
  CHAPTERS_TAG,
  CONTENT_TAG,
  chapterTag,
  MAPS_TAG,
  mapTag,
  PINS_TAG,
  pinTag,
  userTag
} from './cacheTags.ts';

export type VisibilityChange = Pick<
  ReportDetail,
  | 'moderatable_type'
  | 'moderatable_id'
  | 'moderatable_parent'
  | 'target_author_id'
  | 'target_map_id'
>;

const TYPES: readonly ModeratableType[] = [
  'Pin',
  'Note',
  'Comment',
  'Map',
  'Chapter',
  'Journal',
  'User'
];

const PARENT_TYPES: readonly ModeratableParent['type'][] = [
  'Pin',
  'Chapter',
  'User'
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isIdOrNull(value: unknown): value is number | null {
  return value === null || isId(value);
}

function parseParent(value: unknown): ModeratableParent | null | undefined {
  if (value === null) {
    return null;
  }

  if (!isRecord(value) || !isId(value.id)) {
    return undefined;
  }

  const type = PARENT_TYPES.find((candidate) => candidate === value.type);

  return type && { type, id: value.id };
}

export function parseVisibilityChange(
  body: unknown
): VisibilityChange | undefined {
  if (!isRecord(body)) {
    return undefined;
  }

  const type = TYPES.find((candidate) => candidate === body.moderatable_type);
  const parent = parseParent(body.moderatable_parent);
  const {
    moderatable_id: id,
    target_author_id: authorId,
    target_map_id: mapId
  } = body;

  if (
    type === undefined ||
    parent === undefined ||
    !isId(id) ||
    !isIdOrNull(authorId) ||
    !isIdOrNull(mapId)
  ) {
    return undefined;
  }

  return {
    moderatable_type: type,
    moderatable_id: id,
    moderatable_parent: parent,
    target_author_id: authorId,
    target_map_id: mapId
  };
}

function contentTags({
  moderatable_type: type,
  moderatable_id: id,
  moderatable_parent: parent,
  target_author_id: authorId,
  target_map_id: mapId
}: VisibilityChange): string[] {
  const author = authorId === null ? [] : [userTag(authorId)];
  const map = mapId === null ? [] : [mapTag(mapId)];

  switch (type) {
    case 'Pin':
      return [pinTag(id), PINS_TAG, ...map, ...author];
    case 'Note':
      return parent?.type === 'Pin'
        ? [pinTag(parent.id), PINS_TAG, ...map, ...author]
        : [];
    case 'Map':
      return [mapTag(id), MAPS_TAG, PINS_TAG, CHAPTERS_TAG, ...author];
    case 'Chapter':
      return [chapterTag(id), CHAPTERS_TAG, ...map, ...author];
    case 'Comment':
      switch (parent?.type) {
        case 'Pin':
          return [pinTag(parent.id)];
        case 'Chapter':
          return [chapterTag(parent.id)];
        default:
          return [];
      }
    case 'Journal':
    case 'User':
      return [];
  }
}

export function expiredTags(change: VisibilityChange): string[] {
  return [...contentTags(change), CONTENT_TAG];
}

const VISIBILITY_CHANGES_URL = 'https://web.internal/api/visibility-changes';
const DISPATCH_HEADER = 'x-qoodish-dispatch';

let dispatchToken: string | undefined;

export function visibilityChangeRequest(body: unknown): Request {
  dispatchToken ??= crypto.randomUUID();

  return new Request(VISIBILITY_CHANGES_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [DISPATCH_HEADER]: dispatchToken
    },
    body: JSON.stringify(body)
  });
}

export function isDispatched(request: Request): boolean {
  return (
    dispatchToken !== undefined &&
    request.headers.get(DISPATCH_HEADER) === dispatchToken
  );
}
