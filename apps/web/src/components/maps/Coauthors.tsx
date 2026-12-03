'use client';

import {
  Avatar,
  AvatarGroup,
  Button,
  Stack,
  Typography,
  type TypographyProps
} from '@mui/material';
import { useState } from 'react';
import type { AppMap, Coauthor, Profile } from '../../../types/index.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import CoauthorsDialog from './CoauthorsDialog.tsx';

const MAX_AVATARS = 9;

type Props = {
  coauthors: Coauthor[];
  map: AppMap | null;
  currentProfile: Profile | null;
  headingVariant: TypographyProps['variant'];
};

function Coauthors({ coauthors, map, currentProfile, headingVariant }: Props) {
  const dictionary = useDictionary();
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <>
      <Stack
        direction="row"
        sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}
      >
        <Typography variant={headingVariant} component="h2">
          {dictionary.coauthors}
        </Typography>
        <Button
          size="small"
          color="secondary"
          onClick={() => setDialogOpen(true)}
          disabled={!map}
        >
          {dictionary['show more']}
        </Button>
      </Stack>
      <AvatarGroup max={MAX_AVATARS} sx={{ justifyContent: 'flex-end' }}>
        {coauthors.map((coauthor) => (
          <Avatar
            key={coauthor.id}
            alt={coauthor.name}
            src={coauthor.image?.avatar}
          />
        ))}
      </AvatarGroup>

      <CoauthorsDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        map={map}
        coauthors={coauthors}
        currentProfile={currentProfile}
      />
    </>
  );
}

export default Coauthors;
