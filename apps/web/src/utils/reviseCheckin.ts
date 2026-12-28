import type { JourneyCheckin } from '@qoodish/api-contract';
import { type CheckinParams, updateCheckin } from '../actions/journeys.ts';

export default async function reviseCheckin(
  journeyId: number,
  checkin: JourneyCheckin,
  paramsFor: (latest: JourneyCheckin) => CheckinParams
): ReturnType<typeof updateCheckin> {
  const result = await updateCheckin(
    journeyId,
    checkin.id,
    paramsFor(checkin),
    checkin
  );

  if (result.success || !result.data || result.data.etag === checkin.etag) {
    return result;
  }

  const { data: current } = result;
  const retried = await reviseCheckin(journeyId, current, paramsFor).catch(
    () => ({ ...result, error: undefined })
  );

  return { ...retried, data: retried.data ?? current };
}
