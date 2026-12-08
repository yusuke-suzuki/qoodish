'use client';

import { Grid, Skeleton } from '@mui/material';
import type { Key, ReactNode } from 'react';

type Props<T> = {
  items: T[];
  itemKey: (item: T) => Key;
  renderItem: (item: T) => ReactNode;
  loading?: boolean;
};

const loadingTileKeys = [
  'loading-1',
  'loading-2',
  'loading-3',
  'loading-4',
  'loading-5',
  'loading-6'
];

const SIZE = { xs: 6, sm: 4, md: 3 };

export default function TileGrid<T>({
  items,
  itemKey,
  renderItem,
  loading
}: Props<T>) {
  return (
    <Grid container spacing={2} aria-busy={loading}>
      {items.map((item) => (
        <Grid key={itemKey(item)} size={SIZE}>
          {renderItem(item)}
        </Grid>
      ))}

      {loading &&
        loadingTileKeys.map((key) => (
          <Grid key={key} size={SIZE}>
            {/* Skeleton keeps a 1.2em height unless it is cleared, which
                would override the aspect ratio. */}
            <Skeleton
              variant="rounded"
              sx={{ height: 'auto', aspectRatio: '1 / 1' }}
            />
          </Grid>
        ))}
    </Grid>
  );
}
