import type { Chapter } from '../lib/chapters.ts';

const KEY_PREFIX = 'qoodish.chapterDraft.v1';

export type ChapterEdits = Pick<Chapter, 'title' | 'content' | 'map_features'>;

export type ChapterDraft = ChapterEdits & { keptAt: string };

function storageKey({ id, author }: Pick<Chapter, 'id' | 'author'>): string {
  return `${KEY_PREFIX}:${author.id}:${id}`;
}

export function keepChapterDraft(chapter: Chapter): void {
  const { title, content, map_features, updated_at: keptAt } = chapter;
  const draft: ChapterDraft = { title, content, map_features, keptAt };

  try {
    window.localStorage.setItem(storageKey(chapter), JSON.stringify(draft));
  } catch (_error) {
    forgetChapterDraft(chapter);
  }
}

export function loadChapterDraft(
  chapter: Pick<Chapter, 'id' | 'author'>
): ChapterDraft | null {
  try {
    const raw = window.localStorage.getItem(storageKey(chapter));

    return raw ? (JSON.parse(raw) as ChapterDraft) : null;
  } catch (_error) {
    return null;
  }
}

export function forgetChapterDraft(
  chapter: Pick<Chapter, 'id' | 'author'>
): void {
  try {
    window.localStorage.removeItem(storageKey(chapter));
  } catch (_error) {}
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([a], [b]) => a.localeCompare(b))
        )
      : item
  );
}

export function sameEdits(a: ChapterEdits, b: ChapterEdits): boolean {
  return (
    a.title === b.title &&
    canonicalJson(a.content) === canonicalJson(b.content) &&
    canonicalJson(a.map_features) === canonicalJson(b.map_features)
  );
}
