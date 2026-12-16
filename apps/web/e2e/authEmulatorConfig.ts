export const AUTH_EMULATOR_HOST = '127.0.0.1:9099';
export const AUTH_EMULATOR_PROJECT_ID = 'demo-qoodish';
export const AUTH_EMULATOR_API_KEY = 'demo-api-key';

// The worker under test is built against the emulator alone, whatever
// Firebase project the shell building it is configured for.
export const AUTH_EMULATOR_BUILD_ENV = {
  NEXT_PUBLIC_FIREBASE_API_KEY: AUTH_EMULATOR_API_KEY,
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${AUTH_EMULATOR_PROJECT_ID}.firebaseapp.com`,
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: AUTH_EMULATOR_PROJECT_ID,
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: AUTH_EMULATOR_HOST
};
