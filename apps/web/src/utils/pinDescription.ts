import { countLabel } from './countLabel.ts';
import { getDictionary } from './getDictionary.ts';
import { toLocale } from './locales.ts';

type DescribedPin = {
  name: string;
  map: { name: string };
  notes: readonly unknown[];
};

export function pinDescription(pin: DescribedPin, lang: string): string {
  const dictionary = getDictionary(lang);
  const notes = countLabel(
    toLocale(lang),
    dictionary,
    'notes count',
    pin.notes.length
  );

  const values = { name: pin.name, map: pin.map.name, notes };

  return dictionary['pin meta description'].replace(
    /\{(name|map|notes)\}/g,
    (_, key: keyof typeof values) => values[key]
  );
}
