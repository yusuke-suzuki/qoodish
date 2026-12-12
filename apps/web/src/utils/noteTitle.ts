type Dictionary = { [key: string]: string };

export function noteTitle(
  dictionary: Dictionary,
  placeName: string,
  authorName: string
): string {
  const values = { place: placeName, name: authorName };

  return (dictionary['note title'] ?? '{place}').replace(
    /\{(place|name)\}/g,
    (_, key: keyof typeof values) => values[key]
  );
}
