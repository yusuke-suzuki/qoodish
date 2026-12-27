import type { PrecacheEntry, RuntimeCaching, SerwistPlugin } from 'serwist';
import {
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate
} from 'serwist';
import enMessages from '../dictionaries/en.json';
import jaMessages from '../dictionaries/ja.json';
import { LOCALES } from '../utils/locales.ts';
import { notificationMessageKey } from '../utils/notificationMessage.ts';
import {
  isKeptFor,
  isKeptOffline,
  offlinePath,
  offlinePathFor,
  VISITED_PAGES_CACHE
} from '../utils/offline.ts';
import { isForViewer, loadViewer } from '../utils/pushViewer.ts';

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
};

const en: Record<string, string> = enMessages;
const ja: Record<string, string> = jaMessages;

const I18n = {
  _locale: 'en',

  set locale(locale: string) {
    this._locale = locale;
  },

  get locale() {
    return this._locale;
  },

  t(key: string): string {
    switch (this._locale) {
      case 'ja':
      case 'ja-JP':
      case 'ja-jp':
        return ja[key] || en[key] || key;
      default:
        return en[key] || key;
    }
  }
};

interface NotificationData {
  key: string;
  notifiable_type: string;
  notifier_name: string;
  notifier_id: string;
  recipient_uid?: string;
  notifiable_id: string;
  notification_id: string;
  icon: string;
  click_action: string;
}

interface PushEventPayload {
  data: NotificationData;
}

const isDocumentRequest = (request: Request) =>
  request.destination === 'document';

const acceptsHtml = (request: Request) =>
  Boolean(request.headers.get('accept')?.startsWith('text/html'));

const withoutSearch = async ({ request }: { request: Request }) => {
  const { origin, pathname } = new URL(request.url);

  return `${origin}${pathname}`;
};

const ifForViewer = async (response: Response | undefined) => {
  if (!response) {
    return null;
  }

  const html = await response.clone().text();
  const viewer = await loadViewer();

  return isKeptFor(html, viewer?.uid ?? null) ? response : null;
};

const onlyForViewer: SerwistPlugin = {
  cacheWillUpdate: ({ response }) => ifForViewer(response),
  cacheDidUpdate: async ({ cacheName, request, newResponse }) => {
    if (await ifForViewer(newResponse)) {
      return;
    }

    const cache = await caches.open(cacheName);

    await cache.delete(request, { ignoreVary: true });
  },
  cachedResponseWillBeUsed: ({ cachedResponse }) => ifForViewer(cachedResponse)
};

const runtimeCaching: RuntimeCaching[] = [
  {
    matcher: ({ request, sameOrigin, url }) =>
      sameOrigin &&
      isKeptOffline(url.pathname) &&
      !url.searchParams.has('preview') &&
      acceptsHtml(request),
    handler: new NetworkFirst({
      cacheName: VISITED_PAGES_CACHE,
      networkTimeoutSeconds: 10,
      matchOptions: { ignoreVary: true },
      plugins: [
        { cacheKeyWillBeUsed: withoutSearch },
        onlyForViewer,
        new ExpirationPlugin({ maxEntries: 50, purgeOnQuotaError: true })
      ]
    })
  },
  {
    matcher: ({ request }) => isDocumentRequest(request),
    handler: new NetworkOnly()
  },
  {
    matcher: /^https:\/\/fonts\.googleapis\.com\/.*/,
    handler: new StaleWhileRevalidate({
      cacheName: 'google-fonts-stylesheets'
    })
  }
];

const eventToPayload = (e: PushEvent): PushEventPayload | null => {
  if (e?.data) {
    return e.data.json();
  }

  return null;
};

const notificationTitle = (_data: NotificationData): string => {
  return 'Qoodish';
};

const notificationBody = (data: NotificationData): string => {
  const message = I18n.t(
    notificationMessageKey(data.key, data.notifiable_type)
  );
  return `${data.notifier_name} ${message}`;
};

const notificationOptions = (data: NotificationData): NotificationOptions => {
  return {
    body: notificationBody(data),
    icon: data.icon,
    data: {
      click_action: data.click_action
    }
  };
};

const showNotificationForViewer = async (data: NotificationData) => {
  const viewer = await loadViewer().catch((error) => {
    console.error('[ServiceWorker] Failed to load the viewer:', error);
    return undefined;
  });

  if (!isForViewer(data.recipient_uid, viewer)) {
    return;
  }

  await self.registration.showNotification(
    notificationTitle(data),
    notificationOptions(data)
  );
};

self.addEventListener('push', (e: PushEvent) => {
  console.log('[ServiceWorker] Push message received:', e);

  const currentLocale = self.navigator.language;

  I18n.locale = currentLocale;
  console.log('[ServiceWorker] current locale:', I18n.locale);

  const payload = eventToPayload(e);

  const data = payload?.data;

  if (data) {
    e.waitUntil(showNotificationForViewer(data));
  }
});

self.addEventListener('notificationclick', (e: NotificationEvent) => {
  e.notification.close();
  const clickAction = e.notification.data?.click_action;
  if (clickAction) {
    e.waitUntil(self.clients.openWindow(clickAction));
  }
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
  fallbacks: {
    entries: LOCALES.map((locale) => ({
      url: offlinePath(locale),
      matcher: ({ request }) =>
        isDocumentRequest(request) &&
        offlinePathFor(request.url, self.navigator.languages) ===
          offlinePath(locale)
    }))
  }
});

serwist.addEventListeners();
