// Each write re-encrypts the whole trail on the server.
export const PATH_SYNC_INTERVAL_MS = 60 * 1000;

export type PathSyncState = {
  unsynced: boolean;
  sending: boolean;
  lastSyncedAt: number;
};

export function shouldSyncPath(
  state: PathSyncState,
  now: number,
  { immediate }: { immediate: boolean }
): boolean {
  if (!state.unsynced || state.sending) {
    return false;
  }

  return immediate || now - state.lastSyncedAt >= PATH_SYNC_INTERVAL_MS;
}
