import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { VISITED_PAGES_CACHE } from './offline.ts';
import { isForViewer, loadViewer, saveViewerUid } from './pushViewer.ts';

let beforePut: () => Promise<void> = async () => {};

function installCaches() {
  const stores = new Map<string, Map<string, Response>>();
  beforePut = async () => {};

  globalThis.caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);

      return {
        put: async (key: string, response: Response) => {
          await beforePut();
          store.set(key, response);
        },
        match: async (key: string) => store.get(key)?.clone()
      };
    },
    has: async (name: string) => stores.has(name),
    delete: async (name: string) => stores.delete(name)
  } as unknown as CacheStorage;
}

describe('pushViewer', () => {
  beforeEach(installCaches);

  it('loads nothing before a viewer is saved', async () => {
    assert.equal(await loadViewer(), undefined);
  });

  it('round-trips the signed-in uid and a sign-out', async () => {
    await saveViewerUid('alice');
    assert.deepEqual(await loadViewer(), { uid: 'alice' });

    await saveViewerUid(null);
    assert.deepEqual(await loadViewer(), { uid: null });
  });

  it('forgets the visited pages when the viewer changes', async () => {
    await saveViewerUid('alice');
    await caches.open(VISITED_PAGES_CACHE);

    await saveViewerUid('alice');
    assert.equal(await caches.has(VISITED_PAGES_CACHE), true);

    await saveViewerUid(null);
    assert.equal(await caches.has(VISITED_PAGES_CACHE), false);
  });

  it('names the new viewer before it forgets the visited pages', async () => {
    await saveViewerUid('alice');

    const forget = caches.delete;
    let viewerWhenForgotten: unknown;
    caches.delete = async (name) => {
      viewerWhenForgotten = await loadViewer();
      return forget(name);
    };

    await saveViewerUid(null);
    assert.deepEqual(viewerWhenForgotten, { uid: null });
  });

  it('forgets the visited pages when the viewer cannot be saved', async () => {
    await saveViewerUid('alice');
    await caches.open(VISITED_PAGES_CACHE);
    beforePut = () => Promise.reject(new Error('The storage is full.'));

    await assert.rejects(saveViewerUid(null));
    assert.equal(await caches.has(VISITED_PAGES_CACHE), false);
  });

  it('keeps the last of overlapping saves', async () => {
    const { promise: firstPutHeld, resolve: releaseFirstPut } =
      Promise.withResolvers<void>();
    let puts = 0;
    beforePut = async () => {
      puts += 1;
      if (puts === 1) {
        await firstPutHeld;
      }
    };

    const saves = Promise.all([saveViewerUid('alice'), saveViewerUid(null)]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseFirstPut();
    await saves;

    assert.deepEqual(await loadViewer(), { uid: null });
  });
});

describe('isForViewer', () => {
  it('shows a notification addressed to the viewer', () => {
    assert.equal(isForViewer('alice', { uid: 'alice' }), true);
  });

  it('drops a notification addressed to someone else', () => {
    assert.equal(isForViewer('alice', { uid: 'bob' }), false);
  });

  it('drops a notification once the viewer has signed out', () => {
    assert.equal(isForViewer('alice', { uid: null }), false);
  });

  it('shows a notification when no viewer has been saved yet', () => {
    assert.equal(isForViewer('alice', undefined), true);
  });

  it('shows a notification that names no recipient', () => {
    assert.equal(isForViewer(undefined, { uid: 'bob' }), true);
  });
});
