import type { NotificationGroup } from '@qoodish/api-contract';
import { use, useContext } from 'react';
import UnreadNotificationsContext from '../context/UnreadNotificationsContext.ts';
import type { CursorPage } from '../lib/api.ts';

export default function useUnreadNotifications(): CursorPage<NotificationGroup> {
  return use(useContext(UnreadNotificationsContext));
}
