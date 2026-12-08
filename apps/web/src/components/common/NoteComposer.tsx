import { ChevronRight, Place } from '@mui/icons-material';
import { Avatar, Box, Stack, TextField, Typography } from '@mui/material';
import useDictionary from '../../hooks/useDictionary.ts';
import type { PhotoItem } from '../../hooks/usePhotoUploads.ts';
import PhotoPreviewList from './PhotoPreviewList.tsx';
import ProfileBoundary from './ProfileBoundary.tsx';

const BODY_MAX_LENGTH = 500;

type Props = {
  mapName: string;
  placeName: string;
  value: string;
  onChange: (value: string) => void;
  photos: PhotoItem[];
  onPhotoDelete: (index: number) => void;
  autoFocus?: boolean;
};

export default function NoteComposer({
  mapName,
  placeName,
  value,
  onChange,
  photos,
  onPhotoDelete,
  autoFocus
}: Props) {
  const dictionary = useDictionary();

  return (
    <>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <ProfileBoundary>
          {(profile) => (
            <>
              <Avatar src={profile?.image?.avatar} alt={profile?.name} />
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" sx={{ alignItems: 'center' }}>
                  <Typography
                    variant="subtitle2"
                    noWrap
                    sx={{ flexShrink: 0, maxWidth: '50%' }}
                  >
                    {profile?.name}
                  </Typography>
                  <ChevronRight
                    fontSize="small"
                    color="action"
                    aria-hidden
                    sx={{ flexShrink: 0 }}
                  />
                  <Typography variant="subtitle2" noWrap>
                    {mapName}
                  </Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={0.5}
                  sx={{ alignItems: 'center', color: 'text.secondary' }}
                >
                  <Place fontSize="small" />
                  <Typography variant="body2" noWrap>
                    {placeName}
                  </Typography>
                </Stack>
              </Box>
            </>
          )}
        </ProfileBoundary>
      </Stack>

      <TextField
        fullWidth
        multiline
        minRows={4}
        variant="standard"
        margin="normal"
        autoFocus={autoFocus}
        value={value}
        placeholder={dictionary['note placeholder']}
        onChange={(event) => onChange(event.target.value)}
        slotProps={{
          input: { disableUnderline: true },
          htmlInput: {
            'aria-label': dictionary['note placeholder'],
            maxLength: BODY_MAX_LENGTH
          }
        }}
      />

      <PhotoPreviewList items={photos} onDelete={onPhotoDelete} />
    </>
  );
}
