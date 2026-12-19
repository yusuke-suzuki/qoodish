import { env } from 'cloudflare:test';
import { HTTPException } from 'hono/http-exception';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { ApiError } from './errors.ts';
import {
  accessClaims,
  createSigner,
  firebaseClaims,
  type Signer
} from './test/jwt.ts';

let signer: Signer;
let accessSigner: Signer;

beforeAll(async () => {
  signer = await createSigner();
  accessSigner = await createSigner('access-1');
});

function appWithProbes() {
  const app = createApp({
    firebaseKeys: signer.keys,
    accessKeys: accessSigner.keys
  });

  app.get('/guest/probe', (c) => c.json({ locale: c.get('language') }));
  app.get('/probe', (c) => c.json({ uid: c.get('idToken').sub }));
  app.get('/admin/probe', (c) =>
    c.json({ email: c.get('accessClaims').email })
  );
  app.get('/guest/boom', () => {
    throw new Error('unexpected');
  });
  app.get('/guest/conflict', () => {
    throw new ApiError('Conflict');
  });
  app.get('/guest/too-large', () => {
    throw new HTTPException(413, { message: 'Payload Too Large' });
  });

  return app;
}

async function adminRequest(path: string, overrides?: Record<string, unknown>) {
  const assertion = await accessSigner.sign(
    accessClaims(env.CF_ACCESS_TEAM_DOMAIN, env.CF_ACCESS_AUD, overrides)
  );

  return request(path, { headers: { 'cf-access-jwt-assertion': assertion } });
}

function request(path: string, init: RequestInit = {}) {
  return appWithProbes().request(path, init, env);
}

async function signedRequest(path: string, headers: HeadersInit = {}) {
  const token = await signer.sign(firebaseClaims(env.GOOGLE_PROJECT_ID));

  return request(path, {
    headers: { authorization: `Bearer ${token}`, ...headers }
  });
}

describe('healthcheck', () => {
  it('answers ok at /healthcheck and /', async () => {
    expect(await (await request('/healthcheck')).text()).toBe('ok');
    expect(await (await request('/')).text()).toBe('ok');
  });
});

describe('locale', () => {
  it('defaults to en', async () => {
    expect(await (await request('/guest/probe')).json()).toEqual({
      locale: 'en'
    });
  });

  it('picks the preferred supported language of Accept-Language', async () => {
    const res = await request('/guest/probe', {
      headers: { 'accept-language': 'ja-JP,ja;q=0.9,en;q=0.8' }
    });

    expect(await res.json()).toEqual({ locale: 'ja' });
  });

  it('falls back to en for an unsupported language', async () => {
    const res = await request('/guest/probe', {
      headers: { 'accept-language': 'fr-FR' }
    });

    expect(await res.json()).toEqual({ locale: 'en' });
  });
});

describe('authentication', () => {
  it('resolves the Firebase subject from a valid bearer token', async () => {
    const res = await signedRequest('/probe');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ uid: 'firebase-uid' });
  });

  it('answers 401 in the viewer locale without a token', async () => {
    const res = await request('/probe', {
      headers: { 'accept-language': 'ja' }
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      title: 'Unauthorized',
      status: 401,
      detail: '認証エラーが発生しました。'
    });
  });

  it('answers 401 for an invalid token', async () => {
    const res = await request('/probe', {
      headers: { authorization: 'Bearer invalid' }
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      title: 'Unauthorized',
      status: 401,
      detail: 'Authentication has failed.'
    });
  });

  it('leaves guest routes open', async () => {
    expect((await request('/guest/probe')).status).toBe(200);
  });
});

describe('authentication against the Firebase Auth emulator', () => {
  function emulatorRequest(token: string, appEnv = env.APP_ENV) {
    return appWithProbes().request(
      '/probe',
      { headers: { authorization: `Bearer ${token}` } },
      { ...env, APP_ENV: appEnv, FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' }
    );
  }

  it('resolves the subject of an unsigned emulator token', async () => {
    const token = signer.signUnsigned(firebaseClaims(env.GOOGLE_PROJECT_ID));

    const res = await emulatorRequest(token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ uid: 'firebase-uid' });
  });

  it('answers 401 for an unsigned token without an emulator', async () => {
    const token = signer.signUnsigned(firebaseClaims(env.GOOGLE_PROJECT_ID));

    const res = await request('/probe', {
      headers: { authorization: `Bearer ${token}` }
    });

    expect(res.status).toBe(401);
  });

  it('answers 401 for an unsigned token in production', async () => {
    const token = signer.signUnsigned(firebaseClaims(env.GOOGLE_PROJECT_ID));

    expect((await emulatorRequest(token, 'production')).status).toBe(401);
  });

  it('answers 401 for an emulator token of another project', async () => {
    const token = signer.signUnsigned(firebaseClaims('another-project'));

    expect((await emulatorRequest(token)).status).toBe(401);
  });
});

describe('admin authentication', () => {
  it('resolves the staff email from a valid Access assertion', async () => {
    const res = await adminRequest('/admin/probe');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ email: 'staff@example.com' });
  });

  it('answers 401 without an assertion', async () => {
    const res = await request('/admin/probe', {
      headers: { 'accept-language': 'ja' }
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      title: 'Unauthorized',
      status: 401,
      detail: '認証エラーが発生しました。'
    });
  });

  it('answers 401 for an assertion of another application', async () => {
    const res = await adminRequest('/admin/probe', { aud: ['another-aud'] });

    expect(res.status).toBe(401);
  });

  it('ignores a Firebase ID token on admin routes', async () => {
    const res = await signedRequest('/admin/probe');

    expect(res.status).toBe(401);
  });
});

describe('errors', () => {
  it('answers 404 JSON for an unknown route', async () => {
    const res = await request('/guest/nowhere');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await res.json()).toEqual({
      title: 'Not Found',
      status: 404,
      detail: "No route matches [GET] '/guest/nowhere'"
    });
  });

  it('renders a thrown ApiError with its status and message', async () => {
    const res = await request('/guest/conflict', {
      headers: { 'accept-language': 'ja' }
    });

    expect(res.status).toBe(409);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await res.json()).toEqual({
      title: 'Conflict',
      status: 409,
      detail: 'リクエストの内容が競合しています。'
    });
  });

  it('answers an HTTPException it knows no error for with its status', async () => {
    const res = await request('/guest/too-large');

    expect(res.status).toBe(413);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await res.json()).toEqual({
      title: 'Content Too Large',
      status: 413,
      detail: 'Payload Too Large'
    });
  });

  it('hides unexpected errors behind a localized 500', async () => {
    const res = await request('/guest/boom', {
      headers: { 'accept-language': 'ja' }
    });

    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await res.json()).toEqual({
      title: 'Internal Server Error',
      status: 500,
      detail: 'サーバー内部エラーが発生しました。'
    });
  });
});

describe('database', () => {
  it('has the migrated schema applied', async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'users'"
    ).all<{ name: string }>();

    expect(results.map((row) => row.name)).toEqual(['users']);
  });
});
