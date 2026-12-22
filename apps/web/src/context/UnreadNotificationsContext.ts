import type { NotificationGroup } from '@qoodish/api-contract';
import { createContext } from 'react';
import type { CursorPage } from '../lib/api.ts';

const UnreadNotificationsContext = createContext<
  Promise<CursorPage<NotificationGroup>>
>(Promise.resolve({ items: [], nextCursor: null }));

export default UnreadNotificationsContext;
