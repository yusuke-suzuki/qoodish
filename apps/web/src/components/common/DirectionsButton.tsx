import { Directions } from '@mui/icons-material';
import type { Pin } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import { directionsUrl } from '../../utils/directionsUrl.ts';
import ActionButton from './ActionButton.tsx';

type Props = {
  pin: Pick<Pin, 'latitude' | 'longitude' | 'google_place_id'>;
};

export default function DirectionsButton({ pin }: Props) {
  const dictionary = useDictionary();

  return (
    <ActionButton
      icon={<Directions />}
      label={dictionary.directions}
      externalHref={directionsUrl(
        { lat: pin.latitude, lng: pin.longitude },
        pin.google_place_id
      )}
    />
  );
}
