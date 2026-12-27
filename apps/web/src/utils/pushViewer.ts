import { VISITED_PAGES_CACHE } from './offline.ts';

const CACHE_NAME = 'qoodish-push-viewer';
const VIEWER_KEY = '/push-viewer';

type PushViewer = { uid: string | null };

let lastSave: Promise<void> = Promise.resolve();

export function saveViewerUid(uid: string | null): Promise<void> {
  const save = lastSave
    .catch(() => {})
    .then(async () => {
      const previous = await loadViewer().catch(() => undefined);

      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(
          VIEWER_KEY,
          Response.json({ uid } satisfies PushViewer)
        );
      } finally {
        if (previous?.uid !== uid) {
          await caches.delete(VISITED_PAGES_CACHE);
        }
      }
    });
  lastSave = save;
  return save;
}

export async function loadViewer(): Promise<PushViewer | undefined> {
  const cache = await caches.open(CACHE_NAME);
  const response = await cache.match(VIEWER_KEY);
  return response?.json();
}

export function isForViewer(
  recipientUid: string | undefined,
  viewer: PushViewer | undefined
): boolean {
  return (
    recipientUid === undefined ||
    viewer === undefined ||
    viewer.uid === recipientUid
  );
}
