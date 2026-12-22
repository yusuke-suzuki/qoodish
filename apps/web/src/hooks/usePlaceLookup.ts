import { importLibrary } from '@googlemaps/js-api-loader';
import { useParams } from 'next/navigation';
import { toLocale } from '../utils/locales.ts';

// displayName bills the lookup as Place Details Pro, but a clicked place has
// no prediction to take the name from, as a searched one does.
const PLACE_FIELDS = ['displayName', 'location', 'formattedAddress'];

export function usePlaceLookup() {
  const { lang } = useParams<{ lang: string }>();
  const language = toLocale(lang);

  return async (placeId: string) => {
    const { Place } = await importLibrary('places');

    const place = new Place({ id: placeId, requestedLanguage: language });

    await place.fetchFields({ fields: PLACE_FIELDS });

    return place;
  };
}
