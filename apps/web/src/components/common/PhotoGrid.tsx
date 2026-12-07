import { Box, ButtonBase, ImageList, ImageListItem } from '@mui/material';
import type { Image } from '../../../types/index.ts';
import { responsiveImage } from '../../utils/responsiveImage.ts';

type Props = {
  images: Image[];
  title: string;
};

function PhotoGrid({ images, title }: Props) {
  return (
    <ImageList cols={2} gap={8}>
      {images.map((image, index) => (
        <ImageListItem key={image.id} sx={{ aspectRatio: '1 / 1' }}>
          <ButtonBase
            component="a"
            href={image.url}
            target="_blank"
            rel="noreferrer"
            sx={{
              display: 'block',
              width: '100%',
              height: '100%',
              borderRadius: 1,
              overflow: 'hidden'
            }}
          >
            <Box
              component="img"
              {...responsiveImage(image, '(min-width: 1200px) 576px, 50vw')}
              // The link takes its name from this text, so one report's
              // photographs have to be told apart by it.
              alt={
                images.length > 1
                  ? `${title} (${index + 1}/${images.length})`
                  : title
              }
              loading="lazy"
              sx={{
                display: 'block',
                width: '100%',
                height: '100%',
                objectFit: 'cover'
              }}
            />
          </ButtonBase>
        </ImageListItem>
      ))}
    </ImageList>
  );
}

export default PhotoGrid;
