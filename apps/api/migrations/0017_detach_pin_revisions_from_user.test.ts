import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

const db = env.MIGRATION_DB;
const migration = env.TEST_MIGRATIONS.findIndex((m) =>
  m.name.startsWith('0017_')
);
const now = '2026-01-01T00:00:00Z';

async function rows(sql: string): Promise<Record<string, unknown>[]> {
  return (await db.prepare(sql).all()).results;
}

async function run(...statements: string[]): Promise<void> {
  await db.batch(statements.map((sql) => db.prepare(sql)));
}

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migration));
  await run(
    `INSERT INTO users (id, created_at, uid, updated_at) VALUES (1, '${now}', 'a', '${now}'), (2, '${now}', 'b', '${now}')`,
    `INSERT INTO images (id, created_at, updated_at, url, user_id) VALUES (1, '${now}', '${now}', 'a', 1), (2, '${now}', '${now}', 'b', 1)`,
    `INSERT INTO maps (id, created_at, description, name, updated_at, user_id) VALUES (1, '${now}', '', 'm', '${now}', 1)`,
    `INSERT INTO pins (id, comment, created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES (1, 'first', '${now}', 1, 2, 1, 'p', '${now}', 1), (2, '', '${now}', 3, 4, 1, 'q', '${now}', 1)`,
    `INSERT INTO pin_revisions (id, comment, created_at, latitude, longitude, name, pin_id, updated_at, user_id) VALUES (1, 'first', '${now}', 1, 2, 'p', 1, '${now}', 1), (2, 'second', '${now}', 1, 2, 'p', 1, '${now}', 2), (3, 'gone', '${now}', 3, 4, 'q', 2, '${now}', 1)`,
    'DELETE FROM pin_revisions WHERE id = 3',
    'UPDATE pins SET current_revision_id = 2 WHERE id = 1',
    `INSERT INTO pin_revision_images (id, created_at, image_id, pin_revision_id, updated_at) VALUES (1, '${now}', 1, 1, '${now}'), (2, '${now}', 2, 2, '${now}')`,
    `INSERT INTO pin_properties (id, map_id, name, created_at, updated_at) VALUES (1, 1, 'heat', '${now}', '${now}')`,
    `INSERT INTO pin_property_options (id, pin_property_id, name, created_at, updated_at) VALUES (1, 1, 'hot', '${now}', '${now}')`,
    `INSERT INTO pin_revision_property_options (id, pin_revision_id, pin_property_option_id, created_at, updated_at) VALUES (1, 2, 1, '${now}', '${now}')`
  );
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migration + 1));
});

describe('0017_detach_pin_revisions_from_user', () => {
  it('lets a pin revision outlive the user who made it', async () => {
    expect(
      await rows("SELECT name FROM sqlite_master WHERE name GLOB '__*'")
    ).toEqual([]);
    expect(
      await rows('SELECT id, user_id FROM pin_revisions ORDER BY id')
    ).toEqual([
      { id: 1, user_id: 1 },
      { id: 2, user_id: 2 }
    ]);

    await run('UPDATE pin_revisions SET user_id = NULL WHERE user_id = 2');

    expect(
      await rows('SELECT id, user_id FROM pin_revisions ORDER BY id')
    ).toEqual([
      { id: 1, user_id: 1 },
      { id: 2, user_id: null }
    ]);
  });

  it('keeps every row of the rebuilt table and of the rows that reference it', async () => {
    expect(
      await rows(
        'SELECT id, comment, name, pin_id, status FROM pin_revisions ORDER BY id'
      )
    ).toEqual([
      {
        id: 1,
        comment: 'first',
        name: 'p',
        pin_id: 1,
        status: 'published'
      },
      {
        id: 2,
        comment: 'second',
        name: 'p',
        pin_id: 1,
        status: 'published'
      }
    ]);
    expect(
      await rows(
        'SELECT id, current_revision_id, updated_at FROM pins ORDER BY id'
      )
    ).toEqual([
      { id: 1, current_revision_id: 2, updated_at: now },
      { id: 2, current_revision_id: null, updated_at: now }
    ]);
    expect(
      await rows(
        'SELECT id, image_id, pin_revision_id FROM pin_revision_images ORDER BY id'
      )
    ).toEqual([
      { id: 1, image_id: 1, pin_revision_id: 1 },
      { id: 2, image_id: 2, pin_revision_id: 2 }
    ]);
    expect(
      await rows(
        'SELECT id, pin_revision_id, pin_property_option_id FROM pin_revision_property_options'
      )
    ).toEqual([{ id: 1, pin_revision_id: 2, pin_property_option_id: 1 }]);
  });

  it('keeps the autoincrement sequence, so a deleted id is not reused', async () => {
    expect(
      await rows("SELECT seq FROM sqlite_sequence WHERE name = 'pin_revisions'")
    ).toEqual([{ seq: 3 }]);
  });

  it('keeps the foreign keys of the rebuilt table and of the rows that reference it', async () => {
    expect(await rows('PRAGMA foreign_key_check')).toEqual([]);

    await expect(
      run(
        `INSERT INTO pin_revisions (comment, created_at, latitude, longitude, name, pin_id, updated_at) VALUES ('', '${now}', 0, 0, 'x', 99, '${now}')`
      )
    ).rejects.toThrow(/FOREIGN KEY/);
    await expect(
      run(
        `INSERT INTO pin_revisions (comment, created_at, latitude, longitude, name, pin_id, updated_at, user_id) VALUES ('', '${now}', 0, 0, 'x', 1, '${now}', 99)`
      )
    ).rejects.toThrow(/FOREIGN KEY/);
    await expect(run('DELETE FROM pin_revisions WHERE id = 1')).rejects.toThrow(
      /FOREIGN KEY/
    );
    await expect(run('DELETE FROM pin_revisions WHERE id = 2')).rejects.toThrow(
      /FOREIGN KEY/
    );
  });

  it('keeps the indexes of the rebuilt table', async () => {
    expect(
      (await rows('PRAGMA index_list(pin_revisions)'))
        .map((index) => index.name)
        .sort()
    ).toEqual([
      'index_pin_revisions_on_pin_id',
      'index_pin_revisions_on_pin_id_and_id',
      'index_pin_revisions_on_user_id'
    ]);
  });
});
