import {
  createRemoteJWKSet,
  type JWTClaimVerificationOptions,
  type JWTPayload,
  type JWTVerifyGetKey,
  jwtVerify,
  UnsecuredJWT
} from 'jose';

export const FIREBASE_KEYS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export type FirebaseIdToken = {
  sub: string;
  name?: string;
  email?: string;
  [claim: string]: unknown;
};

const firebaseKeys = createRemoteJWKSet(new URL(FIREBASE_KEYS_URL));

function claimOptions(projectId: string): JWTClaimVerificationOptions {
  return {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    requiredClaims: ['exp', 'iat', 'sub']
  };
}

function idTokenOf(payload: JWTPayload): FirebaseIdToken | null {
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    return null;
  }

  return payload as FirebaseIdToken;
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  keys: JWTVerifyGetKey = firebaseKeys
): Promise<FirebaseIdToken | null> {
  try {
    const { payload } = await jwtVerify(token, keys, {
      ...claimOptions(projectId),
      algorithms: ['RS256']
    });

    return idTokenOf(payload);
  } catch (error) {
    console.warn(`Firebase ID token rejected: ${String(error)}`);
    return null;
  }
}

// The Auth emulator signs nothing: its ID tokens carry `alg: none`, and the
// Admin SDK reads them unverified too when it is pointed at an emulator.
export function decodeEmulatorIdToken(
  token: string,
  projectId: string
): FirebaseIdToken | null {
  try {
    const { payload } = UnsecuredJWT.decode(token, claimOptions(projectId));

    return idTokenOf(payload);
  } catch (error) {
    console.warn(`Firebase emulator ID token rejected: ${String(error)}`);
    return null;
  }
}

export function usesAuthEmulator(env: {
  APP_ENV: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;
}): boolean {
  return (
    Boolean(env.FIREBASE_AUTH_EMULATOR_HOST) && env.APP_ENV !== 'production'
  );
}
