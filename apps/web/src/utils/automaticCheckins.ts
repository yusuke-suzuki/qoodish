export type Arrival = { requestKey: string; arrivedAt: string };

export type CheckinOutcome = 'recorded' | 'unconfirmed' | 'gone' | 'refused';

export type AutomaticCheckins = {
  pending: Set<number>;
  failed: Set<number>;
  gone: Set<number>;
  arrivals: Map<number, Arrival>;
  backoffs: Map<number, { rounds: number; until: number }>;
};

const UNANSWERED_BACKOFF_MS = [60_000, 120_000, 300_000, 600_000];

export function automaticCheckins(): AutomaticCheckins {
  return {
    pending: new Set(),
    failed: new Set(),
    gone: new Set(),
    arrivals: new Map(),
    backoffs: new Map()
  };
}

export function forgetCheckins(state: AutomaticCheckins): void {
  state.pending.clear();
  state.failed.clear();
  state.gone.clear();
  state.arrivals.clear();
  state.backoffs.clear();
}

export function releaseGoneCheckins(state: AutomaticCheckins): void {
  state.gone.clear();
}

export function beginCheckin(
  state: AutomaticCheckins,
  pinId: number,
  arrive: () => Arrival,
  { now, resend = false }: { now: number; resend?: boolean }
): Arrival | null {
  if (state.pending.has(pinId) || state.gone.has(pinId)) {
    return null;
  }

  if (!resend && (state.backoffs.get(pinId)?.until ?? 0) > now) {
    return null;
  }

  const arrival = state.arrivals.get(pinId) ?? arrive();

  state.pending.add(pinId);
  state.arrivals.set(pinId, arrival);

  return arrival;
}

export function settleCheckin(
  state: AutomaticCheckins,
  pinId: number,
  outcome: CheckinOutcome,
  now: number
): { reportFailure: boolean } {
  state.pending.delete(pinId);

  if (outcome === 'unconfirmed') {
    const rounds = (state.backoffs.get(pinId)?.rounds ?? 0) + 1;
    const delay =
      UNANSWERED_BACKOFF_MS[Math.min(rounds, UNANSWERED_BACKOFF_MS.length) - 1];

    state.backoffs.set(pinId, { rounds, until: now + delay });

    return { reportFailure: false };
  }

  state.arrivals.delete(pinId);
  state.backoffs.delete(pinId);

  if (outcome === 'gone') {
    state.gone.add(pinId);
  }

  if (outcome === 'recorded') {
    state.failed.delete(pinId);
    return { reportFailure: false };
  }

  if (state.failed.has(pinId)) {
    return { reportFailure: false };
  }

  state.failed.add(pinId);

  return { reportFailure: true };
}

export function unansweredArrivals(
  state: AutomaticCheckins,
  isOnMap: (pinId: number) => boolean
): number[] {
  const pinIds: number[] = [];

  for (const pinId of state.arrivals.keys()) {
    if (isOnMap(pinId)) {
      pinIds.push(pinId);
    } else {
      state.arrivals.delete(pinId);
      state.backoffs.delete(pinId);
    }
  }

  return pinIds;
}
