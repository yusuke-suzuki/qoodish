'use client';

import { Notifications } from '@mui/icons-material';
import {
  Avatar,
  AvatarGroup,
  IconButton,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  Typography
} from '@mui/material';
import type { NotificationGroup } from '@qoodish/api-contract';
import { useContext, useEffect, useEffectEvent, useRef } from 'react';
import { markNotificationAsRead } from '../../actions/notifications.ts';
import AuthContext from '../../context/AuthContext.ts';
import useCountLabel from '../../hooks/useCountLabel.ts';
import useDictionary from '../../hooks/useDictionary.ts';
import useRelativeTime from '../../hooks/useRelativeTime.ts';
import { notificationMessageKey } from '../../utils/notificationMessage.ts';
import sleep from '../../utils/sleep.ts';
import AuthorAvatar from '../common/AuthorAvatar.tsx';
import Link from '../common/Link.tsx';
import NoContents from '../common/NoContents.tsx';

type Props = {
  notifications: NotificationGroup[];
  onReadNotifications: () => void;
  onNotificationClick?: () => void;
};

const NotificationList = ({
  notifications,
  onReadNotifications,
  onNotificationClick
}: Props) => {
  const dictionary = useDictionary();
  const countLabel = useCountLabel();
  const formatRelativeTime = useRelativeTime();

  const message = (notification: NotificationGroup) => {
    const messageKey = notificationMessageKey(
      notification.key,
      notification.notifiable.type
    );
    const othersCount = notification.notifiers_count - 1;

    return othersCount > 0
      ? countLabel(`${messageKey} others`, othersCount)
      : dictionary[messageKey];
  };

  const { authenticated } = useContext(AuthContext);

  const unreadIds = notifications
    .filter((notification) => !notification.read)
    .map((notification) => notification.id);
  const unreadKey = unreadIds.join(',');

  const claimedIdsRef = useRef(new Set<number>());

  const notifyRead = useEffectEvent(onReadNotifications);

  const markUnread = useEffectEvent(async () => {
    const ids = unreadIds.filter((id) => !claimedIdsRef.current.has(id));

    if (ids.length < 1) {
      return;
    }

    for (const id of ids) {
      claimedIdsRef.current.add(id);
    }

    const results = await Promise.allSettled(
      ids.map((id) => markNotificationAsRead(id))
    );

    const marked = results.map((result, index) => {
      const succeeded = result.status === 'fulfilled' && result.value.success;

      if (!succeeded) {
        claimedIdsRef.current.delete(ids[index]);
      }

      return succeeded;
    });

    if (marked.includes(true)) {
      await sleep(3000);
      notifyRead();
    }

    const rejected = results.find((result) => result.status === 'rejected');

    if (rejected) {
      throw rejected.reason;
    }
  });

  useEffect(() => {
    if (authenticated && unreadKey !== '') {
      markUnread();
    }
  }, [authenticated, unreadKey]);

  if (notifications.length < 1) {
    return (
      <NoContents
        icon={Notifications}
        message={dictionary['no notifications']}
      />
    );
  }

  return (
    <>
      {notifications.map((notification) => (
        <ListItemButton
          key={notification.id}
          href={notification.click_action}
          onClick={onNotificationClick}
          selected={!notification.read}
          LinkComponent={Link}
          dense
        >
          <ListItemAvatar>
            {notification.notifiers.length > 1 ? (
              <AvatarGroup spacing="small">
                {notification.notifiers.map((notifier) => (
                  <Avatar
                    key={notifier.id}
                    src={notifier.image?.avatar}
                    alt={notifier.name}
                    slotProps={{
                      img: {
                        loading: 'lazy'
                      }
                    }}
                  />
                ))}
              </AvatarGroup>
            ) : (
              <AuthorAvatar author={notification.notifier} />
            )}
          </ListItemAvatar>
          <ListItemText
            primary={
              <Typography variant="subtitle1">
                <strong>{notification.notifier.name}</strong>
                {` ${message(notification)}`}
              </Typography>
            }
            secondary={
              <Typography
                variant="subtitle1"
                sx={{
                  color: 'text.secondary'
                }}
              >
                {formatRelativeTime(notification.created_at)}
              </Typography>
            }
            disableTypography
          />
          {notification.notifiable.image && (
            <IconButton
              href={notification.click_action}
              LinkComponent={Link}
              title={dictionary.detail}
              aria-label={dictionary.detail}
            >
              <Avatar
                src={notification.notifiable.image.avatar}
                variant="rounded"
                slotProps={{
                  img: {
                    loading: 'lazy'
                  }
                }}
              />
            </IconButton>
          )}
        </ListItemButton>
      ))}
    </>
  );
};

export default NotificationList;
