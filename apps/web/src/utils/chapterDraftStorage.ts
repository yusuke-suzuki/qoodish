import type { Chapter } from '../lib/chapters.ts';

const KEY_PREFIX = 'qoodish.chapterDraft.v1';

type ChapterEdits = Pick<Chapter, 'title' | 'content' | 'map_features'>;

type ServerEdits = {
  saved: ChapterEdits;
  unanswered: ChapterEdits | null;
};

type ChapterDraft = ServerEdits & { edits: ChapterEdits; keptAt: string };

type StoredChapter = Pick<Chapter, 'id' | 'author'>;

function storageKey({ id, author }: StoredChapter): string {
  return `${KEY_PREFIX}:${author.id}:${id}`;
}

function editsOf({ title, content, map_features }: ChapterEdits): ChapterEdits {
  return { title, content, map_features };
}

function sameEdits(a: ChapterEdits, b: ChapterEdits): boolean {
  return JSON.stringify(editsOf(a)) === JSON.stringify(editsOf(b));
}

export function isEditedElsewhere(
  chapter: ChapterEdits,
  { saved, unanswered }: ServerEdits
): boolean {
  return !(
    sameEdits(chapter, saved) ||
    (unanswered && sameEdits(chapter, unanswered))
  );
}

export function keepChapterDraft(
  chapter: Chapter,
  { saved, unanswered }: ServerEdits
): void {
  const draft: ChapterDraft = {
    edits: editsOf(chapter),
    keptAt: chapter.updated_at,
    saved: editsOf(saved),
    unanswered: unanswered && editsOf(unanswered)
  };

  try {
    window.localStorage.setItem(storageKey(chapter), JSON.stringify(draft));
  } catch (_error) {
    forgetChapterDraft(chapter);
  }
}

export function loadChapterDraft(chapter: StoredChapter): ChapterDraft | null {
  try {
    const raw = window.localStorage.getItem(storageKey(chapter));

    return raw ? (JSON.parse(raw) as ChapterDraft) : null;
  } catch (_error) {
    return null;
  }
}

export function forgetChapterDraft(chapter: StoredChapter): void {
  try {
    window.localStorage.removeItem(storageKey(chapter));
  } catch (_error) {}
}
