import { env } from 'cloudflare:test';
import { and, asc, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database, timestampAgo } from '../db/client.ts';
import {
  blocks,
  bookmarks,
  chapters,
  coauthorships,
  journeyDeletions,
  journeys,
  mapRevisionImages,
  mapRevisions,
  maps,
  notifications,
  pinProperties,
  pinPropertyOptions,
  pins
} from '../db/schema.ts';
import { get, idsOf, send } from '../test/client.ts';
import {
  chapterRevisionsOf,
  notesOf,
  pinRevisionsOf,
  withEmptyPin
} from '../test/records.ts';
import { dave, seedDave, seedRelations } from '../test/relations.ts';
import { alice, notFound, variants } from '../test/serialized.ts';
import {
  at,
  CHAPTER_CONTENT,
  IMAGE_BASE,
  ids,
  MAP_FEATURES,
  seedWorld
} from '../test/world.ts';

beforeAll(async () => {
  await seedWorld(env.DB);
  await seedDave(env.DB);
  await seedRelations(env.DB);
});

const db = () => database(env.DB);

async function mapRevisionsOf(mapId: number) {
  const revisions = await db()
    .select()
    .from(mapRevisions)
    .where(eq(mapRevisions.mapId, mapId))
    .orderBy(asc(mapRevisions.id));
  const images = await db().select().from(mapRevisionImages);

  return revisions.map((revision) => ({
    ...revision,
    imageIds: images
      .filter((image) => image.mapRevisionId === revision.id)
      .map((image) => image.imageId)
  }));
}

function invite(mapId: number, uid: string, userId: number) {
  return send('POST', `/maps/${mapId}/coauthorship_invitations`, uid, {
    user_id: userId
  });
}

describe('GET /maps/:id', () => {
  it('serializes the viewer state of a map', async () => {
    expect(await get(`/maps/${ids.ramen}`, 'bob')).toEqual({
      status: 200,
      body: {
        id: ids.ramen,
        author: { ...alice, blocking: false, muting: false },
        name: 'Tokyo Ramen',
        description: 'About Tokyo Ramen',
        latitude: 35.681382,
        longitude: 139.766084,
        bookmarking: true,
        editable: false,
        bookmarkable: true,
        permissions: [],
        private: false,
        image: variants('ramen'),
        image_url: `${IMAGE_BASE}/ramen/public`,
        created_at: at(10),
        updated_at: at(10, 1)
      }
    });
  });

  it('lets coauthors edit and not bookmark', async () => {
    const { body } = await get(`/maps/${ids.ramen}`, 'carol');

    expect(body).toMatchObject({
      editable: true,
      bookmarkable: false,
      permissions: ['edit_map', 'delete_pin']
    });
  });

  it("lists the author's permissions to the author", async () => {
    expect((await get(`/maps/${ids.ramen}`, 'alice')).body.permissions).toEqual(
      [
        'edit_map',
        'change_visibility',
        'delete_map',
        'invite_coauthors',
        'remove_coauthors',
        'delete_pin',
        'delete_pins_with_notes',
        'delete_others_notes'
      ]
    );
  });

  it('shows a private map to its author only', async () => {
    expect((await get(`/maps/${ids.secret}`, 'alice')).body).toMatchObject({
      private: true,
      editable: true,
      bookmarkable: false
    });
    expect(await get(`/maps/${ids.secret}`, 'bob')).toEqual({
      status: 404,
      body: notFound
    });
  });

  it('hides maps of authors who block the viewer', async () => {
    expect((await get(`/maps/${dave.map}`, 'alice')).status).toBe(404);
    expect((await get(`/maps/${dave.map}`, 'bob')).status).toBe(200);
  });

  it('hides maps of authors the viewer blocks', async () => {
    expect((await get(`/maps/${dave.map}`, 'alice')).status).toBe(404);
    expect((await get(`/maps/${ids.ramen}`, 'dave')).status).toBe(404);
    expect((await get(`/maps/${ids.ramen}`, 'carol')).status).toBe(200);
  });
});

describe('GET /maps', () => {
  it('lists the maps the viewer owns, coauthors or bookmarked', async () => {
    expect(await idsOf('/maps', 'alice')).toEqual([
      ids.cafe,
      ids.secret,
      ids.ramen
    ]);
    expect(await idsOf('/maps', 'carol')).toEqual([ids.cafe, ids.ramen]);
  });

  it('recommends public maps the viewer neither bookmarked nor hides', async () => {
    expect(await idsOf('/maps?recommend=true', 'alice')).toEqual([ids.ramen]);
    expect((await idsOf('/maps?recommend=true', 'carol')).sort()).toEqual(
      [ids.ramen, ids.reinstatedMap, dave.map].sort()
    );
  });

  it('recommends on any recommend value and ignores unknown keys', async () => {
    for (const query of [
      '?recommend=',
      '?recommend',
      '?recommend=&recommend'
    ]) {
      expect(await idsOf(`/maps${query}`, 'alice')).toEqual([ids.ramen]);
    }
    expect(await idsOf('/maps?other=true', 'alice')).toEqual([
      ids.cafe,
      ids.secret,
      ids.ramen
    ]);
  });
});

describe('GET /maps/:mapId/coauthors', () => {
  it('tells the author that coauthors are editable', async () => {
    const { body } = await get(`/maps/${ids.ramen}/coauthors`, 'alice');

    expect(body).toEqual([
      expect.objectContaining({
        id: ids.alice,
        author: true,
        editable: true,
        joined_at: at(10)
      }),
      expect.objectContaining({
        id: ids.carol,
        author: false,
        editable: true,
        joined_at: at(1)
      })
    ]);
    expect((await get(`/maps/${ids.ramen}/coauthors`, 'carol')).body).toEqual([
      expect.objectContaining({ id: ids.alice, editable: false }),
      expect.objectContaining({ id: ids.carol, editable: false })
    ]);
  });

  it('answers an empty list for a map the viewer cannot see', async () => {
    expect(await get(`/maps/${ids.secret}/coauthors`, 'bob')).toEqual({
      status: 200,
      body: []
    });
  });
});

describe('GET /maps/:mapId/pins', () => {
  it('marks the comments the viewer liked', async () => {
    const { body } = await get(`/maps/${ids.ramen}/pins`, 'bob');

    expect(body).toMatchObject([
      {
        id: ids.shoyu,
        editable: false,
        notes: [{ liked: true, comments: [{ liked: false }] }]
      }
    ]);
  });

  it('lists a pin without notes on its map', async () => {
    await withEmptyPin({ mapId: ids.ramen }, async (pinId) => {
      expect(await idsOf(`/maps/${ids.ramen}/pins`, 'bob')).toEqual([
        pinId,
        ids.shoyu
      ]);
    });
  });
});

describe('POST/DELETE /maps/:mapId/bookmark', () => {
  it('bookmarks a public map of someone else, once', async () => {
    const removed = await send('DELETE', `/maps/${ids.cafe}/bookmark`, 'alice');
    const missing = await send('DELETE', `/maps/${ids.cafe}/bookmark`, 'alice');
    const added = await send('POST', `/maps/${ids.cafe}/bookmark`, 'alice');
    const duplicate = await send('POST', `/maps/${ids.cafe}/bookmark`, 'alice');

    expect(removed).toMatchObject({
      status: 200,
      body: { id: ids.cafe, bookmarking: false, bookmarkable: true }
    });
    expect(missing.status).toBe(404);
    expect(added).toMatchObject({
      status: 200,
      body: { id: ids.cafe, bookmarking: true }
    });
    expect(duplicate).toMatchObject({
      status: 409,
      body: { detail: 'The map is already bookmarked.' }
    });
  });

  it('answers 403 on a map the user edits and 404 on a private map', async () => {
    expect(
      (await send('POST', `/maps/${ids.ramen}/bookmark`, 'carol')).status
    ).toBe(403);
    expect(
      (await send('POST', `/maps/${ids.secret}/bookmark`, 'bob')).status
    ).toBe(404);
  });
});

describe('POST /maps/:mapId/pins', () => {
  it('records a pin with its first revision', async () => {
    const { status, body } = await send(
      'POST',
      `/maps/${ids.ramen}/pins`,
      'alice',
      {
        name: 'Miso Ramen',
        comment: 'Rich\r\nand warm',
        latitude: 35.69,
        longitude: 139.7,
        image_ids: [ids.shoyuImage],
        property_option_ids: [ids.salty]
      }
    );
    const [revision] = await pinRevisionsOf(body.id);
    const [pin] = await db().select().from(pins).where(eq(pins.id, body.id));

    expect(status).toBe(200);
    expect(body).toMatchObject({
      name: 'Miso Ramen',
      latitude: 35.69,
      longitude: 139.7,
      editable: true,
      property_option_ids: [ids.salty],
      map: { id: ids.ramen },
      notes: [
        {
          body: 'Rich\nand warm',
          images: [{ id: ids.shoyuImage }],
          liked: false,
          likes_count: 0,
          comments: []
        }
      ]
    });
    expect(revision).toMatchObject({
      userId: ids.alice,
      name: 'Miso Ramen',
      status: 'published',
      propertyOptionIds: [ids.salty]
    });
    expect(body).not.toHaveProperty('author');
    expect(pin?.currentRevisionId).toBe(revision?.id);
    const [note, ...others] = await notesOf(body.id);

    expect(others).toEqual([]);
    expect(note).toEqual(
      expect.objectContaining({
        userId: ids.alice,
        body: 'Rich\nand warm',
        status: 'published',
        createdAt: pin?.createdAt,
        revisions: [
          expect.objectContaining({
            userId: ids.alice,
            body: 'Rich\nand warm',
            status: 'published',
            imageIds: [ids.shoyuImage]
          })
        ]
      })
    );
    expect(note?.currentRevisionId).toBe(note?.revisions[0]?.id);
  });

  it('answers 422 for missing fields, too many images and unusable tags', async () => {
    const path = `/maps/${ids.ramen}/pins`;
    const valid = {
      name: 'Tonkotsu',
      comment: 'Creamy',
      latitude: 35.6,
      longitude: 139.6
    };
    const blank = await send('POST', path, 'alice', {});
    const crowded = await send('POST', path, 'alice', {
      ...valid,
      image_ids: [
        ids.aliceImage,
        ids.ramenImage,
        ids.shoyuImage,
        ids.shoyuSecondImage,
        ids.chapterImage
      ]
    });
    const retired = await send('POST', path, 'alice', {
      ...valid,
      property_option_ids: [ids.sweet]
    });
    const borrowed = await send('POST', path, 'carol', {
      ...valid,
      image_ids: [ids.ramenImage]
    });
    const nowhere = await send('POST', path, 'alice', {
      ...valid,
      latitude: null,
      longitude: ''
    });

    expect(blank).toMatchObject({
      status: 422,
      body: {
        detail:
          'Comment is required. Pin name is required. Please choose where the pin is.'
      }
    });
    expect(crowded.body.detail).toBe(
      'Up to 4 images can be attached to a pin.'
    );
    expect(retired.body.detail).toBe(
      'Some of the tags chosen cannot be used on this pin.'
    );
    expect(borrowed.body.detail).toBe('The image was not uploaded by you.');
    expect(nowhere).toMatchObject({
      status: 422,
      body: { detail: 'Please choose where the pin is.' }
    });
  });

  it('allows one option of a single-choice tag', async () => {
    const property = await send(
      'POST',
      `/maps/${ids.ramen}/pin_properties`,
      'alice',
      { name: 'Broth', multiple: false }
    );
    const optionsPath = `/maps/${ids.ramen}/pin_properties/${property.body.id}/options`;
    const pork = await send('POST', optionsPath, 'alice', { name: 'Pork' });
    const chicken = await send('POST', optionsPath, 'alice', {
      name: 'Chicken'
    });
    const both = await send('POST', `/maps/${ids.ramen}/pins`, 'carol', {
      name: 'Mixed',
      comment: 'Both broths',
      latitude: 35.6,
      longitude: 139.6,
      property_option_ids: [pork.body.id, chicken.body.id]
    });

    expect(both).toMatchObject({
      status: 422,
      body: { detail: 'Some of the tags chosen cannot be used on this pin.' }
    });
  });

  it('answers 404 for an unknown tag and on a map the user cannot edit', async () => {
    const unknown = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Unknown',
      comment: 'Unknown tag',
      latitude: 35.6,
      longitude: 139.6,
      property_option_ids: [999]
    });
    const foreign = await send('POST', `/maps/${ids.cafe}/pins`, 'alice', {
      name: 'Latte',
      comment: 'Not my map',
      latitude: 35,
      longitude: 135.5
    });

    expect(unknown.status).toBe(404);
    expect(foreign.status).toBe(404);
  });

  it('keeps the Google place the pin was chosen from', async () => {
    const { status, body } = await send(
      'POST',
      `/maps/${ids.ramen}/pins`,
      'alice',
      {
        name: 'Tsukemen',
        comment: 'Dipping noodles',
        latitude: 35.6,
        longitude: 139.6,
        google_place_id: 'ChIJ-tsukemen'
      }
    );

    expect(status).toBe(200);
    expect(body).toMatchObject({ google_place_id: 'ChIJ-tsukemen' });
    expect(await pinRevisionsOf(body.id)).toMatchObject([
      { googlePlaceId: 'ChIJ-tsukemen' }
    ]);
  });

  it('answers 422 for a Google place that is not a usable ID', async () => {
    const pinWith = (googlePlaceId: unknown) =>
      send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
        name: 'Tsukemen',
        comment: 'Dipping noodles',
        latitude: 35.6,
        longitude: 139.6,
        google_place_id: googlePlaceId
      });
    const responses = await Promise.all([
      pinWith(''),
      pinWith('x'.repeat(1001)),
      pinWith(42)
    ]);

    expect(responses.map(({ status }) => status)).toEqual([422, 422, 422]);
  });
});

describe('pins with many tag options', () => {
  it('records and discards a pin with more options than one statement can bind', async () => {
    const property = await send(
      'POST',
      `/maps/${ids.ramen}/pin_properties`,
      'alice',
      { name: 'Toppings', multiple: true }
    );
    const optionIds: number[] = [];

    for (let index = 0; index < 30; index++) {
      const option = await send(
        'POST',
        `/maps/${ids.ramen}/pin_properties/${property.body.id}/options`,
        'alice',
        { name: `Topping ${index}` }
      );
      optionIds.push(option.body.id);
    }

    const created = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Everything',
      comment: 'All the toppings',
      latitude: 35.6,
      longitude: 139.6,
      property_option_ids: optionIds
    });

    await send(
      'DELETE',
      `/pins/${created.body.id}/notes/${created.body.notes[0]?.id}`,
      'alice'
    );

    const discarded = await send('DELETE', `/pins/${created.body.id}`, 'alice');
    const revisions = await pinRevisionsOf(created.body.id);

    expect(created.status).toBe(200);
    expect(created.body.property_option_ids).toHaveLength(30);
    expect(discarded.status).toBe(204);
    expect(revisions.map((revision) => revision.propertyOptionIds)).toEqual([
      optionIds,
      optionIds
    ]);
  });
});

describe('PUT /maps/:mapId/pins/:id/property_options', () => {
  async function taggablePin() {
    const property = await send(
      'POST',
      `/maps/${ids.ramen}/pin_properties`,
      'alice',
      { name: 'Noodles', multiple: true }
    );
    const optionsPath = `/maps/${ids.ramen}/pin_properties/${property.body.id}/options`;
    const thin = await send('POST', optionsPath, 'alice', { name: 'Thin' });
    const thick = await send('POST', optionsPath, 'alice', { name: 'Thick' });
    const pin = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Tsukemen',
      comment: 'Dipping noodles',
      latitude: 35.6,
      longitude: 139.6,
      image_ids: [ids.shoyuImage],
      property_option_ids: [thin.body.id]
    });

    return {
      path: `/maps/${ids.ramen}/pins/${pin.body.id}/property_options`,
      pinId: pin.body.id as number,
      thin: thin.body.id as number,
      thick: thick.body.id as number
    };
  }

  it('keeps the Google place of the pin when its tags change', async () => {
    const pin = await send('POST', `/maps/${ids.ramen}/pins`, 'alice', {
      name: 'Tsukemen',
      comment: 'Dipping noodles',
      latitude: 35.6,
      longitude: 139.6,
      google_place_id: 'ChIJ-tsukemen'
    });
    const { thick } = await taggablePin();
    const retagged = await send(
      'PUT',
      `/maps/${ids.ramen}/pins/${pin.body.id}/property_options`,
      'carol',
      { property_option_ids: [thick] }
    );

    expect(retagged.body).toMatchObject({
      property_option_ids: [thick],
      google_place_id: 'ChIJ-tsukemen'
    });
  });

  it("lets a coauthor change the tags of the author's pin, keeping the rest", async () => {
    const { path, pinId, thin, thick } = await taggablePin();
    const retagged = await send('PUT', path, 'carol', {
      property_option_ids: [thick]
    });
    const cleared = await send('PUT', path, 'carol', {
      property_option_ids: []
    });
    const revisions = await pinRevisionsOf(pinId);

    expect(retagged).toMatchObject({
      status: 200,
      body: {
        name: 'Tsukemen',
        property_option_ids: [thick],
        notes: [{ images: [{ id: ids.shoyuImage }] }],
        editable: true
      }
    });
    expect(cleared.body.property_option_ids).toEqual([]);
    expect(
      revisions.map(({ userId, propertyOptionIds }) => ({
        userId,
        propertyOptionIds
      }))
    ).toEqual([
      { userId: ids.alice, propertyOptionIds: [thin] },
      { userId: ids.carol, propertyOptionIds: [thick] },
      { userId: ids.carol, propertyOptionIds: [] }
    ]);
    expect((await notesOf(pinId))[0]?.revisions).toHaveLength(1);
  });

  it('answers 404 for a user who cannot edit the map or a pin not published on it, and 422 for a retired tag', async () => {
    const { path } = await taggablePin();
    const outsider = await send('PUT', path, 'bob', {
      property_option_ids: []
    });
    const retired = await send('PUT', path, 'carol', {
      property_option_ids: [ids.sweet]
    });
    const missing = await send('PUT', path, 'carol', {});
    const [elsewhere, deleted] = await Promise.all(
      [ids.latte, ids.deletedPin].map(async (pinId) =>
        send(
          'PUT',
          `/maps/${ids.ramen}/pins/${pinId}/property_options`,
          'carol',
          { property_option_ids: [] }
        )
      )
    );

    expect(outsider.status).toBe(404);
    expect(elsewhere.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(retired).toMatchObject({
      status: 422,
      body: { detail: 'Some of the tags chosen cannot be used on this pin.' }
    });
    expect(missing.status).toBe(400);
  });
});

describe('POST /maps', () => {
  it('records a map with its first revision', async () => {
    const { status, body } = await send('POST', '/maps', 'bob', {
      name: 'Osaka Eats',
      description: 'Where to eat\r\nin Osaka',
      private: false,
      latitude: 34.69,
      longitude: 135.5
    });
    const [revision] = await mapRevisionsOf(body.id);
    const [map] = await db().select().from(maps).where(eq(maps.id, body.id));

    expect(status).toBe(200);
    expect(body).toMatchObject({
      name: 'Osaka Eats',
      description: 'Where to eat\nin Osaka',
      latitude: 34.69,
      longitude: 135.5,
      private: false,
      editable: true,
      bookmarkable: false,
      bookmarking: false,
      image: null,
      author: { id: ids.bob, blocking: false, muting: false }
    });
    expect(revision).toMatchObject({
      userId: ids.bob,
      name: 'Osaka Eats',
      private: false,
      status: 'published',
      imageIds: []
    });
    expect(map?.currentRevisionId).toBe(revision?.id);
  });

  it('answers 422 for a description hiding a right-to-left override', async () => {
    const { status, body } = await send('POST', '/maps', 'bob', {
      name: 'Hidden direction',
      description: 'Menu\u202Etxt.exe'
    });

    expect(status).toBe(422);
    expect(body.detail).toBe(
      'The text contains characters that cannot be used.'
    );
  });

  it('refuses a duplicated name with 409, and an image of someone else or too many images with 422', async () => {
    const duplicate = await send('POST', '/maps', 'alice', {
      name: 'Tokyo Ramen',
      description: 'Again'
    });
    const foreign = await send('POST', '/maps', 'bob', {
      name: 'With a borrowed image',
      description: 'Not mine',
      image_ids: [ids.ramenImage]
    });
    const crowded = await send('POST', '/maps', 'alice', {
      name: 'Two images',
      description: 'Too many',
      image_ids: [ids.ramenImage, ids.shoyuImage]
    });
    const blank = await send('POST', '/maps', 'alice', {});

    expect(duplicate).toMatchObject({
      status: 409,
      body: { detail: 'Map name is duplicated.' }
    });
    expect(foreign.body.detail).toBe('The image was not uploaded by you.');
    expect(crowded.body.detail).toBe(
      'Only one image can be attached to a map.'
    );
    expect(blank.body.detail).toBe(
      'Map name is required. Please enter a description of the map.'
    );
  });

  it('answers 404 for an image that does not exist', async () => {
    const { status } = await send('POST', '/maps', 'alice', {
      name: 'Missing image',
      description: 'Nowhere',
      image_ids: [999]
    });

    expect(status).toBe(404);
  });
});

describe('POST /maps/:mapId/coauthorship_invitations', () => {
  it('invites a user and notifies them', async () => {
    const { status, body } = await invite(ids.ramen, 'alice', ids.bob);
    const invited = await db()
      .select({
        notifierId: notifications.notifierId,
        recipientId: notifications.recipientId
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.key, 'coauthor_invited'),
          eq(notifications.notifiableType, 'Map'),
          eq(notifications.notifiableId, ids.ramen)
        )
      );

    expect(status).toBe(200);
    expect(body).toMatchObject({
      map: { id: ids.ramen, name: 'Tokyo Ramen' },
      inviter: { id: ids.alice },
      status: 'pending'
    });
    expect(invited).toEqual([{ notifierId: ids.alice, recipientId: ids.bob }]);
  });

  it('answers 409 for a pending invitation, the author or a coauthor', async () => {
    const pending = await invite(ids.ramen, 'alice', ids.bob);
    const author = await invite(ids.ramen, 'alice', ids.alice);
    const coauthor = await invite(ids.ramen, 'alice', ids.carol);

    expect(pending).toMatchObject({
      status: 409,
      body: { detail: 'A pending invitation already exists for this user.' }
    });
    expect(author.body.detail).toBe(
      'The author cannot be invited as a coauthor.'
    );
    expect(coauthor.body.detail).toBe('The user is already a coauthor.');
  });

  it('answers 404 for an unknown user or a map the user does not own', async () => {
    expect((await invite(ids.ramen, 'alice', 999)).status).toBe(404);
    expect((await invite(ids.cafe, 'carol', ids.alice)).status).toBe(404);
    expect((await invite(ids.ramen, 'carol', ids.bob)).status).toBe(404);
  });

  it('answers 404 without a user id and 400 for one of the wrong type', async () => {
    const path = `/maps/${ids.ramen}/coauthorship_invitations`;

    expect((await send('POST', path, 'alice', {})).status).toBe(404);
    expect((await send('POST', path, 'alice', { user_id: 'x' })).status).toBe(
      404
    );
    expect((await send('POST', path, 'alice', { user_id: true })).status).toBe(
      400
    );
  });
});

describe('invitations across a block', () => {
  it('answers 422 when the inviter blocks the invitee', async () => {
    await db()
      .insert(blocks)
      .values({ blockerId: ids.bob, blockedId: ids.alice, createdAt: at(30) });

    expect(await invite(ids.cafe, 'bob', ids.alice)).toMatchObject({
      status: 422,
      body: {
        detail:
          "You cannot invite an account as a coauthor when you or the map's author has blocked it or been blocked by it."
      }
    });
  });

  it('answers 422 when the invitee blocks the inviter', async () => {
    await db()
      .insert(blocks)
      .values({ blockerId: ids.carol, blockedId: ids.bob, createdAt: at(31) });

    expect(await invite(ids.cafe, 'bob', ids.carol)).toMatchObject({
      status: 422
    });
  });
});

describe('PUT /maps/:id', () => {
  it('lets a coauthor revise everything but the privacy, carrying the images', async () => {
    const { status, body } = await send('PUT', `/maps/${ids.ramen}`, 'carol', {
      name: 'Tokyo Noodles',
      private: false
    });
    const revisions = await mapRevisionsOf(ids.ramen);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      name: 'Tokyo Noodles',
      private: false,
      editable: true
    });
    expect(body.image_url).toMatch(/ramen\/public$/);
    expect(revisions.at(-1)).toMatchObject({
      userId: ids.carol,
      name: 'Tokyo Noodles',
      private: false,
      imageIds: [ids.ramenImage]
    });
  });

  it('answers 403 when a coauthor changes the privacy and writes nothing', async () => {
    const before = await mapRevisionsOf(ids.ramen);

    expect(
      await send(
        'PATCH',
        `/maps/${ids.ramen}`,
        'carol',
        { name: 'Hidden Noodles', private: true },
        'ja'
      )
    ).toEqual({
      status: 403,
      body: {
        title: 'Forbidden',
        status: 403,
        detail: '許可されていない操作です。'
      }
    });
    expect(await mapRevisionsOf(ids.ramen)).toHaveLength(before.length);
  });

  it('appends nothing when the map stays the same', async () => {
    const before = await mapRevisionsOf(ids.ramen);

    await send('PATCH', `/maps/${ids.ramen}`, 'alice', {
      name: 'Tokyo Noodles',
      image_ids: [ids.ramenImage]
    });

    expect(await mapRevisionsOf(ids.ramen)).toHaveLength(before.length);
  });

  it("lets a coauthor send the author's image back unchanged", async () => {
    const { status } = await send('PATCH', `/maps/${ids.ramen}`, 'carol', {
      name: 'Tokyo Noodles',
      image_ids: [ids.ramenImage]
    });

    expect(status).toBe(200);
  });

  it('rounds coordinates to six decimals and answers 400 for ones that are not numbers', async () => {
    const { body } = await send('PATCH', `/maps/${ids.ramen}`, 'alice', {
      latitude: '35.1234567',
      longitude: 139.7654321
    });
    const rejected = await Promise.all(
      [null, '', ' ', true, [35]].map(
        async (latitude) =>
          (await send('PATCH', `/maps/${ids.ramen}`, 'alice', { latitude }))
            .status
      )
    );

    expect(body).toMatchObject({ latitude: 35.123457, longitude: 139.765432 });
    expect(rejected).toEqual([400, 400, 400, 400, 400]);
  });

  it('drops the bookmarks when the author makes the map private', async () => {
    const { body } = await send('PUT', `/maps/${ids.ramen}`, 'alice', {
      private: true,
      image_ids: []
    });
    const remaining = await db()
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.mapId, ids.ramen));

    expect(body).toMatchObject({ private: true, image: null });
    expect(remaining).toEqual([]);
    expect((await mapRevisionsOf(ids.ramen)).at(-1)).toMatchObject({
      private: true,
      imageIds: []
    });
  });

  it('answers 404 on a map the user cannot edit', async () => {
    expect((await send('PUT', `/maps/${ids.cafe}`, 'alice', {})).status).toBe(
      404
    );
  });
});

describe('DELETE /maps/:id', () => {
  it('lets only the author discard a map, as a revision', async () => {
    const byCoauthor = await send('DELETE', `/maps/${ids.ramen}`, 'carol');
    const byAuthor = await send('DELETE', `/maps/${ids.secret}`, 'alice');
    const [map] = await db().select().from(maps).where(eq(maps.id, ids.secret));

    expect(byCoauthor.status).toBe(404);
    expect(byAuthor.status).toBe(204);
    expect(map?.status).toBe('deleted');
    expect((await mapRevisionsOf(ids.secret)).at(-1)).toMatchObject({
      status: 'deleted',
      userId: ids.alice
    });
  });
});

describe('POST /maps/:id/restore', () => {
  it('lets the author restore the map they deleted, with its pins', async () => {
    const path = `/maps/${ids.ramen}`;
    const pinId = (
      await send('POST', `${path}/pins`, 'alice', {
        name: 'Restored Stall',
        comment: 'Back again',
        latitude: 35.6,
        longitude: 139.6
      })
    ).body.id;

    expect((await send('POST', `${path}/restore`, 'alice')).status).toBe(404);
    expect((await send('DELETE', path, 'alice')).status).toBe(204);
    expect((await get(`/pins/${pinId}`, 'alice')).status).toBe(404);
    expect((await send('POST', `${path}/restore`, 'carol')).status).toBe(404);

    const restored = await send('POST', `${path}/restore`, 'alice');

    expect(restored.status).toBe(200);
    expect(restored.body.id).toBe(ids.ramen);
    expect((await get(`/pins/${pinId}`, 'carol')).status).toBe(200);
    expect((await mapRevisionsOf(ids.ramen)).at(-1)).toMatchObject({
      status: 'published',
      userId: ids.alice
    });
  });

  it('stops restoring a map 30 days after it was deleted', async () => {
    const created = await send('POST', '/maps', 'bob', {
      name: 'Short-lived',
      description: 'Deleted long ago',
      private: false,
      latitude: 34.69,
      longitude: 135.5
    });
    const path = `/maps/${created.body.id}`;

    expect((await send('DELETE', path, 'bob')).status).toBe(204);
    await db()
      .update(mapRevisions)
      .set({ createdAt: timestampAgo(30 * 24 * 60 * 60 * 1000 + 60 * 1000) })
      .where(
        and(
          eq(mapRevisions.mapId, created.body.id),
          eq(mapRevisions.status, 'deleted')
        )
      );

    expect((await send('POST', `${path}/restore`, 'bob')).status).toBe(404);
  });
});

describe('DELETE /maps/:mapId/coauthors/:userId', () => {
  it('lets the author remove a coauthor once', async () => {
    const path = `/maps/${ids.ramen}/coauthors/${ids.carol}`;

    expect((await send('DELETE', path, 'bob')).status).toBe(404);
    expect((await send('DELETE', path, 'alice')).status).toBe(204);
    expect((await send('DELETE', path, 'alice')).status).toBe(404);
    expect(
      await db()
        .select()
        .from(coauthorships)
        .where(eq(coauthorships.mapId, ids.ramen))
    ).toEqual([]);
  });

  it('lets a coauthor leave, but not the author', async () => {
    await db()
      .insert(coauthorships)
      .values({
        mapId: ids.ramen,
        userId: ids.carol,
        createdAt: at(30),
        updatedAt: at(30)
      });
    const leave = `/maps/${ids.ramen}/coauthors/${ids.carol}`;
    const authorLeave = `/maps/${ids.ramen}/coauthors/${ids.alice}`;

    expect((await send('DELETE', authorLeave, 'alice')).status).toBe(404);
    expect((await send('DELETE', leave, 'bob')).status).toBe(404);
    expect((await send('DELETE', leave, 'carol')).status).toBe(204);
    expect((await send('DELETE', leave, 'carol')).status).toBe(404);
    expect(
      await db()
        .select()
        .from(coauthorships)
        .where(eq(coauthorships.mapId, ids.ramen))
    ).toEqual([]);
  });
});

describe('pin properties', () => {
  it('records, edits and discards a property and its options', async () => {
    const base = `/maps/${ids.ramen}/pin_properties`;
    const created = await send('POST', base, 'alice', {
      name: ' Spice ',
      position: 3,
      multiple: true
    });
    const propertyPath = `${base}/${created.body.id}`;
    const renamed = await send('PUT', propertyPath, 'alice', {
      name: 'Heat',
      multiple: false
    });
    const option = await send('POST', `${propertyPath}/options`, 'alice', {
      name: 'Mild'
    });
    const optionPath = `${propertyPath}/options/${option.body.id}`;
    const revisedOption = await send('PATCH', optionPath, 'alice', {
      position: 2
    });
    const [property] = await db()
      .select()
      .from(pinProperties)
      .where(eq(pinProperties.id, created.body.id));

    expect(created).toMatchObject({
      status: 200,
      body: { name: 'Spice', position: 3, multiple: true, options: [] }
    });
    expect(renamed.body).toMatchObject({ name: 'Heat', multiple: true });
    expect(option.body).toMatchObject({ name: 'Mild', position: 0 });
    expect(revisedOption.body).toMatchObject({ name: 'Mild', position: 2 });
    expect(property).toMatchObject({ name: 'Heat', multiple: true });

    expect((await send('DELETE', optionPath, 'alice')).status).toBe(204);
    expect((await send('PUT', propertyPath, 'alice', {})).body.options).toEqual(
      []
    );
    expect((await send('DELETE', propertyPath, 'alice')).status).toBe(204);

    const listed = await send('GET', base, 'alice');

    expect(listed.body.map(({ id }: { id: number }) => id)).not.toContain(
      created.body.id
    );

    expect((await send('POST', `${optionPath}/restore`, 'alice')).status).toBe(
      404
    );
    expect((await send('POST', `${propertyPath}/restore`, 'bob')).status).toBe(
      404
    );
    expect(
      await send('POST', `${propertyPath}/restore`, 'alice')
    ).toMatchObject({ status: 200, body: { name: 'Heat' } });
    expect(await send('POST', `${optionPath}/restore`, 'alice')).toMatchObject({
      status: 200,
      body: { name: 'Mild' }
    });
    expect(
      (await send('PUT', propertyPath, 'alice', {})).body.options.map(
        ({ name }: { name: string }) => name
      )
    ).toEqual(['Mild']);
    expect(
      (await send('POST', `${propertyPath}/restore`, 'alice')).status
    ).toBe(404);
  });

  it('stops restoring a property or an option a day after it was deleted', async () => {
    const base = `/maps/${ids.ramen}/pin_properties`;
    const property = await send('POST', base, 'alice', { name: 'Broth' });
    const propertyPath = `${base}/${property.body.id}`;
    const option = await send('POST', `${propertyPath}/options`, 'alice', {
      name: 'Pork'
    });
    const optionPath = `${propertyPath}/options/${option.body.id}`;
    const dayAgo = timestampAgo(24 * 60 * 60 * 1000 + 60 * 1000);

    await send('DELETE', optionPath, 'alice');
    await db()
      .update(pinPropertyOptions)
      .set({ updatedAt: dayAgo })
      .where(eq(pinPropertyOptions.id, option.body.id));

    expect((await send('POST', `${optionPath}/restore`, 'alice')).status).toBe(
      404
    );

    await send('DELETE', propertyPath, 'alice');
    await db()
      .update(pinProperties)
      .set({ updatedAt: dayAgo })
      .where(eq(pinProperties.id, property.body.id));

    expect(
      (await send('POST', `${propertyPath}/restore`, 'alice')).status
    ).toBe(404);
  });

  it('answers 422 for a blank name and 404 on a map the user cannot edit', async () => {
    const blank = await send(
      'POST',
      `/maps/${ids.ramen}/pin_properties`,
      'alice',
      { name: '   ' }
    );
    const foreign = await send(
      'POST',
      `/maps/${ids.cafe}/pin_properties`,
      'alice',
      { name: 'Mine' }
    );

    expect(blank).toMatchObject({
      status: 422,
      body: { detail: 'Tag group name is required.' }
    });
    expect(foreign.status).toBe(404);
  });

  it('accepts a tag name of 16 characters and answers 422 for a longer one', async () => {
    const base = `/maps/${ids.ramen}/pin_properties`;
    const group = await send('POST', base, 'alice', { name: '店'.repeat(30) });
    const options = `${base}/${group.body.id}/options`;
    const fits = await send('POST', options, 'alice', {
      name: '駐'.repeat(16)
    });
    const [tooLong, renamed] = await Promise.all([
      send('POST', options, 'alice', { name: '車'.repeat(17) }),
      send('PATCH', `${options}/${fits.body.id}`, 'alice', {
        name: '塩'.repeat(17)
      })
    ]);

    expect(group.status).toBe(200);
    expect(fits.status).toBe(200);
    expect(tooLong).toMatchObject({
      status: 422,
      body: { detail: 'Tag name is too long. (Max: 16)' }
    });
    expect(renamed.status).toBe(422);
  });

  it('records, changes and clears the icon and color of a property', async () => {
    const base = `/maps/${ids.ramen}/pin_properties`;
    const created = await send('POST', base, 'alice', {
      name: 'Mood',
      icon: ' 👨‍👩‍👧 ',
      color: '#1E88E5'
    });
    const propertyPath = `${base}/${created.body.id}`;
    const recolored = await send('PATCH', propertyPath, 'alice', {
      color: '#43a047'
    });
    const cleared = await send('PATCH', propertyPath, 'alice', {
      icon: null,
      color: null
    });
    const plain = await send('POST', base, 'alice', { name: 'Plain' });

    expect(created.body).toMatchObject({ icon: '👨‍👩‍👧', color: '#1e88e5' });
    expect(recolored.body).toMatchObject({ icon: '👨‍👩‍👧', color: '#43a047' });
    expect(cleared.body).toMatchObject({ icon: null, color: null });
    expect(plain.body).toMatchObject({ icon: null, color: null });
  });

  it('answers 422 for an icon of more than one character or a malformed color', async () => {
    const base = `/maps/${ids.ramen}/pin_properties`;
    const [wordy, empty, named, short] = await Promise.all([
      send('POST', base, 'alice', { name: 'Wordy', icon: '🍜🍣' }),
      send('POST', base, 'alice', { name: 'Empty', icon: '' }),
      send('POST', base, 'alice', { name: 'Named', color: 'red' }),
      send('POST', base, 'alice', { name: 'Short', color: '#fff' })
    ]);

    expect(wordy).toMatchObject({
      status: 422,
      body: { detail: 'Tag group icon is invalid.' }
    });
    expect(empty.status).toBe(422);
    expect(named).toMatchObject({
      status: 422,
      body: { detail: 'Tag group color is invalid.' }
    });
    expect(short.status).toBe(422);
  });

  it('records, changes and clears the icon of an option', async () => {
    const base = `/maps/${ids.ramen}/pin_properties`;
    const tag = await send('POST', base, 'alice', { name: 'Place type' });
    const propertyPath = `${base}/${tag.body.id}`;
    const created = await send('POST', `${propertyPath}/options`, 'alice', {
      name: 'Umami',
      icon: ' 🍄‍🟫 '
    });
    const optionPath = `${propertyPath}/options/${created.body.id}`;
    const renamed = await send('PATCH', optionPath, 'alice', {
      name: 'Savory'
    });
    const changed = await send('PATCH', optionPath, 'alice', { icon: '🍖' });
    const cleared = await send('PATCH', optionPath, 'alice', { icon: null });
    const plain = await send('POST', `${propertyPath}/options`, 'alice', {
      name: 'Bitter'
    });
    const property = await send('PUT', propertyPath, 'alice', {});

    expect(created.body).toMatchObject({ name: 'Umami', icon: '🍄‍🟫' });
    expect(renamed.body).toMatchObject({ name: 'Savory', icon: '🍄‍🟫' });
    expect(changed.body).toMatchObject({ name: 'Savory', icon: '🍖' });
    expect(cleared.body).toMatchObject({ name: 'Savory', icon: null });
    expect(plain.body).toMatchObject({ icon: null });
    expect(property.body.options).toEqual([
      { id: created.body.id, name: 'Savory', position: 0, icon: null },
      { id: plain.body.id, name: 'Bitter', position: 1, icon: null }
    ]);
  });

  it('places a property or an option given no position after its siblings', async () => {
    const base = `/maps/${ids.ramen}/pin_properties`;
    const before = await send('GET', base, 'alice');
    const created = await send('POST', base, 'alice', { name: 'Last' });
    const optionsPath = `${base}/${ids.taste}/options`;
    const option = await send('POST', optionsPath, 'alice', { name: 'Sour' });
    const listed = await send('GET', base, 'alice');
    const highest = Math.max(
      ...before.body.map(({ position }: { position: number }) => position)
    );

    expect(created.body.position).toBe(highest + 1);
    expect(option.body.position).toBe(1);
    expect(listed.body.at(-1).id).toBe(created.body.id);
    expect(
      listed.body
        .find(({ id }: { id: number }) => id === ids.taste)
        .options.map(({ name }: { name: string }) => name)
    ).toEqual(['Salty', 'Sour']);
  });

  it('answers 422 for an option icon that is not exactly one character', async () => {
    const options = `/maps/${ids.ramen}/pin_properties/${ids.taste}/options`;
    const [wordy, empty] = await Promise.all([
      send('POST', options, 'alice', { name: 'Wordy', icon: '🍜🍣' }),
      send('PATCH', `${options}/${ids.salty}`, 'alice', { icon: '' })
    ]);

    expect(wordy).toMatchObject({
      status: 422,
      body: { detail: 'Tag icon is invalid.' }
    });
    expect(empty).toMatchObject({
      status: 422,
      body: { detail: 'Tag icon is invalid.' }
    });
  });

  it('answers 400 for a position that is not a whole number', async () => {
    const rejected = await Promise.all(
      [null, '', -1, 1.5, true].map(
        async (position) =>
          (
            await send('POST', `/maps/${ids.ramen}/pin_properties`, 'alice', {
              name: 'Placed',
              position
            })
          ).status
      )
    );
    const accepted = await send(
      'POST',
      `/maps/${ids.ramen}/pin_properties`,
      'alice',
      { name: 'Placed', position: '4' }
    );

    expect(rejected).toEqual([400, 400, 400, 400, 400]);
    expect(accepted.body).toMatchObject({ name: 'Placed', position: 4 });
  });
});

describe('POST /maps/:mapId/chapters', () => {
  const ramenJourney = 1;
  const secretJourney = 2;
  const racedJourney = 3;
  const deletedJourney = 4;

  beforeAll(async () => {
    await db()
      .insert(journeys)
      .values([
        {
          id: racedJourney,
          userId: ids.alice,
          mapId: ids.ramen,
          createdAt: at(4),
          updatedAt: at(4)
        },
        {
          id: ramenJourney,
          userId: ids.alice,
          mapId: ids.ramen,
          createdAt: at(4),
          updatedAt: at(4)
        },
        {
          id: secretJourney,
          userId: ids.alice,
          mapId: ids.secret,
          createdAt: at(4),
          updatedAt: at(4)
        },
        {
          id: deletedJourney,
          userId: ids.alice,
          mapId: ids.ramen,
          createdAt: at(4),
          updatedAt: at(4)
        }
      ]);
    await db()
      .insert(journeyDeletions)
      .values({ journeyId: deletedJourney, createdAt: at(5) });
  });

  it('records a draft with its first revision on a map of someone else', async () => {
    const { status, body } = await send(
      'POST',
      `/maps/${dave.map}/chapters`,
      'carol',
      {
        title: 'A walk',
        content: CHAPTER_CONTENT,
        status: 'published',
        image_ids: [ids.chapterImage],
        journey_id: ''
      }
    );

    expect(status).toBe(200);

    const [revision, ...later] = await chapterRevisionsOf(body.id);
    const [chapter] = await db()
      .select()
      .from(chapters)
      .where(eq(chapters.id, body.id));

    expect(body).toMatchObject({
      map_id: dave.map,
      journey_id: null,
      title: 'A walk',
      status: 'draft',
      content: CHAPTER_CONTENT,
      map_features: { type: 'FeatureCollection', features: [] },
      image: null,
      image_url: '',
      author: { id: ids.carol, blocking: false, muting: false },
      map: { id: dave.map, name: 'Dave Diner', private: false },
      journal: null,
      editable: true,
      liked: false,
      likes_count: 0,
      comments_count: 0
    });
    expect(revision).toMatchObject({
      userId: ids.carol,
      title: 'A walk',
      status: 'draft',
      imageIds: []
    });
    expect(later).toEqual([]);
    expect(chapter?.currentRevisionId).toBe(revision?.id);
  });

  it('records the journey it was written from, once', async () => {
    const path = `/maps/${ids.ramen}/chapters`;
    const chapter = {
      title: 'A journey',
      content: CHAPTER_CONTENT,
      map_features: MAP_FEATURES
    };
    const recorded = await send('POST', path, 'alice', {
      ...chapter,
      journey_id: String(ramenJourney)
    });
    const repeated = await send('POST', path, 'alice', {
      ...chapter,
      journey_id: ramenJourney
    });

    expect(recorded.body).toMatchObject({
      journey_id: ramenJourney,
      map_features: MAP_FEATURES,
      journal: { id: 1, title: "Alice's journal" }
    });
    expect(repeated).toMatchObject({
      status: 409,
      body: { detail: 'A chapter has already been created for this journey.' }
    });
  });

  it('records one chapter for a journey sent twice at once', async () => {
    const responses = await Promise.all(
      [1, 2].map(() =>
        send('POST', `/maps/${ids.ramen}/chapters`, 'alice', {
          title: 'A race',
          content: CHAPTER_CONTENT,
          journey_id: racedJourney
        })
      )
    );
    const recorded = await db()
      .select({ id: chapters.id })
      .from(chapters)
      .where(eq(chapters.journeyId, racedJourney));

    expect(
      responses
        .map(({ status, body }) => [status, body.journey_id ?? body.detail])
        .sort()
    ).toEqual([
      [200, racedJourney],
      [409, 'A chapter has already been created for this journey.']
    ]);
    expect(recorded).toHaveLength(1);
  });

  it('answers 422 for a journey on another map and 404 for one of someone else or deleted', async () => {
    const chapter = { title: 'A journey', content: CHAPTER_CONTENT };

    expect(
      await send('POST', `/maps/${ids.ramen}/chapters`, 'alice', {
        ...chapter,
        journey_id: secretJourney
      })
    ).toMatchObject({
      status: 422,
      body: {
        detail:
          'The journey does not belong to the author or the map of the chapter.'
      }
    });
    expect(
      (
        await send('POST', `/maps/${dave.map}/chapters`, 'carol', {
          ...chapter,
          journey_id: ramenJourney
        })
      ).status
    ).toBe(404);
    expect(
      (
        await send('POST', `/maps/${ids.ramen}/chapters`, 'alice', {
          ...chapter,
          journey_id: 'first'
        })
      ).status
    ).toBe(404);
    expect(
      (
        await send('POST', `/maps/${ids.ramen}/chapters`, 'alice', {
          ...chapter,
          journey_id: deletedJourney
        })
      ).status
    ).toBe(404);
  });

  it('answers 422 with the messages of every invalid field', async () => {
    const path = `/maps/${ids.ramen}/chapters`;
    const blank = await send('POST', path, 'alice', { content: 'Hello' });
    const malformed = await send('POST', path, 'alice', {
      title: 'x'.repeat(101),
      content: { foo: 'bar' },
      map_features: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [181, 35] }
          }
        ]
      }
    });
    const japanese = await send(
      'POST',
      path,
      'alice',
      { title: ' ', content: CHAPTER_CONTENT },
      'ja'
    );

    expect(blank).toMatchObject({
      status: 422,
      body: {
        detail:
          'Chapter title is required. Chapter content is not a valid document.'
      }
    });
    expect(malformed).toMatchObject({
      status: 422,
      body: {
        detail:
          'Chapter title is too long. (Max: 100) Chapter content is not a valid document. Chapter map features are not a valid GeoJSON FeatureCollection.'
      }
    });
    expect(japanese).toMatchObject({
      status: 422,
      body: { detail: 'チャプターのタイトルを入力してください。' }
    });
  });

  it('answers 422 for a document that is too large', async () => {
    const { status, body } = await send(
      'POST',
      `/maps/${ids.ramen}/chapters`,
      'alice',
      {
        title: 'Long',
        content: { root: { text: 'x'.repeat(1024 * 1024) } }
      }
    );

    expect(status).toBe(422);
    expect(body.detail).toBe('Chapter content is too large.');
  });

  it('answers 404 on a map the user cannot see and 401 without a user', async () => {
    const chapter = { title: 'A walk', content: CHAPTER_CONTENT };

    expect(
      (await send('POST', `/maps/${ids.secret}/chapters`, 'bob', chapter))
        .status
    ).toBe(404);
    expect(
      (await send('POST', `/maps/${dave.map}/chapters`, 'alice', chapter))
        .status
    ).toBe(404);
    expect(
      (await send('POST', `/maps/${ids.ramen}/chapters`, undefined, chapter))
        .status
    ).toBe(401);
  });
});

describe('POST /maps/:mapId/journeys', () => {
  const path = `/maps/${dave.map}/journeys`;

  it('creates an unstarted journey on a referenceable map', async () => {
    const { status, body } = await send('POST', path, 'carol');
    const [row] = await db()
      .select()
      .from(journeys)
      .where(eq(journeys.id, body.id));

    expect(status).toBe(200);
    expect(body).toEqual({
      id: expect.any(Number),
      map_id: dave.map,
      started_at: null,
      finished_at: null,
      milestones: [],
      checkins: [],
      encoded_path: null,
      chapter_id: null,
      map: { id: dave.map, name: 'Dave Diner', private: false },
      created_at: expect.any(String),
      updated_at: body.created_at
    });
    expect(row).toMatchObject({
      userId: ids.carol,
      mapId: dave.map,
      encodedPath: null
    });
  });

  it('rejects a second unfinished journey on the same map until it finishes', async () => {
    expect(await send('POST', path, 'carol')).toEqual({
      status: 409,
      body: {
        title: 'An unfinished journey already exists on this map.',
        status: 409,
        detail: 'An unfinished journey already exists on this map.',
        type: 'tag:qoodish.com,2026:duplicate_unfinished_journey'
      }
    });
    expect((await send('POST', path, 'bob')).status).toBe(200);

    await db()
      .update(journeys)
      .set({ startedAt: at(2), finishedAt: at(3) })
      .where(and(eq(journeys.userId, ids.carol), eq(journeys.mapId, dave.map)));

    expect((await send('POST', path, 'carol')).status).toBe(200);
  });

  it('answers 404 on a map out of reach and 401 without a token', async () => {
    expect(await send('POST', path, 'alice')).toEqual({
      status: 404,
      body: notFound
    });
    expect(
      (await send('POST', `/maps/${ids.deletedMap}/journeys`, 'alice')).status
    ).toBe(404);
    expect((await send('POST', path)).status).toBe(401);
  });
});
