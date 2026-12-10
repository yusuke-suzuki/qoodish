import { revalidateTag } from 'next/cache';
import { after } from 'next/server';

// Guest pages are served from cache for minutes; a write has to discard what
// it changed or the author watches the old version keep serving.
// The response store rewrites every entry of a tag one by one, which takes
// seconds per tag, so it runs after the response instead of holding up the
// Server Action that wrote.
type Falsy = false | 0 | '' | null | undefined;

export function revalidateTags(tags: (string | Falsy)[]): void {
  after(() => {
    for (const tag of tags) {
      if (tag) {
        revalidateTag(tag, 'max');
      }
    }
  });
}
