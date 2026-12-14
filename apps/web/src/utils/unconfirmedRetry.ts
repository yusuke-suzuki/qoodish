export type Confirmable = { unconfirmed?: boolean };

export async function retryUnconfirmed<T extends Confirmable>(
  attempt: () => Promise<T>,
  {
    delays,
    stopped,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  }: {
    delays: readonly number[];
    stopped: () => boolean;
    wait?: (ms: number) => Promise<void>;
  }
): Promise<T> {
  let result = await attempt();

  for (const delay of delays) {
    if (!result.unconfirmed || stopped()) {
      return result;
    }

    await wait(delay);

    if (stopped()) {
      return result;
    }

    result = await attempt();
  }

  return result;
}
