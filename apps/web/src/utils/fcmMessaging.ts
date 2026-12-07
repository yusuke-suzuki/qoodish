import {
  getMessaging,
  onRegistered,
  register,
  unregister
} from 'firebase/messaging';

let registeredFid: string | null = null;
let listening = false;
let lastOperation: Promise<unknown> = Promise.resolve();
const fidListeners = new Set<(fid: string) => void>();

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const next = lastOperation.catch(() => {}).then(operation);
  lastOperation = next;
  return next;
}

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

export function registerFcm(
  serviceWorkerRegistration: ServiceWorkerRegistration
): Promise<string> {
  return serialize(async () => {
    listenForRegistrations();
    registeredFid = null;

    await register(getMessaging(), {
      serviceWorkerRegistration,
      vapidKey: process.env.NEXT_PUBLIC_VAPID_KEY
    });

    if (!registeredFid) {
      throw new Error('FCM registration delivered no FID');
    }

    return registeredFid;
  });
}

export function unregisterFcm(): Promise<void> {
  return serialize(async () => {
    await unregister(getMessaging());
    registeredFid = null;
  });
}
