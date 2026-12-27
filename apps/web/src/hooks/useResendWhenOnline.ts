import { useEffect, useEffectEvent } from 'react';

export default function useResendWhenOnline(
  uid: string | null,
  resend: (uid: string) => void
) {
  const onOnline = useEffectEvent(resend);

  useEffect(() => {
    if (!uid) {
      return;
    }

    const send = () => {
      if (document.visibilityState === 'visible') {
        onOnline(uid);
      }
    };

    send();
    window.addEventListener('online', send);
    document.addEventListener('visibilitychange', send);

    return () => {
      window.removeEventListener('online', send);
      document.removeEventListener('visibilitychange', send);
    };
  }, [uid]);
}
