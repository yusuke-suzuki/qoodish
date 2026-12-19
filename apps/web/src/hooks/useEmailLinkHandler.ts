import { getApps } from 'firebase/app';
import {
  type Auth,
  EmailAuthProvider,
  getAuth,
  isSignInWithEmailLink,
  linkWithCredential,
  reauthenticateWithCredential,
  signInWithEmailLink,
  type User,
  verifyBeforeUpdateEmail
} from 'firebase/auth';
import { useParams } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useEffect, useEffectEvent, useRef } from 'react';
import { emailLinkFlow } from '../utils/emailLinkFlow.ts';
import useDictionary from './useDictionary.ts';

type Dictionary = { [key: string]: string };

type Args = {
  isLoading: boolean;
  expectSignIn: () => () => void;
};

async function linkEmailProvider(
  user: User,
  currentUrl: string,
  dictionary: Dictionary
) {
  const emailForLink = window.localStorage.getItem('emailForLink');
  if (!emailForLink) return;

  try {
    const credential = EmailAuthProvider.credentialWithLink(
      emailForLink,
      currentUrl
    );
    await linkWithCredential(user, credential);
    await user.reload();

    window.localStorage.removeItem('emailForLink');
    window.localStorage.removeItem('linkProvider');
    enqueueSnackbar(dictionary['link provider success'], {
      variant: 'success'
    });
  } catch (err) {
    console.error(err);
    window.localStorage.removeItem('emailForLink');
    window.localStorage.removeItem('linkProvider');
    enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
  }
}

async function reauthAndChangeEmail(
  user: User,
  currentUrl: string,
  basePath: string,
  dictionary: Dictionary
) {
  const emailForReauth = window.localStorage.getItem('emailForReauth');
  const pendingEmailChange = window.localStorage.getItem('pendingEmailChange');

  window.localStorage.removeItem('emailForReauth');
  window.localStorage.removeItem('pendingEmailChange');
  window.localStorage.removeItem('reauthForEmailChange');

  if (!emailForReauth || !pendingEmailChange) return;

  try {
    const credential = EmailAuthProvider.credentialWithLink(
      emailForReauth,
      currentUrl
    );
    await reauthenticateWithCredential(user, credential);
    await verifyBeforeUpdateEmail(user, pendingEmailChange, {
      url: `${window.location.origin}${basePath}/login`,
      handleCodeInApp: false
    });
    enqueueSnackbar(dictionary['change email sent'], { variant: 'success' });
  } catch (err) {
    console.error(err);
    enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
  }
}

async function completeEmailSignIn(
  auth: Auth,
  currentUrl: string,
  dictionary: Dictionary,
  expectSignIn: () => () => void
) {
  let email = window.localStorage.getItem('emailForSignIn');

  if (!email) {
    email = window.prompt(dictionary['email link prompt confirm email']);
  }

  if (!email) return;

  const cancelSignIn = expectSignIn();

  try {
    await signInWithEmailLink(auth, email, currentUrl);
    window.localStorage.removeItem('emailForSignIn');
  } catch (err) {
    console.error(err);
    cancelSignIn();
    enqueueSnackbar(dictionary['an error occurred'], { variant: 'error' });
  }
}

export default function useEmailLinkHandler({ isLoading, expectSignIn }: Args) {
  const params = useParams<{ lang: string }>();
  const dictionary = useDictionary();
  const handledRef = useRef(false);
  const startSignIn = useEffectEvent(expectSignIn);

  const lang = params?.lang ?? 'en';
  const basePath = `/${lang}`;

  useEffect(() => {
    if (isLoading) return;
    if (!getApps().length) return;
    if (handledRef.current) return;

    const auth = getAuth();
    const currentUrl = window.location.href;

    if (!isSignInWithEmailLink(auth, currentUrl)) return;

    const firebaseUser = auth.currentUser;
    const flow = emailLinkFlow(window.localStorage, Boolean(firebaseUser));

    if (!flow) return;

    handledRef.current = true;

    if (flow === 'signIn') {
      completeEmailSignIn(auth, currentUrl, dictionary, startSignIn);
      return;
    }

    if (!firebaseUser) return;

    if (flow === 'changeEmail') {
      reauthAndChangeEmail(firebaseUser, currentUrl, basePath, dictionary);
    } else {
      linkEmailProvider(firebaseUser, currentUrl, dictionary);
    }
  }, [isLoading, basePath, dictionary]);
}
