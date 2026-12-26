import { importLibrary } from '@googlemaps/js-api-loader';
import { useParams } from 'next/navigation';
import { toLocale } from '../utils/locales.ts';

// Requesting displayName bills the lookup as Place Details Pro.
const PLACE_FIELDS = ['displayName', 'location', 'formattedAddress'];

export function usePlaceLookup() {
  const { lang } = useParams<{ lang: string }>();
  const language = toLocale(lang);

  return async (placeId: string) => {
    const { Place } = await importLibrary('places');
    // biome-ignore lint: diagnostics
    ((window as any).__diag ??= []).push(['library', performance.now()]);

    const place = new Place({ id: placeId, requestedLanguage: language });

    await place.fetchFields({ fields: PLACE_FIELDS });

    return place;
  };
}
