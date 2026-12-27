'use client';

import type { Problem } from '@qoodish/api-contract';
import { problemType } from '@qoodish/api-contract';
import { getApps, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  onIdTokenChanged,
  signOut as signOutOfFirebase,
  type User
} from 'firebase/auth';
import { useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import {
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react';
import AuthContext, { type SignOutCleanup } from '../../context/AuthContext.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useEmailLinkHandler from '../../hooks/useEmailLinkHandler.ts';
import useLocalePath from '../../hooks/useLocalePath.ts';
import { saveViewerUid } from '../../utils/pushViewer.ts';
import ChooseNameDialog from './ChooseNameDialog.tsx';
import UnregisteredAccountCheck from './UnregisteredAccountCheck.tsx';

type Registration = 'registered' | 'name-required' | 'failed';

type Props = {
  children: ReactNode;
  unregisteredPromise: Promise<boolean>;
  serverAuthenticated: boolean;
  serverPending: boolean;
  serverUid: string | null;
};

if (!getApps().length) {
  initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
  });

  if (process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST) {
    connectAuthEmulator(
      getAuth(),
      `http://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST}`,
      { disableWarnings: true }
    );
  }
}

function postUser(name?: string): Promise<Response> {
  return fetch('/api/v1/users', {
    method: 'POST',
    ...(name !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    }),
    signal: AbortSignal.timeout(10000)
  });
}

async function refusalOf(res: Response): Promise<Problem | null> {
  return res.json().catch(() => null);
}

async function rememberPushViewer(uid: string | null): Promise<void> {
  if (!('caches' in window)) {
    return;
  }

  try {
    await saveViewerUid(uid);
  } catch (error) {
    console.error('Failed to save the push viewer:', error);
  }
}

function AuthProvider({
  children,
  unregisteredPromise,
  serverAuthenticated,
  serverPending,
  serverUid
}: Props) {
  const router = useRouter();
  const signInSuccess = useDictionary()['sign in success'];
  const localePath = useLocalePath();
  const [authenticated, setAuthenticated] = useState(serverAuthenticated);
  const [uid, setUid] = useState<string | null>(serverUid);
  const [loading, setLoading] = useState(true);
  const [signInRequired, setSignInRequired] = useState(false);
  const [nameRequired, setNameRequired] = useState(false);
  const authStateRef = useRef(serverAuthenticated);
  const pendingRegistrationRef = useRef(false);
  const signingOutRef = useRef(false);
  const registeringRef = useRef(false);
  const registrationEpochRef = useRef(0);
  const signInExpectedRef = useRef(false);
  // The server withheld both the signed-in and the signed-out page, so this
  // render has to be replaced whichever way the token resolves. Without it a
  // reader whose session has actually ended keeps the placeholder for good.
  const provisionalRenderRef = useRef(serverPending);

  const expectSignIn = () => {
    signInExpectedRef.current = true;

    return () => {
      signInExpectedRef.current = false;
    };
  };

  useEmailLinkHandler({ isLoading: loading, expectSignIn });

  const announceSignIn = useCallback(() => {
    signInExpectedRef.current = false;
    enqueueSnackbar(signInSuccess, { variant: 'success' });
  }, [signInSuccess]);

  const syncSessionCookie = useCallback(async (user: User | null) => {
    await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: user ? await user.getIdToken() : null,
        refreshToken: user?.refreshToken ?? null
      }),
      signal: AbortSignal.timeout(10000)
    });
  }, []);

  const registerBackendUser = useCallback(async (): Promise<Registration> => {
    // This loop runs between the 10s-bounded session-cookie sync and the
    // first router.refresh() after sign-in; its worst case (3 attempts x
    // 10s + 3s of delays, ~33s) dominates how long the shell can stay in
    // the guest state.
    // On failure pendingRegistrationRef defers further attempts to later
    // token-change events instead of extending the wait here.
    const retryDelays = [1000, 2000];

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const res = await postUser();

        if (res.ok) {
          return 'registered';
        }

        if (
          (await refusalOf(res))?.type === problemType('user_name_required')
        ) {
          return 'name-required';
        }

        if (res.status < 500 || res.status === 503) {
          return 'failed';
        }
      } catch (error) {
        console.error('Failed to register backend user:', error);
      }

      if (attempt < retryDelays.length) {
        await new Promise((resolve) =>
          setTimeout(resolve, retryDelays[attempt])
        );
      }
    }

    return 'failed';
  }, []);

  const completeRegistration = useCallback(
    async (refreshAnyway: boolean) => {
      if (registeringRef.current) {
        return;
      }

      registeringRef.current = true;
      const epoch = registrationEpochRef.current;
      const registration = await registerBackendUser();
      registeringRef.current = false;

      if (epoch !== registrationEpochRef.current) {
        return;
      }

      pendingRegistrationRef.current = registration !== 'registered';
      setNameRequired(registration === 'name-required');

      if (registration === 'registered' && signInExpectedRef.current) {
        announceSignIn();
      }

      if (refreshAnyway || registration === 'registered') {
        provisionalRenderRef.current = false;
        router.refresh();
      }
    },
    [registerBackendUser, announceSignIn, router]
  );

  const handleIdTokenChanged = useCallback(
    async (user: User | null) => {
      rememberPushViewer(user && !user.isAnonymous ? user.uid : null);

      try {
        if (user) {
          if (user.isAnonymous) {
            await user.delete();

            setAuthenticated(false);
            setUid(null);
            setLoading(false);

            if (authStateRef.current || provisionalRenderRef.current) {
              authStateRef.current = false;
              provisionalRenderRef.current = false;
              router.refresh();
            }
          } else {
            await syncSessionCookie(user);

            setAuthenticated(true);
            setUid(user.uid);
            setLoading(false);

            const firstAuth = !authStateRef.current;

            if (firstAuth || pendingRegistrationRef.current) {
              authStateRef.current = true;
              signingOutRef.current = false;

              await completeRegistration(firstAuth);
            }
          }
        } else {
          await syncSessionCookie(null);

          registrationEpochRef.current += 1;
          pendingRegistrationRef.current = false;
          signInExpectedRef.current = false;

          setNameRequired(false);
          setAuthenticated(false);
          setUid(null);
          setLoading(false);

          if (authStateRef.current || provisionalRenderRef.current) {
            authStateRef.current = false;
            provisionalRenderRef.current = false;

            if (!signingOutRef.current) {
              router.refresh();
            }
          }
        }
      } catch (error) {
        console.error('Failed to handle auth state change:', error);
        setLoading(false);
      }
    },
    [syncSessionCookie, completeRegistration, router]
  );

  useEffect(() => {
    const auth = getAuth();
    const unsubscribe = onIdTokenChanged(auth, handleIdTokenChanged);
    return () => unsubscribe();
  }, [handleIdTokenChanged]);

  const recoverRegistration = async () => {
    const user = getAuth().currentUser;

    if (!user) {
      return;
    }

    // An ID token outlives the deletion of its account; only a refresh fails.
    await user.getIdToken(true);
    await completeRegistration(false);
  };

  const signUp = async (name: string): Promise<string | undefined> => {
    const res = await postUser(name);

    if (!res.ok) {
      return (await refusalOf(res))?.detail ?? '';
    }

    registrationEpochRef.current += 1;
    pendingRegistrationRef.current = false;
    provisionalRenderRef.current = false;
    setNameRequired(false);
    announceSignIn();
    router.refresh();
    return undefined;
  };

  const signOutCleanupsRef = useRef(new Set<SignOutCleanup>());

  const addSignOutCleanup = (cleanup: SignOutCleanup) => {
    signOutCleanupsRef.current.add(cleanup);
    return () => {
      signOutCleanupsRef.current.delete(cleanup);
    };
  };

  // Server-side state that belongs to the session, such as a push device
  // registration, can only be removed while the session cookie still exists,
  // so every cleanup runs before Firebase is told to sign out.
  const signOut = async () => {
    await Promise.all(
      Array.from(signOutCleanupsRef.current, (cleanup) =>
        cleanup().catch((error) => {
          console.error('Sign-out cleanup failed:', error);
        })
      )
    );

    signingOutRef.current = true;
    await rememberPushViewer(null);

    try {
      await signOutOfFirebase(getAuth());
    } catch (error) {
      signingOutRef.current = false;
      rememberPushViewer(uid);
      throw error;
    }

    await syncSessionCookie(null).catch((error) => {
      console.error('Failed to clear session cookie:', error);
    });
  };

  return (
    <AuthContext.Provider
      value={{
        authenticated,
        uid,
        isLoading: loading,
        signInRequired,
        setSignInRequired,
        signOut,
        addSignOutCleanup,
        expectSignIn
      }}
    >
      {children}
      <Suspense>
        <UnregisteredAccountCheck
          unregisteredPromise={unregisteredPromise}
          signedIn={authenticated && !loading}
          onUnregistered={() => {
            if (!nameRequired) {
              recoverRegistration().catch((error) => {
                console.error('Failed to complete registration:', error);
              });
            }
          }}
        />
      </Suspense>
      <ChooseNameDialog
        open={nameRequired}
        onSubmit={signUp}
        onSignOut={() => {
          signOut()
            .then(() => router.push(localePath('/')))
            .catch((error) => {
              console.error('Failed to sign out:', error);
            });
        }}
      />
    </AuthContext.Provider>
  );
}

export default AuthProvider;
