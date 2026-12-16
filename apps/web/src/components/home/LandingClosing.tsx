'use client';

import { Button, Container, Divider, Stack } from '@mui/material';
import { useContext } from 'react';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import Link from '../common/Link.tsx';
import LandingSection from './LandingSection.tsx';

export default function LandingClosing() {
  const { setSignInRequired } = useContext(AuthContext);
  const dictionary = useDictionary();
  const localePath = useLocalePath();

  return (
    <>
      <Container maxWidth="lg">
        <Divider />
      </Container>

      <LandingSection>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <Button
            variant="contained"
            size="large"
            disableElevation
            onClick={() => setSignInRequired(true)}
            sx={{ borderRadius: 999, px: 4, py: 1.25 }}
          >
            {dictionary['get started']}
          </Button>

          <Button
            variant="outlined"
            size="large"
            component={Link}
            href={localePath('/discover')}
            sx={{ borderRadius: 999, px: 4, py: 1.25 }}
          >
            {dictionary.discover}
          </Button>
        </Stack>
      </LandingSection>
    </>
  );
}
