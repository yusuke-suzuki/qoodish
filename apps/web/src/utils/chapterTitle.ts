type Dictionary = { [key: string]: string };

type TitledChapter = { title: string | null };

export function chapterTitle(
  dictionary: Dictionary,
  chapter: TitledChapter
): string {
  return `${chapter.title || dictionary['untitled chapter']} | Qoodish`;
}
