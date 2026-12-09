import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

const db = env.MIGRATION_DB;
const migration = env.TEST_MIGRATIONS.findIndex((m) =>
  m.name.startsWith('0020_')
);

async function rows(sql: string): Promise<Record<string, unknown>[]> {
  return (await db.prepare(sql).all()).results;
}

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migration + 1));
});

describe('0020_drop_post_views', () => {
  it('leaves the note tables without the views under the old names', async () => {
    expect(
      await rows(
        "SELECT type, name FROM sqlite_master WHERE name IN ('posts', 'post_revisions', 'post_revision_images', 'notes', 'note_revisions', 'note_revision_images') ORDER BY name"
      )
    ).toEqual([
      { type: 'table', name: 'note_revision_images' },
      { type: 'table', name: 'note_revisions' },
      { type: 'table', name: 'notes' }
    ]);
  });
});
