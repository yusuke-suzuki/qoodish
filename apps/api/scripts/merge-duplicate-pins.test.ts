import { env } from 'cloudflare:test';
import { asc, eq, inArray } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import {
  journeyCheckins,
  milestones,
  moderationDecisions,
  noteRevisionImages,
  noteRevisions,
  notes,
  pinRevisionPropertyOptions,
  pinRevisions,
  pins
} from '../src/db/schema.ts';
import { get, send } from '../src/test/client.ts';
import { seedMe } from '../src/test/me.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, ids, seedWorld } from '../src/test/world.ts';
import script from './merge-duplicate-pins.sql?raw';

const db = () => database(env.DB);
const stamp = { createdAt: at(29), updatedAt: at(29) };
const shoyuPlace = { name: 'Shoyu Ramen', latitude: 35.7, longitude: 139.7 };
const tonkotsuPlace = {
  name: 'Tonkotsu Ramen',
  latitude: 35.72,
  longitude: 139.7
};

async function createOption(propertyId: number, name: string) {
  const { body } = await send(
    'POST',
    `/maps/${ids.ramen}/pin_properties/${propertyId}/options`,
    'alice',
    { name }
  );

  return body.id as number;
}

async function createPin(
  caller: string,
  pin: { name: string; latitude: number; longitude: number },
  comment: string,
  optionIds: number[] = []
): Promise<number> {
  const { status, body } = await send(
    'POST',
    `/maps/${ids.ramen}/pins`,
    caller,
    { ...pin, comment, property_option_ids: optionIds }
  );

  expect(status).toBe(200);

  return body.id;
}

async function noteOn(pinId: number) {
  const [note] = await db().select().from(notes).where(eq(notes.pinId, pinId));

  if (!note) {
    throw new Error(`no note on pin ${pinId}`);
  }

  return note;
}

async function allRows() {
  return db().batch([
    db().select().from(pins).orderBy(asc(pins.id)),
    db().select().from(pinRevisions).orderBy(asc(pinRevisions.id)),
    db()
      .select()
      .from(pinRevisionPropertyOptions)
      .orderBy(asc(pinRevisionPropertyOptions.id)),
    db().select().from(notes).orderBy(asc(notes.id)),
    db().select().from(noteRevisions).orderBy(asc(noteRevisions.id)),
    db().select().from(noteRevisionImages).orderBy(asc(noteRevisionImages.id)),
    db().select().from(milestones).orderBy(asc(milestones.id)),
    db().select().from(journeyCheckins).orderBy(asc(journeyCheckins.id))
  ]);
}

async function optionIdsOf(revisionId: number | null) {
  const rows = await db()
    .select({ id: pinRevisionPropertyOptions.pinPropertyOptionId })
    .from(pinRevisionPropertyOptions)
    .where(eq(pinRevisionPropertyOptions.pinRevisionId, revisionId ?? 0))
    .orderBy(asc(pinRevisionPropertyOptions.pinPropertyOptionId));

  return rows.map(({ id }) => id);
}

async function latestRevisionOf(pinId: number) {
  const revisions = await db()
    .select()
    .from(pinRevisions)
    .where(eq(pinRevisions.pinId, pinId))
    .orderBy(asc(pinRevisions.id));

  return revisions.at(-1);
}

describe('merge-duplicate-pins', () => {
  let umami: number;
  let mild: number;
  let hot: number;
  let removedTonkotsu: number;
  let tonkotsuCopy: number;
  let carolMilestone: number;
  let aliceMilestone: number;
  let carolCopy: number;
  let aliceRepeat: number;
  let aliceAgain: number;
  let elsewhere: number;
  let notesBefore: Record<string, typeof notes.$inferSelect>;
  let shoyuRevisionBefore: number | null;
  let merged: Awaited<ReturnType<typeof allRows>>;

  beforeAll(async () => {
    await seedWorld(env.DB);
    await seedMe(env.DB);

    umami = await createOption(ids.taste, 'Umami');

    const spice = await send(
      'POST',
      `/maps/${ids.ramen}/pin_properties`,
      'alice',
      { name: 'Spice', multiple: false }
    );
    mild = await createOption(spice.body.id, 'Mild');
    hot = await createOption(spice.body.id, 'Hot');

    carolCopy = await createPin('carol', shoyuPlace, 'Carol tried it', [
      umami,
      mild
    ]);
    aliceRepeat = await createPin('alice', shoyuPlace, 'Notes on Shoyu Ramen');
    aliceAgain = await createPin('alice', shoyuPlace, 'Back for more', [hot]);
    elsewhere = await createPin(
      'carol',
      { ...shoyuPlace, latitude: 35.71 },
      'Next door'
    );

    removedTonkotsu = await createPin('alice', tonkotsuPlace, 'Rich broth');
    await db()
      .insert(moderationDecisions)
      .values({
        moderatableType: 'Pin',
        moderatableId: removedTonkotsu,
        outcome: 'removed',
        reason: 'Reviewed',
        staffMemberId: 1,
        createdAt: at(29)
      });
    tonkotsuCopy = await createPin('carol', tonkotsuPlace, 'Worth the queue');

    [{ id: carolMilestone }, { id: aliceMilestone }] = await db()
      .insert(milestones)
      .values(
        [carolCopy, aliceAgain].map((pinId, index) => ({
          journeyId: 2,
          pinId,
          ...shoyuPlace,
          position: index + 1,
          ...stamp
        }))
      )
      .returning({ id: milestones.id });
    await db()
      .insert(journeyCheckins)
      .values({
        journeyId: 2,
        pinId: carolCopy,
        name: 'Shoyu Ramen',
        latitude: 35.7,
        longitude: 139.7,
        note: '',
        checkedInAt: at(29),
        status: 'recorded',
        ...stamp
      });

    notesBefore = {
      carol: await noteOn(carolCopy),
      repeat: await noteOn(aliceRepeat),
      again: await noteOn(aliceAgain),
      elsewhere: await noteOn(elsewhere),
      tonkotsu: await noteOn(tonkotsuCopy)
    };
    shoyuRevisionBefore =
      (await db().select().from(pins).where(eq(pins.id, ids.shoyu)))[0]
        ?.currentRevisionId ?? null;

    await runScript(script);
    merged = await allRows();
  });

  it('keeps the oldest pin of a place, with the tags of every copy', async () => {
    const [shoyu] = await db()
      .select()
      .from(pins)
      .where(eq(pins.id, ids.shoyu));
    const revision = await latestRevisionOf(ids.shoyu);

    expect(shoyu).toMatchObject({
      status: 'published',
      userId: ids.alice,
      currentRevisionId: revision?.id
    });
    expect(revision?.id).not.toBe(shoyuRevisionBefore);
    expect(revision).toMatchObject({
      ...shoyuPlace,
      status: 'published',
      userId: ids.alice
    });
    expect(await optionIdsOf(shoyu?.currentRevisionId ?? null)).toEqual([
      ids.salty,
      ids.sweet,
      umami,
      mild
    ]);
  });

  it('deletes the copies with a revision that keeps their tags', async () => {
    const copies = await db()
      .select()
      .from(pins)
      .where(inArray(pins.id, [carolCopy, aliceRepeat, aliceAgain]))
      .orderBy(asc(pins.id));

    for (const copy of copies) {
      const revision = await latestRevisionOf(copy.id);

      expect(copy).toMatchObject({
        status: 'deleted',
        currentRevisionId: revision?.id
      });
      expect(revision).toMatchObject({
        ...shoyuPlace,
        status: 'deleted',
        userId: copy.userId
      });
    }

    expect(await optionIdsOf(copies[0]?.currentRevisionId ?? null)).toEqual([
      umami,
      mild
    ]);
    expect(await optionIdsOf(copies[2]?.currentRevisionId ?? null)).toEqual([
      hot
    ]);
  });

  it('moves the notes of the copies onto the kept pin', async () => {
    const moved = await db()
      .select()
      .from(notes)
      .where(inArray(notes.id, [notesBefore.carol.id, notesBefore.again.id]))
      .orderBy(asc(notes.id));

    expect(moved).toEqual([
      { ...notesBefore.carol, pinId: ids.shoyu },
      { ...notesBefore.again, pinId: ids.shoyu }
    ]);

    const { body } = await get(`/pins/${ids.shoyu}`, 'alice');

    expect(body.notes.map(({ id }: { id: number }) => id)).toEqual(
      expect.arrayContaining([
        ids.shoyuNote,
        notesBefore.carol.id,
        notesBefore.again.id
      ])
    );
    expect(body.notes).toHaveLength(3);
  });

  it('deletes a note that repeats an earlier one of the same author', async () => {
    const [repeat] = await db()
      .select()
      .from(notes)
      .where(eq(notes.id, notesBefore.repeat.id));
    const [revision] = await db()
      .select()
      .from(noteRevisions)
      .where(eq(noteRevisions.id, repeat?.currentRevisionId ?? 0));

    expect(repeat).toMatchObject({
      pinId: ids.shoyu,
      status: 'deleted',
      body: 'Notes on Shoyu Ramen'
    });
    expect(revision).toMatchObject({
      noteId: notesBefore.repeat.id,
      status: 'deleted',
      body: 'Notes on Shoyu Ramen',
      userId: ids.alice
    });

    const [kept] = await db()
      .select()
      .from(notes)
      .where(eq(notes.id, ids.shoyuNote));

    expect(kept).toMatchObject({ status: 'published', currentRevisionId: 1 });
  });

  it('moves the milestones and check-ins of the copies', async () => {
    const [checkin] = await db()
      .select()
      .from(journeyCheckins)
      .where(eq(journeyCheckins.journeyId, 2));

    expect(
      await db()
        .select({
          id: milestones.id,
          pinId: milestones.pinId,
          name: milestones.name
        })
        .from(milestones)
        .where(inArray(milestones.id, [carolMilestone, aliceMilestone]))
        .orderBy(asc(milestones.id))
    ).toEqual([
      { id: carolMilestone, pinId: ids.shoyu, name: shoyuPlace.name },
      { id: aliceMilestone, pinId: null, name: shoyuPlace.name }
    ]);
    expect(checkin?.pinId).toBe(ids.shoyu);
  });

  it('leaves a pin at another place as it was', async () => {
    const [pin] = await db().select().from(pins).where(eq(pins.id, elsewhere));
    const [note] = await db()
      .select()
      .from(notes)
      .where(eq(notes.id, notesBefore.elsewhere.id));

    expect(pin?.status).toBe('published');
    expect(note).toEqual(notesBefore.elsewhere);
  });

  it('leaves out a pin removed by moderation', async () => {
    const tonkotsu = await db()
      .select({ id: pins.id, status: pins.status })
      .from(pins)
      .where(inArray(pins.id, [removedTonkotsu, tonkotsuCopy]))
      .orderBy(asc(pins.id));
    const [note] = await db()
      .select()
      .from(notes)
      .where(eq(notes.id, notesBefore.tonkotsu.id));

    expect(tonkotsu).toEqual([
      { id: removedTonkotsu, status: 'published' },
      { id: tonkotsuCopy, status: 'published' }
    ]);
    expect(note).toEqual(notesBefore.tonkotsu);
  });

  it('changes nothing when run again', async () => {
    await runScript(script);

    expect(await allRows()).toEqual(merged);
  });
});
