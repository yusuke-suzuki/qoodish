export function authEmulatorHost(): string | null {
  if (process.env.APP_ENV === 'production') {
    return null;
  }

  return process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST || null;
}
