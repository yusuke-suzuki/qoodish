export type Arrival = { requestKey: string; arrivedAt: string };

export type CheckinOutcome = 'recorded' | 'unconfirmed' | 'gone' | 'refused';

export type AutomaticCheckins = {
  pending: Set<number>;
  failed: Set<number>;
  gone: Set<number>;
  arrivals: Map<number, Arrival>;
};

export function automaticCheckins(): AutomaticCheckins {
  return {
    pending: new Set(),
    failed: new Set(),
    gone: new Set(),
    arrivals: new Map()
  };
}

export function forgetCheckins(state: AutomaticCheckins): void {
  state.pending.clear();
  state.failed.clear();
  state.gone.clear();
  state.arrivals.clear();
}

export function releaseGoneCheckins(state: AutomaticCheckins): void {
  state.gone.clear();
}

export function beginCheckin(
  state: AutomaticCheckins,
  pinId: number,
  arrive: () => Arrival
): Arrival | null {
  if (state.pending.has(pinId) || state.gone.has(pinId)) {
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
  outcome: CheckinOutcome
): { reportFailure: boolean } {
  state.pending.delete(pinId);

  if (outcome !== 'unconfirmed') {
    state.arrivals.delete(pinId);
  }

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
    }
  }

  return pinIds;
}
