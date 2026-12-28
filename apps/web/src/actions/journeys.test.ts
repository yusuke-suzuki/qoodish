import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  apiFetch,
  apiRequests,
  failWith,
  recordedEvents,
  resetServerActionMocks,
  respondWith,
  signOut
} from '../test/serverActionMocks.ts';

const actions = () => import('./journeys.ts');

const journey = { id: 11, map_id: 2 };

beforeEach(resetServerActionMocks);

describe('initJourney', () => {
  it('opens a journey on the map without recording a start', async () => {
    const { initJourney } = await actions();
    respondWith(journey, 201);

    const result = await initJourney(2);

    assert.deepEqual(result, { success: true, data: journey });
    assert.deepEqual(apiRequests(), [
      { path: '/maps/2/journeys', method: 'POST', body: undefined }
    ]);
    assert.deepEqual(recordedEvents(), []);
  });

  it('reports the API error', async () => {
    const { initJourney } = await actions();
    failWith();

    assert.deepEqual(await initJourney(2), {
      success: false,
      error: 'Forbidden'
    });
  });
});

describe('recordPastJourney', () => {
  it('records a finished journey with its period against its map', async () => {
    const { recordPastJourney } = await actions();
    respondWith(journey);

    const result = await recordPastJourney(
      2,
      '2026-05-01T00:00:00.000Z',
      '2026-05-03T09:00:00.000Z'
    );

    assert.deepEqual(result, { success: true, data: journey });
    assert.deepEqual(apiRequests(), [
      {
        path: '/v2/maps/2/journeys',
        method: 'POST',
        body: {
          started_at: '2026-05-01T00:00:00.000Z',
          finished_at: '2026-05-03T09:00:00.000Z'
        }
      }
    ]);
    assert.deepEqual(recordedEvents(), [
      { name: 'record_past_journey', params: { map_id: 2 } }
    ]);
  });

  it('reports the API error without recording an event', async () => {
    const { recordPastJourney } = await actions();
    failWith('The journey cannot finish in the future.', 422);

    assert.deepEqual(
      await recordPastJourney(
        2,
        '2026-05-01T00:00:00.000Z',
        '2999-01-01T00:00:00.000Z'
      ),
      { success: false, error: 'The journey cannot finish in the future.' }
    );
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('startJourney', () => {
  it('starts the journey and records it against its map', async () => {
    const { startJourney } = await actions();
    respondWith(journey);

    const result = await startJourney(11);

    assert.deepEqual(result, { success: true, data: journey });
    assert.deepEqual(apiRequests(), [
      { path: '/me/journeys/11/start', method: 'POST', body: undefined }
    ]);
    assert.deepEqual(recordedEvents(), [
      { name: 'start_journey', params: { map_id: 2 } }
    ]);
  });

  it('reports the API error without recording a start', async () => {
    const { startJourney } = await actions();
    failWith('Already started', 422);

    assert.deepEqual(await startJourney(11), {
      success: false,
      error: 'Already started'
    });
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('finishJourney', () => {
  it('finishes the journey with its path and records it', async () => {
    const { finishJourney } = await actions();
    respondWith(journey);

    const result = await finishJourney(11, '_p~iF~ps|U');

    assert.deepEqual(result, { success: true, data: journey });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/finish',
        method: 'POST',
        body: { encoded_path: '_p~iF~ps|U' }
      }
    ]);
    assert.deepEqual(recordedEvents(), [
      { name: 'finish_journey', params: { map_id: 2 } }
    ]);
  });

  it('reports the API error without recording a finish', async () => {
    const { finishJourney } = await actions();
    failWith();

    assert.deepEqual(await finishJourney(11, ''), {
      success: false,
      error: 'Forbidden'
    });
    assert.deepEqual(recordedEvents(), []);
  });

  it('says the journey is gone when nothing is left to finish', async () => {
    const { finishJourney } = await actions();
    failWith('Not Found', 404);

    assert.deepEqual(await finishJourney(11, ''), {
      success: false,
      error: 'Not Found',
      gone: true
    });
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('saveJourneyPath', () => {
  it('saves the trail', async () => {
    const { saveJourneyPath } = await actions();

    assert.deepEqual(await saveJourneyPath(11, '_p~iF~ps|U'), {
      success: true
    });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/path',
        method: 'PUT',
        body: { encoded_path: '_p~iF~ps|U' }
      }
    ]);
  });

  it('reports the API error', async () => {
    const { saveJourneyPath } = await actions();
    failWith();

    assert.deepEqual(await saveJourneyPath(11, '_p~iF~ps|U'), {
      success: false,
      error: 'Forbidden',
      retry: true
    });
  });

  it('says not to retry once the journey has ended or gone', async () => {
    const { saveJourneyPath } = await actions();
    failWith('Not Found', 404);

    assert.deepEqual(await saveJourneyPath(11, '_p~iF~ps|U'), {
      success: false,
      error: 'Not Found',
      retry: false
    });
  });
});

describe('deleteJourney', () => {
  it('deletes the journey', async () => {
    const { deleteJourney } = await actions();

    assert.deepEqual(await deleteJourney(11), { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/me/journeys/11', method: 'DELETE', body: undefined }
    ]);
  });

  it('reports the API error', async () => {
    const { deleteJourney } = await actions();
    failWith();

    assert.deepEqual(await deleteJourney(11), {
      success: false,
      error: 'Forbidden'
    });
  });
});

describe('restoreJourney', () => {
  it('brings the journey back and returns it', async () => {
    const { restoreJourney } = await actions();
    respondWith(journey);

    assert.deepEqual(await restoreJourney(11), {
      success: true,
      data: journey
    });
    assert.deepEqual(apiRequests(), [
      { path: '/me/journeys/11/restore', method: 'POST', body: undefined }
    ]);
  });

  it('reports the API error', async () => {
    const { restoreJourney } = await actions();
    failWith('Conflict', 409);

    assert.deepEqual(await restoreJourney(11), {
      success: false,
      error: 'Conflict'
    });
  });
});

describe('addMilestone', () => {
  it('adds the pin as a milestone and returns it', async () => {
    const { addMilestone } = await actions();
    const milestone = { id: 30, pin_id: 3 };
    respondWith(milestone, 201);

    const result = await addMilestone(11, 3);

    assert.deepEqual(result, { success: true, data: milestone });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/milestones',
        method: 'POST',
        body: { pin_id: 3 }
      }
    ]);
  });

  it('reports the API error', async () => {
    const { addMilestone } = await actions();
    failWith();

    assert.deepEqual(await addMilestone(11, 3), {
      success: false,
      error: 'Forbidden'
    });
  });
});

describe('removeMilestone', () => {
  it('removes the milestone', async () => {
    const { removeMilestone } = await actions();

    assert.deepEqual(await removeMilestone(11, 30), { success: true });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/milestones/30',
        method: 'DELETE',
        body: undefined
      }
    ]);
  });

  it('reports the API error', async () => {
    const { removeMilestone } = await actions();
    failWith();

    assert.deepEqual(await removeMilestone(11, 30), {
      success: false,
      error: 'Forbidden'
    });
  });
});

describe('restoreMilestone', () => {
  it('brings the milestone back and returns it', async () => {
    const { restoreMilestone } = await actions();
    const milestone = { id: 30, pin_id: 3 };
    respondWith(milestone);

    assert.deepEqual(await restoreMilestone(11, 30), {
      success: true,
      data: milestone
    });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/milestones/30/restore',
        method: 'POST',
        body: undefined
      }
    ]);
  });

  it('reports the API error', async () => {
    const { restoreMilestone } = await actions();
    failWith('Not found', 404);

    assert.deepEqual(await restoreMilestone(11, 30), {
      success: false,
      error: 'Not found'
    });
  });
});

describe('addCheckin', () => {
  it('checks in at the pin now when no time is given', async () => {
    const { addCheckin } = await actions();
    const checkin = { id: 40, pin_id: 3 };
    respondWith(checkin, 201);

    const result = await addCheckin(11, 3);

    assert.deepEqual(result, { success: true, data: checkin });
    assert.deepEqual(apiRequests(), [
      { path: '/me/journeys/11/checkins', method: 'POST', body: { pin_id: 3 } }
    ]);
  });

  it('sends the check-in time when one is given', async () => {
    const { addCheckin } = await actions();

    await addCheckin(11, 3, { checkedInAt: '2026-05-01T09:00:00Z' });

    assert.deepEqual(apiRequests()[0].body, {
      pin_id: 3,
      checked_in_at: '2026-05-01T09:00:00Z'
    });
  });

  it('attaches the images when some are given', async () => {
    const { addCheckin } = await actions();

    await addCheckin(11, 3, {
      checkedInAt: '2026-05-01T09:00:00Z',
      imageIds: [5, 6]
    });

    assert.deepEqual(apiRequests()[0].body, {
      pin_id: 3,
      checked_in_at: '2026-05-01T09:00:00Z',
      image_ids: [5, 6]
    });
  });

  it('sends the request key that makes a retry record the check-in once', async () => {
    const { addCheckin } = await actions();

    await addCheckin(11, 3, { requestKey: 'key-1' });

    assert.deepEqual(apiRequests()[0].body, {
      pin_id: 3,
      request_key: 'key-1'
    });
  });

  it('sends the arrival that dates an automatic check-in', async () => {
    const { addCheckin } = await actions();

    await addCheckin(11, 3, {
      arrivedAt: '2026-05-01T09:00:00.000Z',
      requestKey: 'key-1'
    });

    assert.deepEqual(apiRequests()[0].body, {
      pin_id: 3,
      arrived_at: '2026-05-01T09:00:00.000Z',
      request_key: 'key-1'
    });
  });

  it('reports the API error', async () => {
    const { addCheckin } = await actions();
    failWith('Too far away', 422);

    assert.deepEqual(await addCheckin(11, 3), {
      success: false,
      error: 'Too far away'
    });
  });

  it('flags a missing pin or journey as gone', async () => {
    const { addCheckin } = await actions();
    failWith('Not found', 404);

    assert.deepEqual(await addCheckin(11, 3), {
      success: false,
      error: 'Not found',
      gone: true
    });
  });

  it('flags a request that never got an answer as unconfirmed', async () => {
    const { addCheckin } = await actions();
    failWith('Network error', 0);

    assert.deepEqual(await addCheckin(11, 3), {
      success: false,
      error: 'Network error',
      unconfirmed: true
    });
  });

  it('flags a server error as unconfirmed, since the API may have stored it', async () => {
    const { addCheckin } = await actions();
    failWith('Service unavailable', 503);

    assert.deepEqual(await addCheckin(11, 3), {
      success: false,
      error: 'Service unavailable',
      unconfirmed: true
    });
  });
});

describe('addCheckin without a session', () => {
  it('flags a rejected session as unconfirmed', async () => {
    const { addCheckin } = await actions();
    failWith('Unauthorized', 401);

    assert.deepEqual(await addCheckin(11, 3), {
      success: false,
      error: 'Unauthorized',
      unconfirmed: true
    });
  });

  it('flags a request sent as a guest as unconfirmed', async () => {
    const { addCheckin } = await actions();
    signOut();
    failWith('Not found', 404);

    assert.deepEqual(await addCheckin(11, 3), {
      success: false,
      error: 'Not found',
      unconfirmed: true
    });
  });
});

describe('updateCheckin', () => {
  it('updates the check-in and returns it', async () => {
    const { updateCheckin } = await actions();
    const checkin = { id: 40, note: 'Sunny' };
    respondWith(checkin);

    const result = await updateCheckin(11, 40, {
      note: 'Sunny',
      image_ids: [5]
    });

    assert.deepEqual(result, { success: true, data: checkin });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/checkins/40',
        method: 'PUT',
        body: { note: 'Sunny', image_ids: [5] }
      }
    ]);
  });

  it('moves the check-in to another pin', async () => {
    const { updateCheckin } = await actions();
    respondWith({ id: 40, pin_id: 7 });

    await updateCheckin(11, 40, { pin_id: 7 });

    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/checkins/40',
        method: 'PUT',
        body: { pin_id: 7 }
      }
    ]);
  });

  it('reports the API error', async () => {
    const { updateCheckin } = await actions();
    failWith();

    assert.deepEqual(await updateCheckin(11, 40, { note: null }), {
      success: false,
      error: 'Forbidden'
    });
  });

  it('answers the current check-in when the one it edited was replaced', async () => {
    const { updateCheckin } = await actions();
    const checkins = [{ id: 39 }, { id: 40, note: 'Rainy', etag: '"8"' }];
    apiFetch.mock.mockImplementation(async (_path, options) =>
      options?.method === 'PUT'
        ? { data: null, error: 'Changed', status: 412 }
        : { data: { ...journey, checkins }, error: null, status: 200 }
    );

    const read = { etag: '"7"', note: null };

    assert.deepEqual(await updateCheckin(11, 40, { note: 'Sunny' }, read), {
      success: false,
      data: checkins[1],
      error: 'Changed'
    });
    assert.deepEqual(apiFetch.mock.calls[0].arguments[1]?.headers, {
      'If-Match': '"7"'
    });
    assert.deepEqual(
      apiRequests().map(({ path, method }) => [path, method]),
      [
        ['/me/journeys/11/checkins/40', 'PUT'],
        ['/me/journeys/11', undefined]
      ]
    );
  });
});

describe('updateCheckin on a check-in changed elsewhere', () => {
  it('saves a note again when only the rest of the check-in changed', async () => {
    const { updateCheckin } = await actions();
    const current = { id: 40, note: null, etag: '"8"' };
    apiFetch.mock.mockImplementation(async (_path, options) => {
      const headers = options?.headers as Record<string, string> | undefined;

      return headers?.['If-Match'] === '"7"'
        ? { data: null, error: 'Changed', status: 412 }
        : { data: { checkins: [current] }, error: null, status: 200 };
    });
    const read = { etag: '"7"', note: null };

    const { success } = await updateCheckin(11, 40, { note: 'Sunny' }, read);

    assert.equal(success, true);
    assert.deepEqual(
      apiRequests().map(({ path, method }) => [path, method]),
      [
        ['/me/journeys/11/checkins/40', 'PUT'],
        ['/me/journeys/11', undefined],
        ['/me/journeys/11/checkins/40', 'PUT']
      ]
    );
  });
});

describe('removeCheckin', () => {
  it('removes the check-in', async () => {
    const { removeCheckin } = await actions();

    assert.deepEqual(await removeCheckin(11, 40), { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/me/journeys/11/checkins/40', method: 'DELETE', body: undefined }
    ]);
  });

  it('reports the API error', async () => {
    const { removeCheckin } = await actions();
    failWith();

    assert.deepEqual(await removeCheckin(11, 40), {
      success: false,
      error: 'Forbidden'
    });
  });
});

describe('restoreCheckin', () => {
  it('brings the check-in back and returns it', async () => {
    const { restoreCheckin } = await actions();
    const checkin = { id: 40, pin_id: 3 };
    respondWith(checkin);

    const result = await restoreCheckin(11, 40);

    assert.deepEqual(result, { success: true, data: checkin });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/journeys/11/checkins/40/restore',
        method: 'POST',
        body: undefined
      }
    ]);
  });

  it('reports the API error', async () => {
    const { restoreCheckin } = await actions();
    failWith('Not found', 404);

    assert.deepEqual(await restoreCheckin(11, 40), {
      success: false,
      error: 'Not found'
    });
  });
});
