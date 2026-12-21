import { type NextRequest, NextResponse } from 'next/server';
import type { Pin } from '../types/index.ts';
import { performApiFetch } from './lib/api.ts';
import { buildApiHeaders, fetchApi } from './lib/apiRequest.ts';
import { getChapter } from './lib/chapters.ts';
import { getMap } from './lib/maps.ts';
import { getNote } from './lib/notes.ts';
import { getPin } from './lib/pins.ts';
import {
  clearedSessionCookies,
  needsRenewal,
  REFRESH_TOKEN_COOKIE,
  renewIdToken,
  SESSION_COOKIE,
  type SessionCookie,
  sessionCookies
} from './lib/session.ts';
import { getProfile } from './lib/users.ts';
import { getPreviousTerms } from './utils/getLegalDocument.ts';
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  type Locale,
  PAGE_LOCALE_HEADER,
  pathLocale,
  rememberedOrPreferredLocale,
  splitLocalePath
} from './utils/locales.ts';
import {
  archivedTermsDate,
  type Resource,
  requiredResources,
  resourceApiPath
} from './utils/pageResources.ts';

function servePage(
  request: NextRequest,
  locale: Locale,
  status = 200
): NextResponse {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(PAGE_LOCALE_HEADER, locale);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
    status
  });

  if (request.cookies.get(LOCALE_COOKIE)?.value !== locale) {
    response.cookies.set(LOCALE_COOKIE, locale, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: LOCALE_COOKIE_MAX_AGE
    });
  }

  return response;
}

function redirectToLocale(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const locale = rememberedOrPreferredLocale(
    request.cookies.get(LOCALE_COOKIE)?.value,
    request.headers.get('accept-language')
  );
  const newUrl = request.nextUrl.clone();
  // '/' must not become '/en/', which Next would 308 again to '/en'.
  newUrl.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;

  // Redirect instead of rewriting so every page is reachable under exactly one
  // URL; serving locale-less paths with a 200 duplicates every localized page.
  const response = NextResponse.redirect(newUrl, 307);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Vary', 'Accept-Language, Cookie');

  return response;
}

async function renewSession(request: NextRequest): Promise<SessionCookie[]> {
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;

  if (
    !refreshToken ||
    !needsRenewal(request.cookies.get(SESSION_COOKIE)?.value)
  ) {
    return [];
  }

  const renewal = await renewIdToken(refreshToken);

  if (renewal.status === 'renewed') {
    const cookies = sessionCookies(renewal.idToken, renewal.refreshToken);

    for (const { name, value } of cookies) {
      request.cookies.set(name, value);
    }

    return cookies;
  }

  if (renewal.status === 'revoked') {
    const cookies = clearedSessionCookies();

    request.cookies.delete(cookies.map(({ name }) => name));

    return cookies;
  }

  return [];
}

// The API answers a malformed id with 400 and a record the reader may not
// see with 404; the page treats both as not found.
const MISSING_STATUSES = [400, 404];

// The page cannot start streaming until this check is done.
const RESOURCE_CHECK_TIMEOUT_MS = 3000;

// A client navigation renders not-found from the RSC payload, where no one
// reads the status.
function isDocumentRequest(request: NextRequest): boolean {
  return request.method === 'GET' && request.headers.get('RSC') !== '1';
}

// A guest reads the same cached records as the page it is about to see, so
// the check costs no API request while the cache holds them.
const GUEST_LOOKUPS: Record<
  Exclude<Resource['kind'], 'journeys'>,
  (id: string, lang: string) => Promise<unknown>
> = {
  maps: getMap,
  pins: getPin,
  users: getProfile,
  chapters: getChapter,
  notes: getNote
};

async function isMissingForGuest(
  { kind, id }: Resource,
  locale: Locale
): Promise<boolean> {
  if (kind === 'journeys') {
    return false;
  }

  const timeout = new Promise<'timeout'>((resolve) =>
    setTimeout(() => resolve('timeout'), RESOURCE_CHECK_TIMEOUT_MS)
  );
  const record = await Promise.race([
    GUEST_LOOKUPS[kind](id, locale),
    timeout
  ]).catch(() => 'failed');

  return record === null;
}

async function isMissing(
  resource: Resource,
  token: string | null,
  locale: Locale
): Promise<boolean> {
  if (!token) {
    return isMissingForGuest(resource, locale);
  }

  const response = await fetchApi(resourceApiPath(resource), {
    method: 'HEAD',
    signal: AbortSignal.timeout(RESOURCE_CHECK_TIMEOUT_MS),
    headers: buildApiHeaders({ token, acceptLanguage: locale })
  }).catch(() => null);

  return response !== null && MISSING_STATUSES.includes(response.status);
}

async function pageStatus(
  request: NextRequest,
  locale: Locale
): Promise<number> {
  if (!isDocumentRequest(request)) {
    return 200;
  }

  const { path } = splitLocalePath(request.nextUrl.pathname);

  const termsDate = archivedTermsDate(path);

  if (termsDate !== null && getPreviousTerms(locale, termsDate) === null) {
    return 404;
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value ?? null;
  const missing = await Promise.all(
    requiredResources(path, token !== null).map((resource) =>
      isMissing(resource, token, locale)
    )
  );

  return missing.includes(true) ? 404 : 200;
}

const PIN_PATH = /^\/[a-z]+\/pins\/(\d+)$/;

async function redirectPin(
  request: NextRequest,
  locale: Locale
): Promise<NextResponse | null> {
  const pinId = PIN_PATH.exec(request.nextUrl.pathname)?.[1];

  if (!pinId) {
    return null;
  }

  const { data: pin, status } = await performApiFetch<Pin>(`/pins/${pinId}`, {
    token: request.cookies.get(SESSION_COOKIE)?.value ?? null,
    acceptLanguage: locale
  });

  if (!pin) {
    return isDocumentRequest(request) && MISSING_STATUSES.includes(status)
      ? servePage(request, locale, 404)
      : null;
  }

  const newUrl = request.nextUrl.clone();
  newUrl.pathname = `/${locale}/maps/${pin.map.id}/pins/${pin.id}`;

  const response = NextResponse.redirect(newUrl, 308);
  response.headers.set('Cache-Control', 'private, no-store');

  return response;
}

async function route(request: NextRequest): Promise<NextResponse> {
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.next({ request: { headers: request.headers } });
  }

  const locale = pathLocale(request.nextUrl.pathname);

  if (!locale) {
    return redirectToLocale(request);
  }

  return (
    (await redirectPin(request, locale)) ??
    servePage(request, locale, await pageStatus(request, locale))
  );
}

export async function middleware(request: NextRequest) {
  const renewedCookies = await renewSession(request);
  const response = await route(request);

  for (const { name, value, options } of renewedCookies) {
    response.cookies.set(name, value, options);
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next|api|offline/|.*\\..*).*)',
    '/(en|ja)/:path*',
    '/api/v1/:path*'
  ]
};
