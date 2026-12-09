import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { currentTimestamp, database } from './db/client.ts';
import {
  blocks,
  moderationDecisions,
  pinPropertyOptions,
  pins
} from './db/schema.ts';
import { createNote, publishedNoteOf } from './notes.ts';
import {
  createPin,
  editablePinOf,
  handOverPinsOf,
  ownNoteOnPin,
  reviseNoteOnPin,
  reviseSharedPin,
  writeNoteOnPin
} from './pins.ts';
import { first } from './routing.ts';
import { pinRevisionsOf } from './test/records.ts';
import { ids, seedWorld } from './test/world.ts';
import { shownPin } from './visibility.ts';

const db = () => database(env.DB);
const readShoyu = async () =>
  first(await db().select().from(pins).where(eq(pins.id, ids.shoyu)));

beforeAll(async () => {
  await seedWorld(env.DB);
});

describe('reviseNoteOnPin by the pin owner', () => {
  it('answers 404 when the note to edit is no longer the author note', async () => {
    const before = await readShoyu();
    const authorNote = (
      await ownNoteOnPin(db(), ids.alice, { pinId: ids.shoyu })
    ).note;

    await expect(
      reviseNoteOnPin(
        db(),
        async () => ({
          pin: await readShoyu(),
          note: { ...authorNote, id: authorNote.id + 1000 }
        }),
        { editorId: ids.alice, body: 'Replaced', imageIds: undefined }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect((await readShoyu()).comment).toBe(before.comment);
  });
});

describe('handOverPinsOf', () => {
  it('mirrors the heir note images even when its text matches the pin', async () => {
    const now = currentTimestamp();
    const { id: pinId } = await db()
      .insert(pins)
      .values({
        mapId: ids.ramen,
        userId: ids.carol,
        name: 'Carol pin',
        comment: 'Same text',
        latitude: 35,
        longitude: 139,
        createdAt: now,
        updatedAt: now
      })
      .returning({ id: pins.id })
      .get();

    await createNote(db(), {
      pinId,
      authorId: ids.alice,
      body: 'Same text',
      imageIds: [ids.aliceImage]
    });
    await handOverPinsOf(db(), ids.carol);

    const pin = first(await db().select().from(pins).where(eq(pins.id, pinId)));
    const revisions = await pinRevisionsOf(pinId);

    expect(pin).toMatchObject({ userId: ids.alice, comment: 'Same text' });
    expect(revisions.at(-1)).toMatchObject({
      id: pin.currentRevisionId,
      imageIds: [ids.aliceImage]
    });
  });
  it('hands a pin over to the author of a removed note, keeping it hidden', async () => {
    const now = currentTimestamp();
    const { id: pinId } = await db()
      .insert(pins)
      .values({
        mapId: ids.ramen,
        userId: ids.carol,
        name: 'Carol pin with a removed note',
        comment: '',
        latitude: 35,
        longitude: 139,
        createdAt: now,
        updatedAt: now
      })
      .returning({ id: pins.id })
      .get();

    await createNote(db(), {
      pinId,
      authorId: ids.alice,
      body: 'Removed later',
      imageIds: []
    });

    const [decision] = await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Note',
        moderatableId:
          (await publishedNoteOf(db(), { pinId, authorId: ids.alice }))?.id ??
          0,
        outcome: 'removed',
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: now
      })
      .returning({ id: moderationDecisions.id });

    try {
      await handOverPinsOf(db(), ids.carol);

      expect(
        first(await db().select().from(pins).where(eq(pins.id, pinId)))
      ).toMatchObject({ userId: ids.alice });
      expect(await db().$count(pins, and(eq(pins.id, pinId), shownPin()))).toBe(
        0
      );
    } finally {
      await db()
        .delete(moderationDecisions)
        .where(eq(moderationDecisions.id, decision?.id ?? 0));
    }
  });
});

async function pinOnRamen(userId: number) {
  const now = currentTimestamp();

  return db()
    .insert(pins)
    .values({
      mapId: ids.ramen,
      userId,
      name: 'Pin on Ramen',
      comment: '',
      latitude: 35,
      longitude: 139,
      createdAt: now,
      updatedAt: now
    })
    .returning()
    .get();
}

function readOwnedByCarolFirst(pinId: number) {
  let reads = 0;

  return async () => {
    const pin = first(await db().select().from(pins).where(eq(pins.id, pinId)));

    reads += 1;

    return reads === 1 ? { ...pin, userId: ids.carol } : pin;
  };
}

describe('writeNoteOnPin', () => {
  it('mirrors the note on the pin when its author took the pin over after the read', async () => {
    const { id: pinId } = await pinOnRamen(ids.alice);

    await writeNoteOnPin(db(), readOwnedByCarolFirst(pinId), {
      authorId: ids.alice,
      body: 'Now mine',
      imageIds: []
    });

    const pin = first(await db().select().from(pins).where(eq(pins.id, pinId)));

    expect(pin.comment).toBe('Now mine');
    expect(
      await publishedNoteOf(db(), { pinId, authorId: ids.alice })
    ).toMatchObject({ body: 'Now mine' });
  });
});

describe('writeNoteOnPin by the pin owner', () => {
  it('answers 404 without writing when the owner can no longer write a note on the pin', async () => {
    const { id: pinId } = await pinOnRamen(ids.bob);
    const revisionsBefore = await pinRevisionsOf(pinId);

    await expect(
      writeNoteOnPin(
        db(),
        async () =>
          first(await db().select().from(pins).where(eq(pins.id, pinId))),
        { authorId: ids.bob, body: 'Not an editor any more', imageIds: [] }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(await publishedNoteOf(db(), { pinId, authorId: ids.bob })).toBe(
      undefined
    );
    expect(
      first(await db().select().from(pins).where(eq(pins.id, pinId)))
    ).toMatchObject({ comment: '', currentRevisionId: null });
    expect(await pinRevisionsOf(pinId)).toEqual(revisionsBefore);
  });
});

describe('revisePostOnPin', () => {
  it('mirrors the edit on the pin when its author took the pin over after the read', async () => {
    const created = await pinOnRamen(ids.alice);
    const readPin = readOwnedByCarolFirst(created.id);

    await writeNoteOnPin(
      db(),
      async () =>
        first(await db().select().from(pins).where(eq(pins.id, created.id))),
      { authorId: ids.alice, body: 'Before', imageIds: [] }
    );
    await reviseNoteOnPin(
      db(),
      async () => ({
        pin: await readPin(),
        note: (await ownNoteOnPin(db(), ids.alice, { pinId: created.id })).note
      }),
      { editorId: ids.alice, body: 'After', imageIds: undefined }
    );

    const pin = first(
      await db().select().from(pins).where(eq(pins.id, created.id))
    );

    expect(pin.comment).toBe('After');
    expect(
      await publishedNoteOf(db(), { pinId: created.id, authorId: ids.alice })
    ).toMatchObject({ body: 'After' });
  });
});

describe('revisePostOnPin by the pin owner', () => {
  it('keeps the pin property options when it carries twenty of them', async () => {
    const now = currentTimestamp();
    const optionIds: number[] = [];

    for (const offset of [0, 10]) {
      const options = await db()
        .insert(pinPropertyOptions)
        .values(
          Array.from({ length: 10 }, (_, index) => ({
            pinPropertyId: ids.taste,
            name: `Option ${offset + index}`,
            position: offset + index + 2,
            createdAt: now,
            updatedAt: now
          }))
        )
        .returning({ id: pinPropertyOptions.id });

      optionIds.push(...options.map(({ id }) => id));
    }
    const created = await createPin(db(), {
      mapId: ids.ramen,
      userId: ids.alice,
      changes: {
        name: 'Many options',
        comment: 'Before',
        latitude: 35,
        longitude: 139,
        imageIds: undefined,
        propertyOptionIds: optionIds
      }
    });
    const readPin = async () =>
      first(await db().select().from(pins).where(eq(pins.id, created.id)));

    await reviseNoteOnPin(
      db(),
      async () => ({
        pin: await readPin(),
        note: (await ownNoteOnPin(db(), ids.alice, { pinId: created.id })).note
      }),
      { editorId: ids.alice, body: 'After', imageIds: undefined }
    );

    const pin = await readPin();

    expect(pin.comment).toBe('After');
    expect((await pinRevisionsOf(created.id)).at(-1)).toMatchObject({
      id: pin.currentRevisionId,
      propertyOptionIds: optionIds
    });
  });
});

describe('reviseSharedPin', () => {
  it('writes nothing when the map owner blocks the editor after the read', async () => {
    const pin = await pinOnRamen(ids.carol);
    const carolViewer = {
      id: ids.carol,
      blocking: new Set<number>(),
      blockedBy: new Set<number>(),
      muting: new Set<number>()
    };
    let blockId: number | undefined;

    await expect(
      reviseSharedPin(
        db(),
        async () => {
          const read = await editablePinOf(db(), carolViewer, pin.id);

          if (blockId === undefined) {
            ({ id: blockId } = await db()
              .insert(blocks)
              .values({
                blockerId: ids.alice,
                blockedId: ids.carol,
                createdAt: currentTimestamp()
              })
              .returning({ id: blocks.id })
              .get());
          }

          return read;
        },
        {
          editorId: ids.carol,
          changes: {
            name: 'Blocked by the map owner',
            imageIds: undefined,
            propertyOptionIds: undefined
          }
        }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(
      first(await db().select().from(pins).where(eq(pins.id, pin.id)))
    ).toMatchObject({ name: pin.name, currentRevisionId: null });
    expect(await pinRevisionsOf(pin.id)).toEqual([]);

    await db()
      .delete(blocks)
      .where(eq(blocks.id, blockId ?? 0));
  });

  it('writes nothing when the editor can no longer edit the map after the read', async () => {
    const pin = await pinOnRamen(ids.alice);
    const bobViewer = {
      id: ids.bob,
      blocking: new Set<number>(),
      blockedBy: new Set<number>(),
      muting: new Set<number>()
    };
    let reads = 0;

    await expect(
      reviseSharedPin(
        db(),
        async () => {
          reads += 1;

          return reads === 1 ? pin : editablePinOf(db(), bobViewer, pin.id);
        },
        {
          editorId: ids.bob,
          changes: {
            name: 'Not an editor',
            imageIds: undefined,
            propertyOptionIds: undefined
          }
        }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(
      first(await db().select().from(pins).where(eq(pins.id, pin.id)))
    ).toMatchObject({ name: pin.name, currentRevisionId: null });
    expect(await pinRevisionsOf(pin.id)).toEqual([]);
  });
});
