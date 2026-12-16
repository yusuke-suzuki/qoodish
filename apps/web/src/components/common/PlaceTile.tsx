'use client';

import { PhotoLibrary } from '@mui/icons-material';
import { Box, ButtonBase, type SvgIconProps, Typography } from '@mui/material';
import type { ComponentType } from 'react';
import type { ImageVariants } from '../../../types/index.ts';
import {
  responsiveImage,
  TILE_GRID_SIZES
} from '../../utils/responsiveImage.ts';
import Link from './Link.tsx';
import MediaPlaceholder from './MediaPlaceholder.tsx';

type Props = {
  href: string;
  images: ImageVariants[];
  placeholderIcon: ComponentType<SvgIconProps>;
  name: string;
  authorName?: string;
  mapName: string;
};

export default function PlaceTile({
  href,
  images,
  placeholderIcon,
  name,
  authorName,
  mapName
}: Props) {
  const [image] = images;

  return (
    <ButtonBase
      component={Link}
      href={href}
      sx={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        borderRadius: 1
      }}
    >
      <Box
        sx={{
          position: 'relative',
          aspectRatio: '1 / 1',
          overflow: 'hidden',
          borderRadius: 1,
          bgcolor: 'action.hover'
        }}
      >
        {image ? (
          <Box
            component="img"
            {...responsiveImage(image, TILE_GRID_SIZES)}
            alt=""
            loading="lazy"
            sx={{
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'cover'
            }}
          />
        ) : (
          <MediaPlaceholder
            icon={placeholderIcon}
            sx={{ aspectRatio: 'auto', height: '100%', bgcolor: 'transparent' }}
          />
        )}

        {images.length > 1 && (
          <PhotoLibrary
            htmlColor="white"
            fontSize="small"
            sx={{ position: 'absolute', top: 8, right: 8 }}
          />
        )}
      </Box>

      <Typography variant="subtitle2" component="h3" noWrap sx={{ mt: 1 }}>
        {name}
      </Typography>

      {authorName && (
        <Typography
          variant="caption"
          noWrap
          sx={{
            color: 'text.secondary',
            display: 'block'
          }}
        >
          {authorName}
        </Typography>
      )}

      <Typography
        variant="caption"
        noWrap
        sx={{
          color: 'text.secondary',
          display: 'block'
        }}
      >
        {mapName}
      </Typography>
    </ButtonBase>
  );
}
