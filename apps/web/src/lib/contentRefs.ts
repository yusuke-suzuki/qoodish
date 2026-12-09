import type { ContentRef } from '../../types/index.ts';
import { chapterTag, pinTag } from './cacheTags.ts';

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
