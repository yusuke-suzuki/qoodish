import { Button, type SxProps } from '@mui/material';
import {
  type AuthError,
  type GoogleAuthProvider,
  getAuth,
  signInWithPopup
} from 'firebase/auth';
import { useParams } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { type ReactNode, useContext, useState } from 'react';
import AuthContext from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';

type Props = {
  provider: GoogleAuthProvider;
  onSignInSuccess: () => void;
  sx: SxProps;
  startIcon: ReactNode;
  text: string;
};

function SignInWithProviderButton({
  provider,
  onSignInSuccess,
  sx,
  startIcon,
  text
}: Props) {
  const { lang } = useParams<{ lang: string }>();
  const dictionary = useDictionary();
  const { expectSignIn } = useContext(AuthContext);

  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);

    const auth = getAuth();
    auth.languageCode = lang;

    const cancelSignIn = expectSignIn();

    try {
      await signInWithPopup(auth, provider);

      onSignInSuccess();
    } catch (error) {
      console.error(error);
      cancelSignIn();

      const errorCode = (error as AuthError).code;

      if (errorCode !== 'auth/popup-closed-by-user') {
        enqueueSnackbar(dictionary['an error occurred'], {
          variant: 'error'
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      loading={loading}
      variant="contained"
      fullWidth
      sx={sx}
      onClick={handleClick}
      startIcon={startIcon}
    >
      {text}
    </Button>
  );
}

export default SignInWithProviderButton;
