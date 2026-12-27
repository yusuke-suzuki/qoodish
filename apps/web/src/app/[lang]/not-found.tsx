'use client';

import { KeyboardArrowLeft, Login } from '@mui/icons-material';
import {
  Alert,
  AlertTitle,
  Button,
  Container,
  Grid,
  Stack
} from '@mui/material';
import { usePathname } from 'next/navigation';
import { useContext, useEffect } from 'react';
import Link from '../../components/common/Link.tsx';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { splitLocalePath } from '../../utils/locales.ts';
import { forgetVisitedPage } from '../../utils/visitedPages.ts';

export default function NotFound() {
  const dictionary = useDictionary();
  const localePath = useLocalePath();
  const { authenticated, isLoading, setSignInRequired } =
    useContext(AuthContext);
  const { path } = splitLocalePath(usePathname());

  useEffect(() => {
    forgetVisitedPage(path);
  }, [path]);

  // A private page answers a stranger with 404, so a reader without an
  // account is offered the way in beside the way back.
  const offerSignIn = !authenticated && !isLoading;

  return (
    <Container sx={{ py: { xs: 2, md: 4 } }}>
      <Grid container spacing={4}>
        <Grid size={{ xs: 12, sm: 12, md: 8, lg: 8, xl: 8 }}>
          <Alert severity="warning">
            <AlertTitle>{dictionary['page not found']}</AlertTitle>
            {offerSignIn
              ? dictionary['page not found or sign in']
              : dictionary['page not found description']}
          </Alert>
          <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap' }}>
            <Button
              component={Link}
              href={localePath('/discover')}
              color="primary"
              startIcon={<KeyboardArrowLeft />}
            >
              {dictionary['back to our site']}
            </Button>
            {offerSignIn && (
              <Button
                color="primary"
                startIcon={<Login />}
                onClick={() => setSignInRequired(true)}
              >
                {dictionary.login}
              </Button>
            )}
          </Stack>
        </Grid>
      </Grid>
    </Container>
  );
}
