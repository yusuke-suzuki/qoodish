'use client';

import type { ReactNode } from 'react';
import LeaveOnBlockContext from '../../context/LeaveOnBlockContext.ts';

type Props = {
  userIds: (number | null | undefined)[];
  children: ReactNode;
};

export default function LeaveOnBlock({ userIds, children }: Props) {
  return (
    <LeaveOnBlockContext
      value={userIds.filter((id): id is number => typeof id === 'number')}
    >
      {children}
    </LeaveOnBlockContext>
  );
}
