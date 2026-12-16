import { beforeAll, describe, expect, it } from 'vitest';
import { DEVELOPMENT } from '../../environments.ts';
import { createSigner, firebaseClaims, type Signer } from '../test/jwt.ts';
import {
  decodeEmulatorIdToken,
  usesAuthEmulator,
  verifyFirebaseIdToken
} from './firebase.ts';

const PROJECT_ID = DEVELOPMENT.googleProjectId;

let signer: Signer;
let other: Signer;

beforeAll(async () => {
  signer = await createSigner('key-1');
  other = await createSigner('key-2');
});

describe('verifyFirebaseIdToken', () => {
  it('returns the payload of a token signed by a published key', async () => {
    const token = await signer.sign(firebaseClaims(PROJECT_ID));

    const payload = await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys);

    expect(payload?.sub).toBe('firebase-uid');
    expect(payload?.email).toBe('alice@example.com');
  });

  it('rejects a token signed by an unknown key', async () => {
    const token = await other.sign(firebaseClaims(PROJECT_ID));

    expect(
      await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys)
    ).toBeNull();
  });

  it('rejects a token issued for another project', async () => {
    const token = await signer.sign(firebaseClaims('another-project'));

    expect(
      await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys)
    ).toBeNull();
  });

  it('rejects an expired token', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = await signer.sign(
      firebaseClaims(PROJECT_ID, { exp: nowSeconds - 1 })
    );

    expect(
      await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys)
    ).toBeNull();
  });

  it('rejects a token that never expires', async () => {
    const { exp, ...claims } = firebaseClaims(PROJECT_ID);
    const token = await signer.sign(claims);

    expect(exp).toBeDefined();
    expect(
      await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys)
    ).toBeNull();
  });

  it('rejects a token without an issue time', async () => {
    const { iat, ...claims } = firebaseClaims(PROJECT_ID);
    const token = await signer.sign(claims);

    expect(iat).toBeDefined();
    expect(
      await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys)
    ).toBeNull();
  });

  it('rejects a token without a subject', async () => {
    const token = await signer.sign(firebaseClaims(PROJECT_ID, { sub: '' }));

    expect(
      await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys)
    ).toBeNull();
  });

  it('rejects an unsigned token', async () => {
    const token = signer.signUnsigned(firebaseClaims(PROJECT_ID));

    expect(
      await verifyFirebaseIdToken(token, PROJECT_ID, signer.keys)
    ).toBeNull();
  });

  it('rejects a malformed token', async () => {
    expect(
      await verifyFirebaseIdToken('not.a.jwt.at.all', PROJECT_ID, signer.keys)
    ).toBeNull();
  });
});

describe('decodeEmulatorIdToken', () => {
  it('returns the payload of an unsigned token', () => {
    const token = signer.signUnsigned(firebaseClaims(PROJECT_ID));

    expect(decodeEmulatorIdToken(token, PROJECT_ID)?.sub).toBe('firebase-uid');
  });

  it('rejects a signed token', async () => {
    const token = await signer.sign(firebaseClaims(PROJECT_ID));

    expect(decodeEmulatorIdToken(token, PROJECT_ID)).toBeNull();
  });

  it('rejects a token issued for another project', () => {
    const token = signer.signUnsigned(firebaseClaims('another-project'));

    expect(decodeEmulatorIdToken(token, PROJECT_ID)).toBeNull();
  });

  it('rejects an expired token', () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = signer.signUnsigned(
      firebaseClaims(PROJECT_ID, { exp: nowSeconds - 1 })
    );

    expect(decodeEmulatorIdToken(token, PROJECT_ID)).toBeNull();
  });

  it('rejects a token without a subject', () => {
    const token = signer.signUnsigned(firebaseClaims(PROJECT_ID, { sub: '' }));

    expect(decodeEmulatorIdToken(token, PROJECT_ID)).toBeNull();
  });
});

describe('usesAuthEmulator', () => {
  const host = '127.0.0.1:9099';

  it('is on when an emulator is set outside production', () => {
    expect(
      usesAuthEmulator({
        APP_ENV: 'development',
        FIREBASE_AUTH_EMULATOR_HOST: host
      })
    ).toBe(true);
  });

  it('is off without an emulator', () => {
    expect(usesAuthEmulator({ APP_ENV: 'development' })).toBe(false);
  });

  it('is off in production even with an emulator set', () => {
    expect(
      usesAuthEmulator({
        APP_ENV: 'production',
        FIREBASE_AUTH_EMULATOR_HOST: host
      })
    ).toBe(false);
  });
});
