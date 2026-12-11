import { revalidateTag } from 'next/cache';
import { after } from 'next/server';

// Guest pages are served from cache for minutes; a write has to discard what
// it changed or the author watches the old version keep serving.
// The response store rewrites every entry of a tag one by one, which takes
// seconds per tag, so it runs after the response instead of holding up the
// Server Action that wrote.
type Falsy = false | 0 | '' | null | undefined;

function forEachTag(tags: (string | Falsy)[], run: (tag: string) => void) {
  after(() => {
    for (const tag of tags) {
      if (tag) {
        run(tag);
      }
    }
  });
}

// For writes that add content or only move a count: guests keep the cached
// page while it is rebuilt.
export function revalidateTags(tags: (string | Falsy)[]): void {
  forEachTag(tags, (tag) => revalidateTag(tag, 'max'));
}

// For writes that edit or remove content: the store drops the cached page
// instead of serving it while it is rebuilt.
export function expireTags(tags: (string | Falsy)[]): void {
  forEachTag(tags, (tag) => revalidateTag(tag, { expire: 0 }));
}

// For a route handler that must fail when the store does: vinext awaits these
// before it answers, while after() runs them once the response has gone.
export function expireTagsBeforeResponding(tags: string[]): void {
  for (const tag of tags) {
    revalidateTag(tag, { expire: 0 });
  }
}
