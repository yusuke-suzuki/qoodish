import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  constraintViolated,
  currentTimestamp,
  type Database,
  database
} from './db/client.ts';
import {
  blocks,
  coauthorships,
  moderationDecisions,
  notes,
  notifications,
  pinPropertyOptions,
  pins
} from './db/schema.ts';
import { createNote } from './notes.ts';
import {
  createPin,
  discardPin,
  editablePinOf,
  handOverPinsOf,
  ownNoteOnPin,
  restoreNote,
  restorePin,
  reviseNoteOnPin,
  reviseSharedPin,
  withdrawNote,
  writeNoteOnPin
} from './pins.ts';
import { first } from './routing.ts';
import { notesOf, pinRevisionsOf } from './test/records.ts';
import { ids, seedWorld } from './test/world.ts';
import { postablePinBy, shownPin } from './visibility.ts';

const db = () => database(env.DB);

async function publishedNoteBy(pinId: number, authorId: number) {
  return (await notesOf(pinId)).find(
    (note) => note.userId === authorId && note.status === 'published'
  );
}

beforeAll(async () => {
  await seedWorld(env.DB);
});

describe('handOverPinsOf', () => {
  it('hands a pin over to the earliest other note author, leaving its revisions alone', async () => {
    const { id: pinId } = await pinOnRamen(ids.carol);

    await createNote(db(), {
      pinId,
      authorId: ids.alice,
      body: 'Heir note',
      imageIds: [ids.aliceImage]
    });

    const revisionsBefore = await pinRevisionsOf(pinId);

    await handOverPinsOf(db(), ids.carol);

    expect(
      first(await db().select().from(pins).where(eq(pins.id, pinId)))
    ).toMatchObject({
      userId: ids.alice,
      currentRevisionId: null
    });
    expect(await pinRevisionsOf(pinId)).toEqual(revisionsBefore);
  });
  it('hands a pin over to the author of a removed note, keeping it hidden', async () => {
    const now = currentTimestamp();
    const { id: pinId } = await db()
      .insert(pins)
      .values({
        mapId: ids.ramen,
        userId: ids.carol,
        name: 'Carol pin with a removed note',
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
        moderatableId: (await publishedNoteBy(pinId, ids.alice))?.id ?? 0,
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
      latitude: 35,
      longitude: 139,
      createdAt: now,
      updatedAt: now
    })
    .returning()
    .get();
}

describe('writeNoteOnPin', () => {
  it('writes the note of the pin author without touching the pin', async () => {
    const created = await pinOnRamen(ids.alice);
    const readPin = async () =>
      first(await db().select().from(pins).where(eq(pins.id, created.id)));

    await writeNoteOnPin(db(), readPin, {
      authorId: ids.alice,
      body: 'Mine',
      imageIds: [ids.aliceImage]
    });

    expect(await readPin()).toEqual(created);
    expect(await pinRevisionsOf(created.id)).toEqual([]);
    expect(await publishedNoteBy(created.id, ids.alice)).toMatchObject({
      body: 'Mine'
    });
  });

  it('answers 404 without writing when the author can no longer write on the pin after the read', async () => {
    const { id: pinId } = await pinOnRamen(ids.bob);
    let reads = 0;

    await expect(
      writeNoteOnPin(
        db(),
        async () => {
          reads += 1;

          return first(
            await db()
              .select()
              .from(pins)
              .where(
                and(
                  eq(pins.id, pinId),
                  reads === 1 ? undefined : postablePinBy(ids.bob)
                )
              )
          );
        },
        { authorId: ids.bob, body: 'Not an editor any more', imageIds: [] }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(await publishedNoteBy(pinId, ids.bob)).toBe(undefined);
  });
});

describe('reviseNoteOnPin', () => {
  it('revises the note of the pin author, leaving the pin and its twenty property options alone', async () => {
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
    const revisionsBefore = await pinRevisionsOf(created.id);

    await reviseNoteOnPin(
      db(),
      async () => ({
        pin: await readPin(),
        note: (
          await ownNoteOnPin(db(), ids.alice, {
            pinId: created.id,
            noteId: (await notesOf(created.id))[0]?.id ?? 0
          })
        ).note
      }),
      { editorId: ids.alice, body: 'After', imageIds: undefined }
    );

    expect(await readPin()).toEqual(created);
    expect(await pinRevisionsOf(created.id)).toEqual(revisionsBefore);
    expect(revisionsBefore.at(-1)).toMatchObject({
      id: created.currentRevisionId,
      propertyOptionIds: optionIds
    });
    expect(await publishedNoteBy(created.id, ids.alice)).toMatchObject({
      body: 'After'
    });
  });

  it('answers 404 without writing when the note was withdrawn after the read', async () => {
    const { id: pinId } = await pinOnRamen(ids.alice);
    const readPin = async () =>
      first(await db().select().from(pins).where(eq(pins.id, pinId)));

    await writeNoteOnPin(db(), readPin, {
      authorId: ids.alice,
      body: 'Before',
      imageIds: []
    });

    const read = await ownNoteOnPin(db(), ids.alice, {
      pinId,
      noteId: (await notesOf(pinId))[0]?.id ?? 0
    });
    let reads = 0;

    await withdrawNote(db(), async () => read, ids.alice);
    await expect(
      reviseNoteOnPin(
        db(),
        async () => {
          reads += 1;

          return reads === 1
            ? read
            : ownNoteOnPin(db(), ids.alice, { pinId, noteId: read.note.id });
        },
        { editorId: ids.alice, body: 'After', imageIds: undefined }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(
      first(await db().select().from(notes).where(eq(notes.id, read.note.id)))
    ).toMatchObject({ body: 'Before', status: 'deleted' });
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

const carolViewer = {
  id: ids.carol,
  blocking: new Set<number>(),
  blockedBy: new Set<number>(),
  muting: new Set<number>()
};

function interruptedBeforeBatch(
  number: number,
  interrupt: () => Promise<unknown>
): Database {
  const target = db();
  let batches = 0;

  return new Proxy(target, {
    get(object, property, receiver) {
      if (property !== 'batch') {
        return Reflect.get(object, property, receiver);
      }

      return async (...args: Parameters<Database['batch']>) => {
        batches += 1;

        if (batches === number) {
          await interrupt();
        }

        return object.batch(...args);
      };
    }
  });
}

const aliceViewer = { ...carolViewer, id: ids.alice };

const deletionNoticesOn = (noteId: number) =>
  db()
    .select({
      notifierId: notifications.notifierId,
      recipientId: notifications.recipientId
    })
    .from(notifications)
    .where(
      and(
        eq(notifications.key, 'note_deleted'),
        eq(notifications.notifiableId, noteId)
      )
    );

describe('discardPin', () => {
  it('tells the writer of a note posted after the read whose pin it hides', async () => {
    const { id: pinId } = await pinOnRamen(ids.alice);

    await discardPin(
      interruptedBeforeBatch(2, () =>
        createNote(db(), {
          pinId,
          authorId: ids.carol,
          body: 'Posted during the deletion',
          imageIds: []
        })
      ),
      aliceViewer,
      pinId
    );

    const [posted] = await notesOf(pinId);

    expect(await deletionNoticesOn(posted?.id ?? 0)).toEqual([
      { notifierId: ids.alice, recipientId: ids.carol }
    ]);
  });

  it('keeps a second notice of the same deletion out of the database', async () => {
    const notice = {
      key: 'note_deleted',
      notifiableType: 'Note',
      notifiableId: ids.shoyuNote,
      notifierType: 'User',
      notifierId: ids.alice,
      recipientType: 'User',
      recipientId: ids.bob,
      createdAt: currentTimestamp(),
      updatedAt: currentTimestamp()
    };

    await db().insert(notifications).values(notice);

    try {
      const error = await db()
        .insert(notifications)
        .values(notice)
        .catch((failure: unknown) => failure);

      expect(
        constraintViolated(
          error,
          'UNIQUE',
          notifications.notifiableId,
          notifications.notifierId,
          notifications.recipientId
        )
      ).toBe(true);
      await db()
        .insert(notifications)
        .values({ ...notice, key: 'liked' });
      await db()
        .insert(notifications)
        .values({ ...notice, key: 'liked' });
    } finally {
      await db()
        .delete(notifications)
        .where(
          and(
            eq(notifications.notifiableId, ids.shoyuNote),
            eq(notifications.notifierId, ids.alice),
            eq(notifications.recipientId, ids.bob)
          )
        );
    }
  });
});

describe('restorePin', () => {
  it('answers 404 without publishing when the restorer loses the map after the read', async () => {
    const { id: pinId } = await pinOnRamen(ids.carol);

    await discardPin(db(), carolViewer, pinId);

    try {
      await expect(
        restorePin(
          interruptedBeforeBatch(1, () =>
            db()
              .delete(coauthorships)
              .where(
                and(
                  eq(coauthorships.mapId, ids.ramen),
                  eq(coauthorships.userId, ids.carol)
                )
              )
          ),
          carolViewer,
          pinId
        )
      ).rejects.toMatchObject({ status: 404 });
      expect(
        first(await db().select().from(pins).where(eq(pins.id, pinId)))
      ).toMatchObject({ status: 'deleted' });
    } finally {
      const now = currentTimestamp();

      await db().insert(coauthorships).values({
        mapId: ids.ramen,
        userId: ids.carol,
        createdAt: now,
        updatedAt: now
      });
    }
  });
});

describe('restoreNote', () => {
  it('answers 404 without publishing when the pin is deleted after the read', async () => {
    const created = await pinOnRamen(ids.alice);
    const readPin = async () =>
      first(await db().select().from(pins).where(eq(pins.id, created.id)));

    await writeNoteOnPin(db(), readPin, {
      authorId: ids.carol,
      body: 'Restored too late',
      imageIds: []
    });

    const noteId = (await publishedNoteBy(created.id, ids.carol))?.id ?? 0;

    await withdrawNote(
      db(),
      () => ownNoteOnPin(db(), ids.carol, { pinId: created.id, noteId }),
      ids.carol
    );

    await expect(
      restoreNote(
        interruptedBeforeBatch(1, () =>
          db()
            .update(pins)
            .set({ status: 'deleted' })
            .where(eq(pins.id, created.id))
        ),
        carolViewer,
        { pinId: created.id, noteId }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(
      first(await db().select().from(notes).where(eq(notes.id, noteId)))
    ).toMatchObject({ status: 'deleted' });
  });
});
