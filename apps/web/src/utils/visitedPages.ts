import { LOCALES, localePath } from './locales.ts';
import { isKeptOffline, VISITED_PAGES_CACHE } from './offline.ts';

async function updateVisitedPages(
  update: () => Promise<unknown>
): Promise<void> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) {
    return;
  }

  try {
    await update();
  } catch (error) {
    console.error('Failed to update the pages for offline reading:', error);
  }
}

export function keepVisitedPage(pathname: string): Promise<void> {
  return updateVisitedPages(async () => {
    if (!isKeptOffline(pathname)) {
      return;
    }

    const { active } = await navigator.serviceWorker.ready;

    active?.postMessage({
      type: 'CACHE_URLS',
      payload: {
        urlsToCache: [[pathname, { headers: { accept: 'text/html' } }]]
      }
    });
  });
}

export function forgetVisitedPage(path: string): Promise<void> {
  return updateVisitedPages(async () => {
    const cache = await caches.open(VISITED_PAGES_CACHE);

    await Promise.all(
      LOCALES.map((locale) => cache.delete(localePath(locale, path)))
    );
  });
}

export function forgetVisitedPages(): Promise<void> {
  return updateVisitedPages(() => caches.delete(VISITED_PAGES_CACHE));
}
