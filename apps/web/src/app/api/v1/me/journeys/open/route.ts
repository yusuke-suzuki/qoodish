import { NextResponse } from 'next/server';
import { getAuthToken } from '../../../../../../lib/apiRequest.ts';
import { getOpenJourneys } from '../../../../../../lib/journeys.ts';
import { staleSince } from '../../../../../../utils/journeyState.ts';

export async function GET() {
  if (!(await getAuthToken())) {
    return NextResponse.json({ detail: 'Unauthorized' }, { status: 401 });
  }

  const journeys = await getOpenJourneys();

  if (!journeys) {
    return NextResponse.json({ detail: 'Upstream error' }, { status: 502 });
  }

  const now = Date.now();

  return NextResponse.json(
    {
      journeys: journeys.map((journey) => ({
        journey,
        quietSince: staleSince(journey, now)
      }))
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
