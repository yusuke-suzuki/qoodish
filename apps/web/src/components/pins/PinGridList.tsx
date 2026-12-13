'use client';

import { Place } from '@mui/icons-material';
import type { Pin } from '../../../types/index.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { pinPhotos } from '../../utils/pinPhotos.ts';
import PlaceTile from '../common/PlaceTile.tsx';
import TileGrid from '../common/TileGrid.tsx';

type Props = {
  pins: Pin[];
};

export default function PinGridList({ pins }: Props) {
  const localePath = useLocalePath();

  return (
    <TileGrid
      items={pins}
      itemKey={(pin) => pin.id}
      renderItem={(pin) => (
        <PlaceTile
          href={localePath(`/maps/${pin.map.id}/pins/${pin.id}`)}
          images={pinPhotos(pin)}
          placeholderIcon={Place}
          name={pin.name}
          mapName={pin.map.name}
        />
      )}
    />
  );
}
