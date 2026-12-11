import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';
import { isDispatched } from './lib/visibilityChanges.ts';

const vinextFetch =
  mock.fn<
    (request: Request, env: unknown, ctx: unknown) => Promise<Response>
  >();

mock.module('vinext/server/fetch-handler', {
  defaultExport: { fetch: vinextFetch }
});

const { default: worker } = await import('./worker.ts');

function message(body: unknown) {
  return { body, ack: mock.fn(), retry: mock.fn() };
}

function answer(status: number) {
  vinextFetch.mock.mockImplementation(
    async () => new Response(null, { status })
  );
}

beforeEach(() => {
  vinextFetch.mock.resetCalls();
});

describe('worker', () => {
  it('serves requests with the app', async () => {
    answer(200);
    const request = new Request('https://qoodish.com/');
    const ctx = {};

    assert.equal((await worker.fetch(request, {}, ctx as never)).status, 200);
    assert.deepEqual(vinextFetch.mock.calls[0]?.arguments, [request, {}, ctx]);
  });

  it('hands each change to the app and acknowledges it once expired', async () => {
    answer(204);
    const first = message({ moderatable_type: 'Pin', moderatable_id: 5 });
    const second = message({ moderatable_type: 'Map', moderatable_id: 3 });

    await worker.queue({ messages: [first, second] }, {}, {} as never);

    const requests = vinextFetch.mock.calls.map((call) => call.arguments[0]);

    assert.deepEqual(
      await Promise.all(requests.map((request) => request.json())),
      [first.body, second.body]
    );
    assert.equal(requests.every(isDispatched), true);
    assert.equal(first.ack.mock.callCount(), 1);
    assert.equal(second.ack.mock.callCount(), 1);
  });

  it('drops a change the app cannot read', async () => {
    answer(400);
    const malformed = message({ moderatable_type: 'Place' });
    const error = mock.method(console, 'error', () => {});

    try {
      await worker.queue({ messages: [malformed] }, {}, {} as never);
    } finally {
      error.mock.restore();
    }

    assert.equal(malformed.ack.mock.callCount(), 1);
    assert.equal(malformed.retry.mock.callCount(), 0);
  });

  it('retries a change the app failed to expire', async () => {
    answer(500);
    const failed = message({ moderatable_type: 'Pin', moderatable_id: 5 });

    await worker.queue({ messages: [failed] }, {}, {} as never);

    assert.equal(failed.ack.mock.callCount(), 0);
    assert.deepEqual(failed.retry.mock.calls[0]?.arguments, [
      { delaySeconds: 60 }
    ]);
  });

  it('retries a change and moves on when the app throws', async () => {
    vinextFetch.mock.mockImplementation(async () => {
      throw new Error('store unavailable');
    });
    const failed = message({ moderatable_type: 'Pin', moderatable_id: 5 });
    const next = message({ moderatable_type: 'Map', moderatable_id: 3 });
    const error = mock.method(console, 'error', () => {});

    try {
      await worker.queue({ messages: [failed, next] }, {}, {} as never);
    } finally {
      error.mock.restore();
    }

    assert.equal(failed.retry.mock.callCount(), 1);
    assert.equal(next.retry.mock.callCount(), 1);
    assert.equal(vinextFetch.mock.callCount(), 2);
  });
});
