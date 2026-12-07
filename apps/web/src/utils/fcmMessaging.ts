import { getApp } from 'firebase/app';
import {
  getMessaging,
  onRegistered,
  register,
  unregister
} from 'firebase/messaging';

const LEGACY_DATABASE = 'firebase-messaging-database';
const LEGACY_TOKEN_STORE = 'firebase-messaging-store';

let registeredFid: string | null = null;
let listening = false;
const fidListeners = new Set<(fid: string) => void>();

// A Messaging instance holds a single onRegistered handler, so every caller
// shares this one instead of replacing another caller's. The SDK also calls it
// on its own when the installation ID rotates.
function listenForRegistrations() {
  if (listening) {
    return;
  }

  onRegistered(getMessaging(), (fid) => {
    registeredFid = fid;

    for (const listener of fidListeners) {
      listener(fid);
    }
  });
  listening = true;
}

export function onFcmRegistered(listener: (fid: string) => void): () => void {
  fidListeners.add(listener);

  return () => {
    fidListeners.delete(listener);
  };
}

export async function registerFcm(
  serviceWorkerRegistration: ServiceWorkerRegistration
): Promise<string> {
  listenForRegistrations();

  await register(getMessaging(), {
    serviceWorkerRegistration,
    vapidKey: process.env.NEXT_PUBLIC_VAPID_KEY
  });

  if (!registeredFid) {
    throw new Error('FCM registration delivered no FID');
  }

  return registeredFid;
}

export async function unregisterFcm(): Promise<void> {
  await unregister(getMessaging());
}

function openExistingDatabase(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);

    request.onupgradeneeded = () => {
      request.transaction?.abort();
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = (event) => {
      if (request.error?.name === 'AbortError') {
        event.preventDefault();
        resolve(null);
      } else {
        reject(request.error);
      }
    };
  });
}

function storedToken(request: IDBRequest<unknown>): Promise<string | null> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const details: unknown = request.result;

      resolve(
        typeof details === 'object' &&
          details !== null &&
          'token' in details &&
          typeof details.token === 'string'
          ? details.token
          : null
      );
    };
    request.onerror = () => {
      reject(request.error);
    };
  });
}

// register() drops the token that getToken() stored here without revoking it
// with FCM, so it has to be read before register() runs.
export async function legacyFcmToken(): Promise<string | null> {
  const appId = getApp().options.appId;
  const database = await openExistingDatabase(LEGACY_DATABASE);

  if (!appId || !database) {
    database?.close();
    return null;
  }

  try {
    if (!database.objectStoreNames.contains(LEGACY_TOKEN_STORE)) {
      return null;
    }

    return await storedToken(
      database
        .transaction(LEGACY_TOKEN_STORE)
        .objectStore(LEGACY_TOKEN_STORE)
        .get(appId)
    );
  } finally {
    database.close();
  }
}
