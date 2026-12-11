import {
  getMessaging,
  onRegistered,
  register,
  unregister
} from 'firebase/messaging';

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
