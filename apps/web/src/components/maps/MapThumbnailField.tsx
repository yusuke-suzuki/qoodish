import { AddPhotoAlternate, Delete, Edit } from '@mui/icons-material';
import {
  Box,
  ButtonBase,
  CardMedia,
  Chip,
  CircularProgress,
  IconButton,
  Typography
} from '@mui/material';
import { enqueueSnackbar } from 'notistack';
import { type ChangeEvent, useRef } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';
import { splitOversizedImages } from '../../utils/uploadImage.ts';

type Props = {
  imageUrl: string | null;
  uploading: boolean;
  disabled: boolean;
  onChange: (files: File[]) => void;
  onRemove: () => void;
};

export default function MapThumbnailField({
  imageUrl,
  uploading,
  disabled,
  onChange,
  onRemove
}: Props) {
  const dictionary = useDictionary();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { accepted, oversized } = splitOversizedImages(
      Array.from(event.target.files ?? [])
    );
    event.target.value = '';

    if (oversized.length > 0) {
      enqueueSnackbar(dictionary['image too large'], { variant: 'error' });
    }

    if (accepted.length > 0) {
      onChange(accepted);
    }
  };

  return (
    <Box sx={{ mb: 2 }}>
      <Typography
        variant="subtitle1"
        sx={{
          color: 'text.secondary'
        }}
      >
        {dictionary.thumbnail}
      </Typography>
      <Typography
        variant="body2"
        component="p"
        gutterBottom
        sx={{
          color: 'text.secondary'
        }}
      >
        {dictionary['thumbnail hint']}
      </Typography>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleInputChange}
      />

      <Box sx={{ position: 'relative' }}>
        <ButtonBase
          focusRipple
          onClick={() => inputRef.current?.click()}
          disabled={disabled || uploading}
          aria-label={
            imageUrl
              ? dictionary['change thumbnail']
              : dictionary['add thumbnail']
          }
          sx={{
            position: 'relative',
            width: '100%',
            aspectRatio: '16 / 9',
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
            overflow: 'hidden',
            borderRadius: 1,
            border: imageUrl ? 'none' : '1px dashed',
            borderColor: 'divider',
            color: 'text.secondary',
            transition: (theme) => theme.transitions.create('background-color'),
            '&:hover': {
              bgcolor: 'action.hover'
            }
          }}
        >
          {imageUrl ? (
            <>
              <CardMedia
                component="img"
                image={imageUrl}
                alt=""
                sx={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  opacity: uploading ? 0.4 : 1
                }}
              />
              {!uploading && (
                <Chip
                  component="span"
                  icon={<Edit fontSize="small" />}
                  label={dictionary['change thumbnail']}
                  sx={{
                    position: 'absolute',
                    bottom: 8,
                    right: 8,
                    bgcolor: 'background.paper',
                    pointerEvents: 'none'
                  }}
                />
              )}
            </>
          ) : (
            !uploading && (
              <>
                <AddPhotoAlternate fontSize="large" />
                <Typography variant="body2">
                  {dictionary['add thumbnail']}
                </Typography>
              </>
            )
          )}

          {uploading && <CircularProgress sx={{ position: 'absolute' }} />}
        </ButtonBase>

        {imageUrl && !uploading && (
          <IconButton
            size="small"
            onClick={onRemove}
            disabled={disabled}
            title={dictionary['remove thumbnail']}
            aria-label={dictionary['remove thumbnail']}
            sx={{
              position: 'absolute',
              top: 8,
              right: 8,
              bgcolor: 'background.paper'
            }}
          >
            <Delete fontSize="small" />
          </IconButton>
        )}
      </Box>
    </Box>
  );
}
