import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { authEmulatorHost } from './authEmulator.ts';

const HOST = '127.0.0.1:9099';
const { APP_ENV, NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST } = process.env;

function restore(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

afterEach(() => {
  restore('APP_ENV', APP_ENV);
  restore(
    'NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST',
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST
  );
});

describe('authEmulatorHost', () => {
  it('gives the emulator outside production', () => {
    process.env.APP_ENV = 'development';
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST = HOST;

    assert.equal(authEmulatorHost(), HOST);
  });

  it('gives none without an emulator', () => {
    process.env.APP_ENV = 'development';
    delete process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;

    assert.equal(authEmulatorHost(), null);
  });

  it('gives none in production even with an emulator set', () => {
    process.env.APP_ENV = 'production';
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST = HOST;

    assert.equal(authEmulatorHost(), null);
  });
});
