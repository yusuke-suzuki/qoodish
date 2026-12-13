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

type TitledNote = {
  author: { name: string };
  pin: { name: string; map: { name: string } };
};

export function notePageTitle(
  dictionary: Dictionary,
  note: TitledNote
): string {
  return `${noteTitle(dictionary, note.pin.name, note.author.name)} - ${note.pin.map.name} | Qoodish`;
}
