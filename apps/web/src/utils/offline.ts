import {
  type Locale,
  pathLocale,
  preferredLocale,
  splitLocalePath
} from './locales.ts';

export const VISITED_PAGES_CACHE = 'visited-pages';

export const OFFLINE_VIEWER_META = 'offline-viewer';

const KEPT_PATH = /^(?:|\/journeys|\/(?:journeys|chapters)\/\d+)$/;

export function isKeptOffline(pathname: string): boolean {
  const { locale, path } = splitLocalePath(pathname);

  return locale !== null && KEPT_PATH.test(path);
}

export function isKeptFor(html: string, uid: string | null): boolean {
  return html.includes(
    `<meta name="${OFFLINE_VIEWER_META}" content="${uid ?? ''}"`
  );
}

export function offlinePath(locale: Locale): string {
  return `/offline/${locale}`;
}

export function offlinePathFor(
  requestUrl: string,
  browserLanguages: readonly string[]
): string {
  return offlinePath(
    pathLocale(new URL(requestUrl).pathname) ??
      preferredLocale(browserLanguages.join(','))
  );
}
