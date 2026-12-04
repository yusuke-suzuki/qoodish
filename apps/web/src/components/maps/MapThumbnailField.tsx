import {
  Box,
  CardMedia,
  CircularProgress,
  Skeleton,
  Typography
} from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';
import AddPhotoButton from '../common/AddPhotoButton.tsx';

type Props = {
  imageUrl: string | null;
  uploading: boolean;
  disabled: boolean;
  onChange: (files: File[]) => void;
};

export default function MapThumbnailField({
  imageUrl,
  uploading,
  disabled,
  onChange
}: Props) {
  const dictionary = useDictionary();

  return (
    <>
      <Typography variant="subtitle1" color="text.secondary" gutterBottom>
        {dictionary.thumbnail}
      </Typography>

      <Box
        display="flex"
        alignItems="center"
        justifyContent="center"
        width="fit-content"
        position="relative"
        sx={{
          mb: 2
        }}
      >
        {imageUrl ? (
          <CardMedia
            sx={{
              width: 160,
              height: 160,
              opacity: uploading ? 0.4 : 1
            }}
            image={imageUrl}
          />
        ) : (
          <Skeleton
            sx={{ width: 160, height: 160 }}
            variant="rectangular"
            animation={false}
          />
        )}

        <Box position="absolute">
          {uploading ? (
            <CircularProgress />
          ) : (
            <AddPhotoButton
              onChange={onChange}
              color="inherit"
              disabled={disabled}
            />
          )}
        </Box>
      </Box>
    </>
  );
}
