import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  apiRequests,
  expiredTags,
  failWith,
  recordedEvents,
  resetServerActionMocks,
  respondWith,
  revalidatedTags
} from '../test/serverActionMocks.ts';

const actions = () => import('./pins.ts');

const params = {
  name: 'Kissa',
  comment: 'Great toast',
  latitude: 35.68,
  longitude: 139.76,
  google_place_id: 'ChIJ-kissa',
  image_ids: [1, 2],
  property_option_ids: [5]
};

const pin = {
  id: 3,
  map: { id: 2 },
  notes: [{ author: { id: 9 } }, { author: { id: 4 } }]
};

beforeEach(resetServerActionMocks);

describe('createPin', () => {
  it('creates the pin on the map, refreshes lists and records it', async () => {
    const { createPin } = await actions();
    respondWith(pin, 201);

    const result = await createPin(2, params);

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      { path: '/maps/2/pins', method: 'POST', body: params }
    ]);
    assert.deepEqual(revalidatedTags(), ['map:2', 'pins', 'user:9', 'user:4']);
    assert.deepEqual(recordedEvents(), [
      { name: 'create_pin', params: { map_id: 2 } }
    ]);
  });

  it('reports the API error without side effects', async () => {
    const { createPin } = await actions();
    failWith('Name is required', 422);

    const result = await createPin(2, { ...params, name: '' });

    assert.deepEqual(result, { success: false, error: 'Name is required' });
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('updatePin', () => {
  const placeParams = {
    name: 'Kissa',
    latitude: 35.68,
    longitude: 139.76,
    google_place_id: null,
    property_option_ids: [5]
  };

  it('updates the place and refreshes its map and the note writers', async () => {
    const { updatePin } = await actions();
    respondWith(pin);

    const result = await updatePin(3, placeParams);

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3', method: 'PATCH', body: placeParams }
    ]);
    assert.deepEqual(expiredTags(), [
      'pin:3',
      'pins',
      'map:2',
      'user:9',
      'user:4'
    ]);
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { updatePin } = await actions();
    failWith();

    assert.deepEqual(await updatePin(3, placeParams), {
      success: false,
      error: 'Forbidden'
    });
    assert.deepEqual(expiredTags(), []);
  });
});

describe('updatePinPropertyOptions', () => {
  it('retags the pin on its map and refreshes its map and the note writers', async () => {
    const { updatePinPropertyOptions } = await actions();
    respondWith(pin);

    const result = await updatePinPropertyOptions(2, 3, [11, 12]);

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      {
        path: '/maps/2/pins/3/property_options',
        method: 'PUT',
        body: { property_option_ids: [11, 12] }
      }
    ]);
    assert.deepEqual(expiredTags(), [
      'pin:3',
      'pins',
      'map:2',
      'user:9',
      'user:4'
    ]);
    assert.deepEqual(revalidatedTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { updatePinPropertyOptions } = await actions();
    failWith();

    assert.deepEqual(await updatePinPropertyOptions(2, 3, []), {
      success: false,
      error: 'Forbidden'
    });
    assert.deepEqual(expiredTags(), []);
  });
});

describe('deletePin', () => {
  it('deletes the pin and refreshes its map and the authors of its notes', async () => {
    const { deletePin } = await actions();

    const result = await deletePin(3, 2, [9, 10]);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3', method: 'DELETE', body: undefined }
    ]);
    assert.deepEqual(expiredTags(), [
      'pin:3',
      'pins',
      'map:2',
      'user:9',
      'user:10'
    ]);
    assert.deepEqual(revalidatedTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { deletePin } = await actions();
    failWith();

    assert.deepEqual(await deletePin(3, 2, [9]), {
      success: false,
      error: 'Forbidden'
    });
    assert.deepEqual(expiredTags(), []);
  });
});

describe('restorePin', () => {
  it('brings the pin back and refreshes its map and the authors of its notes', async () => {
    const { restorePin } = await actions();

    const result = await restorePin(3, 2, [9, 10]);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/restore', method: 'POST', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), [
      'pin:3',
      'pins',
      'map:2',
      'user:9',
      'user:10'
    ]);
    assert.deepEqual(expiredTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { restorePin } = await actions();
    failWith('Not found', 404);

    assert.deepEqual(await restorePin(3, 2, [9]), {
      success: false,
      error: 'Not found'
    });
    assert.deepEqual(revalidatedTags(), []);
  });
});
