'use client';

import { useEffect } from 'react';
import reportClientError, {
  isNavigationSignal
} from '../../utils/reportClientError.ts';

export default function ClientErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      // A notFound() or redirect() thrown after the page began streaming
      // reaches React as a Suspense boundary the server could not finish, and
      // vinext reports it as an error although the boundary renders its
      // fallback.
      if (isNavigationSignal(event.error)) {
        event.preventDefault();
        return;
      }

      reportClientError(event.error ?? event.message, 'window');
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      reportClientError(event.reason, 'unhandledrejection');
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
}
