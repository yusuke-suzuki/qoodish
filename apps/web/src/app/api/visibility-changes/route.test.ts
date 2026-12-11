import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';
import { visibilityChangeRequest } from '../../../lib/visibilityChanges.ts';

const expireTagsBeforeResponding = mock.fn<(tags: string[]) => void>();

mock.module(new URL('../../../lib/revalidate.ts', import.meta.url).href, {
  namedExports: { expireTagsBeforeResponding }
});

const { POST } = await import('./route.ts');

const change = {
  moderatable_type: 'Pin',
  moderatable_id: 5,
  moderatable_parent: null,
  target_author_id: 7,
  target_map_id: 3
};

beforeEach(() => {
  expireTagsBeforeResponding.mock.resetCalls();
});

describe('POST /api/visibility-changes', () => {
  it('expires the pages that show the content', async () => {
    const res = await POST(visibilityChangeRequest(change));

    assert.equal(res.status, 204);
    assert.deepEqual(
      expireTagsBeforeResponding.mock.calls.map((call) => call.arguments),
      [[['pin:5', 'pins', 'map:3', 'user:7', 'content']]]
    );
  });

  it('answers 404 to a request from outside the worker', async () => {
    const res = await POST(
      new Request('https://qoodish.com/api/visibility-changes', {
        method: 'POST',
        body: JSON.stringify(change)
      })
    );

    assert.equal(res.status, 404);
    assert.equal(expireTagsBeforeResponding.mock.callCount(), 0);
  });

  it('answers 400 to a body that is not a change', async () => {
    for (const body of [undefined, {}, { ...change, moderatable_id: 'x' }]) {
      assert.equal((await POST(visibilityChangeRequest(body))).status, 400);
    }

    assert.equal(expireTagsBeforeResponding.mock.callCount(), 0);
  });
});
