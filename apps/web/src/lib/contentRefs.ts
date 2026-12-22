import type { Comment, GuestComment } from '@qoodish/api-contract';
import { chapterTag, pinTag } from './cacheTags.ts';

export type ContentRef =
  { type: 'chapter'; id: number } | { type: 'note'; id: number; pinId: number };

export type CommentItem = GuestComment &
  Partial<Pick<Comment, 'liked' | 'deletable'>>;

function apiPath(subject: ContentRef): string {
  switch (subject.type) {
    case 'note':
      return `/pins/${subject.pinId}/notes/${subject.id}`;
    case 'chapter':
      return `/chapters/${subject.id}`;
  }
}

export function commentsPath(subject: ContentRef): string {
  return `${apiPath(subject)}/comments`;
}

export function cacheTagFor(subject: ContentRef): string {
  switch (subject.type) {
    case 'note':
      return pinTag(subject.pinId);
    case 'chapter':
      return chapterTag(subject.id);
  }
}
