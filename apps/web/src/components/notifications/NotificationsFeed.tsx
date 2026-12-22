'use client';
import { Button, List } from '@mui/material';
import type { NotificationGroup } from '@qoodish/api-contract';
import { useParams, useRouter } from 'next/navigation';
import { enqueueSnackbar } from 'notistack';
import { useState, useTransition } from 'react';
import { fetchMoreNotifications } from '../../actions/notifications.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useLoadMoreOnVisible from '../../hooks/useLoadMoreOnVisible.ts';
import { notificationGroupKey } from '../../utils/notificationGroupKey.ts';
import NotificationList from './NotificationList.tsx';

type Props = {
  notifications: NotificationGroup[];
  nextCursor: string | null;
};

function uniqueGroups(notifications: NotificationGroup[]) {
  return notifications.filter(
    (notification, index) =>
      notifications.findIndex(
        (other) =>
          notificationGroupKey(other) === notificationGroupKey(notification)
      ) === index
  );
}

export default function NotificationsFeed({
  notifications,
  nextCursor
}: Props) {
  const router = useRouter();
  const dictionary = useDictionary();
  const { lang } = useParams<{ lang: string }>();

  const [firstPage, setFirstPage] = useState(notifications);
  const [moreNotifications, setMoreNotifications] = useState<
    NotificationGroup[]
  >([]);
  const [moreCursor, setMoreCursor] = useState<string | null>();
  const [isPending, startTransition] = useTransition();

  if (notifications !== firstPage) {
    setFirstPage(notifications);

    if (moreCursor !== undefined) {
      setMoreNotifications((prev) => uniqueGroups([...firstPage, ...prev]));
    }
  }

  const cursor = moreCursor === undefined ? nextCursor : moreCursor;
  const shown = uniqueGroups([...notifications, ...moreNotifications]);

  const handleReadNotifications = () => {
    router.refresh();
  };

  const loadMore = () => {
    if (!cursor || isPending) {
      return;
    }

    startTransition(async () => {
      try {
        const page = await fetchMoreNotifications(lang, cursor);
        setMoreNotifications((prev) => [...prev, ...page.items]);
        setMoreCursor(page.nextCursor);
      } catch {
        enqueueSnackbar(dictionary['load more failed'], { variant: 'error' });
      }
    });
  };

  const loadMoreRef = useLoadMoreOnVisible<HTMLButtonElement>(
    loadMore,
    !!cursor && !isPending,
    cursor
  );

  return (
    <List>
      <NotificationList
        notifications={shown}
        onReadNotifications={handleReadNotifications}
      />
      {cursor && (
        <Button
          ref={loadMoreRef}
          onClick={loadMore}
          color="secondary"
          loading={isPending}
          fullWidth
        >
          {dictionary['load more']}
        </Button>
      )}
    </List>
  );
}
