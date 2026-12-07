import { useContext, useEffect, useEffectEvent, useState } from 'react';
import { unregisterDevice } from '../actions/devices.ts';
import {
  registerPushRegistration,
  unregisterPushRegistration
} from '../actions/pushRegistrations.ts';
import AuthContext from '../context/AuthContext.ts';
import {
  legacyFcmToken,
  onFcmRegistered,
  registerFcm,
  unregisterFcm
} from '../utils/fcmMessaging.ts';

export function usePushManager(registration: ServiceWorkerRegistration | null) {
  const [subscription, setSubscription] = useState<PushSubscription | null>(
    null
  );

  const { authenticated, isLoading, addSignOutCleanup } =
    useContext(AuthContext);

  const [fid, setFid] = useState<string | null>(null);

  const registerSignOutCleanup = useEffectEvent(addSignOutCleanup);

  useEffect(() => {
    if (!fid) {
      return;
    }

    return registerSignOutCleanup(async () => {
      const { success, error } = await unregisterPushRegistration(fid);

      if (!success) {
        console.error('Failed to remove push registration', error);
      }
    });
  }, [fid]);

  const subscribe = async () => {
    if (!registration) {
      throw new Error('Service worker is not registered');
    }

    // register() skips FCM when its stored FID is under a week old, even if
    // the push subscription behind it has been replaced since.
    await unregisterFcm().catch((error) => {
      console.warn('Failed to unregister from FCM', error);
    });

    const sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: process.env.NEXT_PUBLIC_VAPID_KEY
    });

    setSubscription(sub);
  };

  const unsubscribe = async () => {
    if (!subscription || isLoading) {
      return false;
    }

    const successful = await subscription.unsubscribe();

    if (!successful) {
      console.warn('Push subscription was already inactive');
    }

    // The server would otherwise keep sending to an FID no browser holds.
    if (fid) {
      const { success, error } = await unregisterPushRegistration(fid);

      if (!success) {
        console.error('Failed to remove push registration', error);
        return false;
      }

      await unregisterFcm().catch((error) => {
        console.warn('Failed to unregister from FCM', error);
      });
    }

    setSubscription(null);
    setFid(null);

    return true;
  };

  useEffect(() => {
    if (authenticated || isLoading || !subscription) {
      return;
    }

    let cancelled = false;
    const subscriptionToRemove = subscription;

    // The browser-side unsubscribe cannot be cancelled, so once it settles
    // the state must drop the removed subscription even after cleanup ran;
    // the identity check keeps a newer subscription intact.
    subscriptionToRemove
      .unsubscribe()
      .then((successful) => {
        if (!successful) {
          console.warn('Push subscription was already inactive');
        }

        setSubscription((current) =>
          current === subscriptionToRemove ? null : current
        );
        setFid(null);
      })
      .catch((error) => {
        if (!cancelled) {
          console.error('Failed to unsubscribe push subscription', error);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authenticated, isLoading, subscription]);

  useEffect(() => {
    // Signing out does not change the FID, so without this guard an FID
    // resolved just before sign-out would still be registered against the
    // session that just ended.
    if (!fid || !authenticated) {
      return;
    }

    const persistFid = async () => {
      const { success, error } = await registerPushRegistration(fid);

      if (!success) {
        console.error('Failed to send push registration', error);
      }
    };

    persistFid().catch((error) => {
      console.error('Failed to send push registration', error);
    });
  }, [fid, authenticated]);

  useEffect(() => {
    if (!subscription || !registration || !authenticated) {
      return;
    }

    let cancelled = false;
    const stopListening = onFcmRegistered((registeredFid) => {
      if (!cancelled) {
        setFid(registeredFid);
      }
    });

    const registerWithFcm = async () => {
      // Both the legacy token and the FID reach this browser, so the token
      // has to leave the server before the FID joins it.
      const legacyToken = await legacyFcmToken();

      if (legacyToken) {
        const { success, error } = await unregisterDevice(legacyToken);

        if (!success) {
          throw new Error(`Failed to remove registration token: ${error}`);
        }
      }

      const registeredFid = await registerFcm(registration);

      if (!cancelled) {
        setFid(registeredFid);
      }
    };

    registerWithFcm().catch((error) => {
      if (!cancelled) {
        console.error('Failed to register with FCM', error);
      }
    });

    return () => {
      cancelled = true;
      stopListening();
    };
  }, [subscription, registration, authenticated]);

  useEffect(() => {
    if (!registration || !authenticated) {
      return;
    }

    let cancelled = false;

    const initPushStatus = async () => {
      const sub = await registration.pushManager.getSubscription();

      if (!cancelled) {
        // The lookup only seeds the initial state, so it must not undo a
        // subscription the user created while it was still in flight;
        // neither the registration nor the session changes then, which
        // leaves the cleanup above unable to catch it.
        setSubscription((current) => current ?? sub);
      }
    };

    initPushStatus().catch((error) => {
      if (!cancelled) {
        console.error('Failed to get push subscription', error);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [registration, authenticated]);

  return {
    subscribe: subscribe,
    unsubscribe: unsubscribe,
    isSubscribed: !!subscription
  };
}
