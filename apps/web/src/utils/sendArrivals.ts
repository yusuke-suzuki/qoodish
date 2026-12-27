import type { JourneyCheckin } from '@qoodish/api-contract';
import { addCheckin } from '../actions/journeys.ts';
import { forgetArrival, loadArrivals } from './checkinArrivalStorage.ts';

export default async function sendArrivals(
  uid: string,
  journeyId: number,
  onRecorded?: (checkin: JourneyCheckin) => void
): Promise<void> {
  for (const [pinId, arrival] of loadArrivals(uid, journeyId)) {
    const { data, unconfirmed } = await addCheckin(
      journeyId,
      pinId,
      arrival
    ).catch(() => ({ data: null, unconfirmed: true }));

    if (unconfirmed) {
      continue;
    }

    forgetArrival(uid, journeyId, pinId, arrival);

    if (data) {
      onRecorded?.(data);
    }
  }
}
