import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';

type Answer = { data: unknown; error: string | null; status: number };

const apiFetch = mock.fn(
  async (_path: string): Promise<Answer> => ({
    data: null,
    error: null,
    status: 204
  })
);

mock.module(new URL('./api.ts', import.meta.url).href, {
  namedExports: {
    apiFetch,
    apiFetchList: async () => [],
    assertApiAvailable: () => {}
  }
});

const journeys = () => import('./journeys.ts');

const answers = (list: unknown, detail: unknown) =>
  apiFetch.mock.mockImplementation(async (path: string) => ({
    data: path === '/me/journeys' ? list : detail,
    error: null,
    status: 200
  }));

beforeEach(() => {
  apiFetch.mock.resetCalls();
});

describe('getOpenJourneys', () => {
  it('reads each started, unfinished journey with what it recorded', async () => {
    const { getOpenJourneys } = await journeys();
    const detail = {
      id: 11,
      started_at: '2026-08-01T00:00:00Z',
      finished_at: null,
      checkins: []
    };

    answers(
      [
        { id: 11, started_at: '2026-08-01T00:00:00Z', finished_at: null },
        {
          id: 12,
          started_at: '2026-07-01T00:00:00Z',
          finished_at: '2026-07-01T05:00:00Z'
        },
        { id: 13, started_at: null, finished_at: null }
      ],
      detail
    );

    assert.deepEqual(await getOpenJourneys(), [detail]);
    assert.deepEqual(
      apiFetch.mock.calls.map(({ arguments: [path] }) => path),
      ['/me/journeys', '/me/journeys/11']
    );
  });

  it('leaves out a journey that ended between the two reads', async () => {
    const { getOpenJourneys } = await journeys();

    answers(
      [{ id: 11, started_at: '2026-08-01T00:00:00Z', finished_at: null }],
      {
        id: 11,
        started_at: '2026-08-01T00:00:00Z',
        finished_at: '2026-08-01T05:00:00Z'
      }
    );

    assert.deepEqual(await getOpenJourneys(), []);
  });

  it('gives null when a journey could not be read', async () => {
    const { getOpenJourneys } = await journeys();

    apiFetch.mock.mockImplementation(async (path: string) =>
      path === '/me/journeys'
        ? {
            data: [
              { id: 11, started_at: '2026-08-01T00:00:00Z', finished_at: null }
            ],
            error: null,
            status: 200
          }
        : { data: null, error: 'Unavailable', status: 503 }
    );

    assert.equal(await getOpenJourneys(), null);
  });

  it('gives null when the API gave no list', async () => {
    const { getOpenJourneys } = await journeys();

    apiFetch.mock.mockImplementation(async () => ({
      data: null,
      error: 'Forbidden',
      status: 403
    }));

    assert.equal(await getOpenJourneys(), null);
  });
});
