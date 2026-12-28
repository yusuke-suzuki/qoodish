import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Image, JourneyCheckin } from '@qoodish/api-contract';
import { buildCheckin } from '../test/journeys.ts';
import {
  apiFetch,
  apiRequests,
  failWith,
  resetServerActionMocks
} from '../test/serverActionMocks.ts';
import { imageIdsWith } from './journeyState.ts';

const buildImages = (...ids: number[]) => ids.map((id) => ({ id }) as Image);

const checkinOf = (etag: string, ...imageIds: number[]) =>
  buildCheckin(40, '2026-08-01T01:00:00Z', {
    etag,
    images: buildImages(...imageIds)
  });

function answerFrom(current: JourneyCheckin): void {
  apiFetch.mock.mockImplementation(async (_path, options) => {
    if (options?.method !== 'PUT') {
      return { data: { checkins: [current] }, error: null, status: 200 };
    }

    const { 'If-Match': ifMatch } = options.headers as Record<string, string>;

    return ifMatch === current.etag
      ? { data: current, error: null, status: 200 }
      : { data: null, error: 'Changed', status: 412 };
  });
}

const sentImageIds = () =>
  apiRequests()
    .filter(({ method }) => method === 'PUT')
    .map(({ body }) => (body as { image_ids: number[] }).image_ids);

beforeEach(resetServerActionMocks);

describe('reviseCheckin', () => {
  it('adds a photo to the ones added from another device', async () => {
    const { default: reviseCheckin } = await import('./reviseCheckin.ts');
    const current = checkinOf('"2"', 5, 6);
    answerFrom(current);

    const addPhoto = ({ images }: JourneyCheckin) => ({
      image_ids: imageIdsWith(images, 7)
    });

    const result = await reviseCheckin(11, checkinOf('"1"', 5), addPhoto);

    assert.deepEqual(result, { success: true, data: current });
    assert.deepEqual(sentImageIds(), [
      [5, 7],
      [5, 6, 7]
    ]);
  });

  it('answers the current check-in along with a refusal', async () => {
    const { default: reviseCheckin } = await import('./reviseCheckin.ts');
    const current = checkinOf('"2"', 5, 6, 7, 8);
    answerFrom(current);
    apiFetch.mock.mockImplementationOnce(
      async () => ({ data: null, error: 'Changed', status: 412 }),
      0
    );
    apiFetch.mock.mockImplementationOnce(
      async () => ({ data: null, error: 'Too many images', status: 422 }),
      2
    );

    assert.deepEqual(
      await reviseCheckin(11, checkinOf('"1"', 5), () => ({ image_ids: [] })),
      { success: false, data: current, error: 'Too many images' }
    );
  });

  it('answers the current check-in when the second request is lost', async () => {
    const { default: reviseCheckin } = await import('./reviseCheckin.ts');
    const current = checkinOf('"2"', 5, 6);
    answerFrom(current);
    apiFetch.mock.mockImplementationOnce(async () => {
      throw new Error('Failed to fetch');
    }, 2);

    const { success, data } = await reviseCheckin(
      11,
      checkinOf('"1"', 5),
      () => ({ image_ids: [] })
    );

    assert.deepEqual({ success, data }, { success: false, data: current });
  });

  it('reports the API error without trying again', async () => {
    const { default: reviseCheckin } = await import('./reviseCheckin.ts');
    failWith('Too many images', 422);

    assert.deepEqual(
      await reviseCheckin(11, checkinOf('"1"', 5), () => ({ image_ids: [] })),
      { success: false, error: 'Too many images' }
    );
    assert.equal(apiRequests().length, 1);
  });
});
