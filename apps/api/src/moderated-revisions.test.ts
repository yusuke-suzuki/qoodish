import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from './db/client.ts';
import {
  commentRevisions,
  journalRevisions,
  userRevisions
} from './db/schema.ts';
import {
  contentSnapshot,
  type RevisionRef,
  revisionContent,
  revisionContents
} from './moderated-revisions.ts';
import { at, IMAGE_BASE, ids, seedWorld } from './test/world.ts';

const db = () => database(env.DB);
const stamp = { createdAt: at(1), updatedAt: at(1) };

beforeAll(async () => {
  await seedWorld(env.DB);
  await db()
    .insert(commentRevisions)
    .values({
      id: 901,
      commentId: ids.pinComment,
      userId: ids.alice,
      body: 'Comment as reported',
      ...stamp
    });
  await db()
    .insert(journalRevisions)
    .values({
      id: 901,
      journalId: 1,
      userId: ids.alice,
      title: "Alice's journal",
      description: null,
      ...stamp
    });
  await db()
    .insert(userRevisions)
    .values([
      {
        id: 901,
        userId: ids.alice,
        name: 'Alice',
        biography: 'Ramen walker',
        imageId: ids.aliceImage,
        ...stamp
      },
      { id: 902, userId: ids.bob, name: 'Bob', imageId: null, ...stamp }
    ]);
});

describe('revisionContents', () => {
  it('reads each kind of content as its revision holds it, with its images', async () => {
    const refs: RevisionRef[] = [
      { type: 'Pin', moderatableId: ids.shoyu, revisionId: 1 },
      { type: 'Note', moderatableId: ids.shoyuNote, revisionId: 1 },
      { type: 'Comment', moderatableId: ids.pinComment, revisionId: 901 },
      { type: 'Map', moderatableId: ids.ramen, revisionId: 1 },
      { type: 'Chapter', moderatableId: ids.noodleStory, revisionId: 1 },
      { type: 'Journal', moderatableId: 1, revisionId: 901 },
      { type: 'User', moderatableId: ids.alice, revisionId: 901 },
      { type: 'User', moderatableId: ids.bob, revisionId: 902 }
    ];
    const contents = await revisionContents(db(), refs);

    expect(refs.map((ref) => revisionContent(contents, ref))).toEqual([
      { body: 'Shoyu Ramen', imageUrls: [] },
      {
        body: 'Notes on Shoyu Ramen',
        imageUrls: [
          `${IMAGE_BASE}/shoyu/public`,
          `${IMAGE_BASE}/shoyu-2/public`
        ]
      },
      { body: 'Comment as reported', imageUrls: [] },
      {
        body: 'Tokyo Ramen\nAbout Tokyo Ramen',
        imageUrls: [`${IMAGE_BASE}/ramen/public`]
      },
      {
        body: 'Noodle Story\nNoodles by the river',
        imageUrls: [`${IMAGE_BASE}/story/public`]
      },
      { body: "Alice's journal\n", imageUrls: [] },
      {
        body: 'Alice\nRamen walker',
        imageUrls: [`${IMAGE_BASE}/alice/public`]
      },
      { body: 'Bob\n', imageUrls: [] }
    ]);
  });

  it('reads nothing for a missing revision, one of other content or none recorded', async () => {
    const refs: RevisionRef[] = [
      { type: 'Pin', moderatableId: ids.shoyu, revisionId: 42 },
      { type: 'Pin', moderatableId: ids.latte, revisionId: 1 },
      { type: 'Journal', moderatableId: 1, revisionId: null }
    ];
    const contents = await revisionContents(db(), refs);

    expect(refs.map((ref) => revisionContent(contents, ref))).toEqual([
      null,
      null,
      null
    ]);
  });

  it('queries nothing without a revision to read', async () => {
    expect(await revisionContents(db(), [])).toEqual(new Map());
  });
});

describe('contentSnapshot', () => {
  it('lists the text and then the image URLs, cutting a long text', () => {
    expect(
      contentSnapshot({ body: 'Tokyo Ramen', imageUrls: ['https://a/1'] })
    ).toBe('Tokyo Ramen\nhttps://a/1');
    expect(
      contentSnapshot({ body: 'a'.repeat(1200), imageUrls: [] })?.length
    ).toBe(1000);
  });

  it('answers null for nothing to show', () => {
    expect(contentSnapshot(null)).toBeNull();
    expect(contentSnapshot({ body: ' ', imageUrls: [] })).toBeNull();
  });
});
