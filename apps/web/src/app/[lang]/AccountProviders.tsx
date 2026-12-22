'use client';

import type { NotificationGroup, Profile } from '@qoodish/api-contract';
import type { ReactNode } from 'react';
import ProfileContext from '../../context/ProfileContext.ts';
import UnreadNotificationsContext from '../../context/UnreadNotificationsContext.ts';
import type { CursorPage } from '../../lib/api.ts';

type Props = {
  profilePromise: Promise<Profile | null>;
  unreadNotificationsPromise: Promise<CursorPage<NotificationGroup>>;
  children: ReactNode;
};

export default function AccountProviders({
  profilePromise,
  unreadNotificationsPromise,
  children
}: Props) {
  return (
    <ProfileContext.Provider value={profilePromise}>
      <UnreadNotificationsContext.Provider value={unreadNotificationsPromise}>
        {children}
      </UnreadNotificationsContext.Provider>
    </ProfileContext.Provider>
  );
}
