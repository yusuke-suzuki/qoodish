import type { NotificationGroup } from '@qoodish/api-contract';
import type { ReactNode } from 'react';
import AuthProvider from '../../components/auth/AuthProvider.tsx';
import PushSubscriptionSync from '../../components/auth/PushSubscriptionSync.tsx';
import QuietJourneyNotice from '../../components/journeys/QuietJourneyNotice.tsx';
import TermsRevisionNotice from '../../components/legal/TermsRevisionNotice.tsx';
import VisitedPages from '../../components/offline/VisitedPages.tsx';
import type { CursorPage } from '../../lib/api.ts';
import { getServerAuthState } from '../../lib/auth.ts';
import { getMyAccount, getNotifications } from '../../lib/users.ts';
import { pendingTermsRevision } from '../../utils/getLegalDocument.ts';
import AccountProviders from './AccountProviders.tsx';

type Props = {
  children: ReactNode;
  lang: string;
};

export default async function SessionProviders({ children, lang }: Props) {
  const { authenticated, pending, uid, token } = await getServerAuthState();
  const accountPromise = getMyAccount(lang, authenticated ? token : undefined);
  const profilePromise = accountPromise.then(({ profile }) => profile);
  const unregisteredPromise = accountPromise.then(
    ({ unregistered }) => unregistered
  );
  // The bell is chrome, drawn above every error boundary: an outage there
  // must cost the unread count, not the page.
  const noNotifications: CursorPage<NotificationGroup> = {
    items: [],
    nextCursor: null
  };
  const unreadNotificationsPromise = authenticated
    ? getNotifications(lang, { read: false }).catch(() => noNotifications)
    : Promise.resolve(noNotifications);

  return (
    <AuthProvider
      unregisteredPromise={unregisteredPromise}
      serverAuthenticated={authenticated}
      serverPending={pending}
      serverUid={uid ?? null}
    >
      <AccountProviders
        profilePromise={profilePromise}
        unreadNotificationsPromise={unreadNotificationsPromise}
      >
        <PushSubscriptionSync />
        <VisitedPages />
        <TermsRevisionNotice effectiveOn={pendingTermsRevision()} />
        <QuietJourneyNotice />
        {children}
      </AccountProviders>
    </AuthProvider>
  );
}
