type PinWithNotes<Author> = { notes: readonly { author: Author }[] };

export function noteWriters<Author extends { id: number }>(
  pin: PinWithNotes<Author>
): Author[] {
  return [
    ...new Map(pin.notes.map(({ author }) => [author.id, author])).values()
  ];
}
