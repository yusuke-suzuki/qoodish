import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

const db = env.MIGRATION_DB;
const migration = env.TEST_MIGRATIONS.findIndex((m) =>
  m.name.startsWith('0038_')
);
const now = '2026-01-01T00:00:00Z';
const emptied = [
  'pins',
  'pin_revisions',
  'pin_revision_property_options',
  'notes',
  'note_revisions',
  'note_revision_images',
  'journey_checkins',
  'journey_checkin_images',
  'journey_checkin_deletions',
  'journey_checkin_restorations',
  'milestones',
  'milestone_deletions',
  'milestone_restorations'
];
const before = new Map<string, Record<string, unknown>[]>();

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
    `INSERT INTO images (id, created_at, updated_at, url, user_id) VALUES (1, '${now}', '${now}', 'a', 1)`,
    `INSERT INTO maps (id, created_at, description, name, updated_at, user_id) VALUES (1, '${now}', '', 'm', '${now}', 1)`,
    `INSERT INTO journeys (id, created_at, updated_at, user_id) VALUES (1, '${now}', '${now}', 1)`,
    `INSERT INTO pin_properties (id, map_id, name, created_at, updated_at) VALUES (1, 1, 'heat', '${now}', '${now}')`,
    `INSERT INTO pin_property_options (id, pin_property_id, name, created_at, updated_at) VALUES (1, 1, 'hot', '${now}', '${now}')`,
    `INSERT INTO pins (id, created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES (1, '${now}', 1, 2, 1, 'Shoyu Ramen', '${now}', 1), (2, '${now}', 3, 4, 1, 'Matcha Latte', '${now}', 2), (3, '${now}', 5, 6, 1, 'Gone Curry', '${now}', 1)`,
    'DELETE FROM pins WHERE id = 3',
    `INSERT INTO pin_revisions (id, created_at, latitude, longitude, name, pin_id, updated_at, user_id) VALUES (1, '${now}', 1, 2, 'Shoyu', 1, '${now}', 1), (2, '${now}', 1, 2, 'Shoyu Ramen', 1, '${now}', 2), (3, '${now}', 3, 4, 'Matcha Latte', 2, '${now}', NULL)`,
    'UPDATE pins SET current_revision_id = 2 WHERE id = 1',
    `INSERT INTO pin_revision_property_options (id, pin_revision_id, pin_property_option_id, created_at, updated_at) VALUES (1, 2, 1, '${now}', '${now}')`,
    `INSERT INTO notes (id, body, created_at, pin_id, updated_at, user_id) VALUES (1, 'Rich broth', '${now}', 1, '${now}', 1), (2, 'Bitter tea', '${now}', 2, '${now}', 2)`,
    `INSERT INTO note_revisions (id, body, created_at, note_id, updated_at, user_id) VALUES (1, 'Broth', '${now}', 1, '${now}', 1), (2, 'Rich broth', '${now}', 1, '${now}', 1)`,
    'UPDATE notes SET current_revision_id = 2 WHERE id = 1',
    `INSERT INTO note_revision_images (id, created_at, image_id, note_revision_id, updated_at) VALUES (1, '${now}', 1, 2, '${now}')`,
    `INSERT INTO journey_checkins (id, checked_in_at, created_at, journey_id, latitude, longitude, name, pin_id, updated_at) VALUES (1, '${now}', '${now}', 1, 1, 2, 'At Shoyu', 1, '${now}'), (2, '${now}', '${now}', 1, 7, 8, 'Off the map', NULL, '${now}')`,
    `INSERT INTO journey_checkin_images (id, created_at, image_id, journey_checkin_id) VALUES (1, '${now}', 1, 1)`,
    `INSERT INTO journey_checkin_deletions (id, created_at, journey_checkin_id) VALUES (1, '${now}', 1)`,
    `INSERT INTO journey_checkin_restorations (id, created_at, journey_checkin_deletion_id) VALUES (1, '${now}', 1)`,
    `INSERT INTO journey_checkin_deletions (id, created_at, journey_checkin_id) VALUES (2, '${now}', 1)`,
    `INSERT INTO milestones (id, created_at, journey_id, latitude, longitude, name, pin_id, position, updated_at) VALUES (1, '${now}', 1, 1, 2, 'Shoyu', 1, 0, '${now}'), (2, '${now}', 1, 3, 4, 'Latte', 2, 1, '${now}')`,
    `INSERT INTO milestone_deletions (id, created_at, milestone_id) VALUES (1, '${now}', 1)`,
    `INSERT INTO milestone_restorations (id, created_at, milestone_deletion_id) VALUES (1, '${now}', 1)`,
    `INSERT INTO milestone_deletions (id, created_at, milestone_id) VALUES (2, '${now}', 1)`
  );

  for (const table of emptied) {
    before.set(table, await rows(`SELECT * FROM ${table} ORDER BY id`));
  }

  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migration + 1));
});

describe('0038_pins_without_author', () => {
  it('keeps the autoincrement sequence, so a deleted id is not reused', async () => {
    expect(
      await rows("SELECT seq FROM sqlite_sequence WHERE name = 'pins'")
    ).toEqual([{ seq: 3 }]);
  });

  it('lets a pin be recorded without the user who placed it', async () => {
    expect(
      await rows("SELECT name FROM sqlite_master WHERE name GLOB '__*'")
    ).toEqual([]);

    await run(
      `INSERT INTO pins (id, created_at, latitude, longitude, map_id, name, updated_at) VALUES (10, '${now}', 0, 0, 1, 'Placed by nobody', '${now}')`,
      `INSERT INTO pins (id, created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES (11, '${now}', 0, 0, 1, 'Placed by someone gone', '${now}', 99)`
    );

    expect(
      await rows('SELECT id, user_id FROM pins WHERE id >= 10 ORDER BY id')
    ).toEqual([
      { id: 10, user_id: null },
      { id: 11, user_id: 99 }
    ]);

    await run('DELETE FROM pins WHERE id >= 10');
  });

  it('keeps every row of the rebuilt table and of the rows that reference it', async () => {
    for (const table of emptied) {
      expect(await rows(`SELECT * FROM ${table} ORDER BY id`)).toEqual(
        before.get(table)
      );
    }
  });

  it('keeps the foreign keys of the rebuilt table and of the rows that reference it', async () => {
    expect(await rows('PRAGMA foreign_key_check')).toEqual([]);

    await expect(
      run(
        `INSERT INTO pins (created_at, latitude, longitude, map_id, name, updated_at) VALUES ('${now}', 0, 0, 99, 'x', '${now}')`
      )
    ).rejects.toThrow(/FOREIGN KEY/);
    await expect(
      run(
        `INSERT INTO notes (body, created_at, pin_id, updated_at, user_id) VALUES ('x', '${now}', 99, '${now}', 1)`
      )
    ).rejects.toThrow(/FOREIGN KEY/);
    await expect(run('DELETE FROM pins WHERE id = 1')).rejects.toThrow(
      /FOREIGN KEY/
    );
  });

  it('keeps the search index of pins and notes in step with their rows', async () => {
    const match = (table: string, term: string) =>
      rows(`SELECT rowid FROM ${table} WHERE ${table} MATCH '${term}'`);

    expect(await match('pins_fts', 'Shoyu')).toEqual([{ rowid: 1 }]);
    expect(await match('notes_fts', 'broth')).toEqual([{ rowid: 1 }]);

    await run(
      `INSERT INTO pins (id, created_at, latitude, longitude, map_id, name, updated_at) VALUES (20, '${now}', 0, 0, 1, 'Kakigori', '${now}')`
    );

    expect(await match('pins_fts', 'Kakigori')).toEqual([{ rowid: 20 }]);

    await run("UPDATE pins SET name = 'Anmitsu' WHERE id = 20");

    expect(await match('pins_fts', 'Kakigori')).toEqual([]);
    expect(await match('pins_fts', 'Anmitsu')).toEqual([{ rowid: 20 }]);

    await run('DELETE FROM pins WHERE id = 20');

    expect(await match('pins_fts', 'Anmitsu')).toEqual([]);
  });

  it('still refuses a second deletion of a checkin or a milestone that is deleted', async () => {
    await expect(
      run(
        `INSERT INTO journey_checkin_deletions (created_at, journey_checkin_id) VALUES ('${now}', 1)`
      )
    ).rejects.toThrow(/already deleted/);
    await expect(
      run(
        `INSERT INTO milestone_deletions (created_at, milestone_id) VALUES ('${now}', 1)`
      )
    ).rejects.toThrow(/already deleted/);
  });
});
