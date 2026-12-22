import type { NotificationGroup } from '@qoodish/api-contract';

export function notificationGroupKey(notification: NotificationGroup): string {
  return [
    notification.key,
    notification.notifiable.type,
    notification.notifiable.id
  ].join(':');
}
