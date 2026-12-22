import type { Image } from '@qoodish/api-contract';

type PinWithNotes = { notes: readonly { images: readonly Image[] }[] };

export function pinPhotos(pin: PinWithNotes): Image[] {
  return pin.notes.flatMap((note) => note.images);
}
