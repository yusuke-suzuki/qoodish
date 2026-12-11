import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import { images, pinRevisionImages, pinRevisions } from '../src/db/schema.ts';
import { runScript } from '../src/test/scripts.ts';
import { seedWorld } from '../src/test/world.ts';
import script from './clear-pin-revision-images.sql?raw';

const db = () => database(env.DB);

beforeAll(async () => {
  await seedWorld(env.DB);
});

describe('clear-pin-revision-images', () => {
  it('drops the images of pin revisions and keeps the revisions and images', async () => {
    const [revisionsBefore, imagesBefore, linksBefore] = await db().batch([
      db().select().from(pinRevisions),
      db().select().from(images),
      db().select().from(pinRevisionImages)
    ]);

    expect(linksBefore).not.toEqual([]);

    await runScript(script);
    await runScript(script);

    const [revisionsAfter, imagesAfter, linksAfter] = await db().batch([
      db().select().from(pinRevisions),
      db().select().from(images),
      db().select().from(pinRevisionImages)
    ]);

    expect(linksAfter).toEqual([]);
    expect(revisionsAfter).toEqual(revisionsBefore);
    expect(imagesAfter).toEqual(imagesBefore);
  });
});
