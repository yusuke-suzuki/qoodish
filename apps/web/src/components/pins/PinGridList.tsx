'use client';

import type { Pin } from '../../../types/index.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import PlaceTile from '../common/PlaceTile.tsx';
import TileGrid from '../common/TileGrid.tsx';

type Props = {
  pins: Pin[];
  loading?: boolean;
};

function PinGridList({ pins, loading }: Props) {
  const localePath = useLocalePath();

  return (
    <TileGrid
      items={pins}
      itemKey={(pin) => pin.id}
      loading={loading}
      renderItem={(pin) => (
        <PlaceTile
          href={localePath(`/maps/${pin.map.id}/pins/${pin.id}`)}
          images={pin.images}
          name={pin.name}
          mapName={pin.map.name}
        />
      )}
    />
  );
}

export default PinGridList;
