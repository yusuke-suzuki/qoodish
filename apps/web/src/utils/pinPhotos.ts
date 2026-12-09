import type { Image } from '../../types/index.ts';

type PinWithNotes = { notes: readonly { images: readonly Image[] }[] };

export function pinPhotos(pin: PinWithNotes): Image[] {
  return pin.notes.flatMap((note) => note.images);
}
