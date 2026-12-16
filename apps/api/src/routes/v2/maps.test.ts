import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { idsOf, send } from '../../test/client.ts';
import { ids, seedWorld } from '../../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
});

const invalid = (detail: string, key: string) => ({
  status: 422,
  body: {
    title: detail,
    status: 422,
    type: `tag:qoodish.com,2026:${key}`,
    detail
  }
});
const conflict = (detail: string, key: string) => ({
  status: 409,
  body: {
    title: detail,
    status: 409,
    type: `tag:qoodish.com,2026:${key}`,
    detail
  }
});

describe('GET /v2/maps', () => {
  it('counts the pins the viewer can see on each map listed by v1', async () => {
    for (const [uid, query] of [
      ['alice', ''],
      ['carol', ''],
      ['carol', '?recommend=true']
    ] as const) {
      const { body } = await send('GET', `/v2/maps${query}`, uid);
      const counts = await Promise.all(
        body.map(
          async (map: { id: number }) =>
            (await send('GET', `/maps/${map.id}/pins`, uid)).body.length
        )
      );

      if (query === '') {
        expect(body.map((map: { id: number }) => map.id)).toEqual(
          await idsOf('/maps', uid)
        );
      }
      expect(body.map((map: { pins_count: number }) => map.pins_count)).toEqual(
        counts
      );
    }
  });

  it('counts zero on a map without pins', async () => {
    const created = await send('POST', '/maps', 'carol', {
      name: 'Empty map',
      description: 'No pins yet.'
    });
    const { body } = await send('GET', '/v2/maps', 'carol');

    expect(body).toContainEqual(
      expect.objectContaining({ id: created.body.id, pins_count: 0 })
    );
  });
});

describe('POST /v2/maps/:mapId/journeys', () => {
  const create = (body: unknown, uid = 'alice', mapId: number = ids.ramen) =>
    send('POST', `/v2/maps/${mapId}/journeys`, uid, body);

  it('records a past journey with its period, beside an unfinished one', async () => {
    const planned = await create({});

    expect(planned).toMatchObject({
      status: 200,
      body: { map_id: ids.ramen, started_at: null, finished_at: null }
    });
    expect(await create({})).toEqual(
      conflict(
        'An unfinished journey already exists on this map.',
        'duplicate_unfinished_journey'
      )
    );

    const past = await create({
      started_at: '2026-05-01T09:00:00+09:00',
      finished_at: '2026-05-03 18:30:00Z'
    });

    expect(past).toMatchObject({
      status: 200,
      body: {
        map_id: ids.ramen,
        started_at: '2026-05-01T00:00:00.000000Z',
        finished_at: '2026-05-03T18:30:00.000000Z',
        milestones: [],
        checkins: [],
        encoded_path: null
      }
    });

    const checkIn = (checkedInAt: string) =>
      send('POST', `/me/journeys/${past.body.id}/checkins`, 'alice', {
        pin_id: ids.shoyu,
        checked_in_at: checkedInAt
      });

    expect((await checkIn('2026-05-02T12:00:00Z')).status).toBe(200);
    expect(await checkIn('2026-05-04T12:00:00Z')).toEqual(
      invalid(
        'The checkin time is outside the journey period.',
        'checkin_time_outside_journey_period'
      )
    );
    expect(await idsOf('/me/journeys', 'alice')).toEqual([
      planned.body.id,
      past.body.id
    ]);
  });

  it('rejects a period that is incomplete, reversed or in the future', async () => {
    const periodInvalid = invalid(
      'The journey must start before it finishes.',
      'journey_period_invalid'
    );

    expect(await create({ started_at: '2026-05-01T09:00:00Z' })).toEqual(
      periodInvalid
    );
    expect(
      await create({
        started_at: '2026-05-03T09:00:00Z',
        finished_at: '2026-05-01T09:00:00Z'
      })
    ).toEqual(periodInvalid);
    expect(
      await create({
        started_at: '2026-05-01T09:00:00Z',
        finished_at: '2026-05-01T09:00:00Z'
      })
    ).toEqual(periodInvalid);
    expect(
      await create({ started_at: 'yesterday', finished_at: '2026-05-01' })
    ).toEqual(periodInvalid);
    expect(
      await create({
        started_at: '2026-05-01T09:00:00Z',
        finished_at: '2999-01-01T00:00:00Z'
      })
    ).toEqual(
      invalid(
        'The journey cannot finish in the future.',
        'journey_period_in_future'
      )
    );
  });

  it('tolerates a client clock running a few minutes ahead', async () => {
    const minutesFromNow = (minutes: number) =>
      new Date(Date.now() + minutes * 60_000).toISOString();

    expect(
      (
        await create({
          started_at: minutesFromNow(-60),
          finished_at: minutesFromNow(2)
        })
      ).status
    ).toBe(200);
    expect(
      await create({
        started_at: minutesFromNow(-60),
        finished_at: minutesFromNow(10)
      })
    ).toEqual(
      invalid(
        'The journey cannot finish in the future.',
        'journey_period_in_future'
      )
    );
  });

  it('answers 404 for a map the viewer may not see', async () => {
    const period = {
      started_at: '2026-05-01T09:00:00Z',
      finished_at: '2026-05-02T09:00:00Z'
    };

    expect((await create(period, 'bob', ids.secret)).status).toBe(404);
    expect((await create(period, 'bob', 999)).status).toBe(404);
  });
});
