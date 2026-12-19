'use client';

import { use, useEffect, useEffectEvent } from 'react';

type Props = {
  unregisteredPromise: Promise<boolean>;
  signedIn: boolean;
  onUnregistered: () => void;
};

export default function UnregisteredAccountCheck({
  unregisteredPromise,
  signedIn,
  onUnregistered
}: Props) {
  const unregistered = use(unregisteredPromise);
  const report = useEffectEvent(onUnregistered);

  useEffect(() => {
    if (signedIn && unregistered) {
      report();
    }
  }, [signedIn, unregistered]);

  return null;
}
