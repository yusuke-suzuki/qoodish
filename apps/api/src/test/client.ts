import { env } from 'cloudflare:test';
import { expect } from 'vitest';
import { createApp } from '../app.ts';
import { accessClaims, createSigner, firebaseClaims } from './jwt.ts';

export type Caller = string | Record<string, unknown>;

const signer = createSigner();
const accessSigner = createSigner('access-1');
const app = Promise.all([signer, accessSigner]).then(([firebase, access]) =>
  createApp({ firebaseKeys: firebase.keys, accessKeys: access.keys })
);

async function dispatch(
  method: string,
  path: string,
  headers: Headers,
  body?: unknown,
  language?: string
) {
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
  }

  if (language) {
    headers.set('accept-language', language);
  }

  const res = await (await app).request(
    path,
    {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    env
  );

  return { status: res.status, body: await parsedBody(res) };
}

async function parsedBody(res: Response) {
  const text = await res.text();

  return text ? JSON.parse(text) : null;
}

async function callerHeaders(caller?: Caller): Promise<Headers> {
  const headers = new Headers();

  if (caller !== undefined) {
    const claims = typeof caller === 'string' ? { sub: caller } : caller;
    const token = await (await signer).sign(
      firebaseClaims(env.GOOGLE_PROJECT_ID, claims)
    );

    headers.set('authorization', `Bearer ${token}`);
  }

  return headers;
}

export async function send(
  method: string,
  path: string,
  caller?: Caller,
  body?: unknown,
  language?: string
) {
  return dispatch(method, path, await callerHeaders(caller), body, language);
}

export async function sendIfMatch(
  method: string,
  path: string,
  caller: Caller,
  { body, ifMatch }: { body?: unknown; ifMatch?: string } = {}
) {
  const headers = await callerHeaders(caller);

  headers.set('content-type', 'application/json');

  if (ifMatch !== undefined) {
    headers.set('if-match', ifMatch);
  }

  const res = await (await app).request(
    path,
    { method, headers, body: JSON.stringify(body) },
    env
  );

  return {
    status: res.status,
    etag: res.headers.get('etag') ?? '',
    body: await parsedBody(res)
  };
}

export async function sendEmptyJson(
  method: string,
  path: string,
  caller?: Caller
) {
  const headers = await callerHeaders(caller);

  headers.set('content-type', 'application/json');

  const res = await (await app).request(path, { method, headers }, env);

  return { status: res.status, body: await res.json() };
}

export async function sendAsStaff(
  method: string,
  path: string,
  staff?: string | Record<string, unknown>,
  body?: unknown,
  language?: string
) {
  const headers = new Headers();

  if (staff !== undefined) {
    const claims = typeof staff === 'string' ? { email: staff } : staff;
    const assertion = await (await accessSigner).sign(
      accessClaims(env.CF_ACCESS_TEAM_DOMAIN, env.CF_ACCESS_AUD, claims)
    );

    headers.set('cf-access-jwt-assertion', assertion);
  }

  return dispatch(method, path, headers, body, language);
}

export function get(path: string, caller?: Caller, language?: string) {
  return send('GET', path, caller, undefined, language);
}

export async function idsOf(path: string, caller?: Caller): Promise<number[]> {
  const { status, body } = await get(path, caller);
  const list: { id: number }[] = Array.isArray(body) ? body : body.data;

  expect(status).toBe(200);
  return list.map((item) => item.id);
}
