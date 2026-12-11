import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

const db = env.MIGRATION_DB;
const migration = env.TEST_MIGRATIONS.findIndex((m) =>
  m.name.startsWith('0023_')
);
const now = '2026-01-01T00:00:00Z';

async function rows(sql: string): Promise<Record<string, unknown>[]> {
  return (await db.prepare(sql).all()).results;
}

async function run(...statements: string[]): Promise<void> {
  await db.batch(statements.map((sql) => db.prepare(sql)));
}

const tables = {
  pins: 'SELECT * FROM pins ORDER BY id',
  pinRevisions: 'SELECT * FROM pin_revisions ORDER BY id',
  pinRevisionImages: 'SELECT * FROM pin_revision_images ORDER BY id',
  pinRevisionPropertyOptions:
    'SELECT * FROM pin_revision_property_options ORDER BY id',
  notes: 'SELECT * FROM notes ORDER BY id',
  noteRevisions: 'SELECT * FROM note_revisions ORDER BY id',
  noteRevisionImages: 'SELECT * FROM note_revision_images ORDER BY id',
  milestones: 'SELECT * FROM milestones ORDER BY id',
  journeyCheckins: 'SELECT * FROM journey_checkins ORDER BY id',
  journeyCheckinImages: 'SELECT * FROM journey_checkin_images ORDER BY id'
};

async function snapshot() {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(tables).map(
        async ([name, sql]) => [name, await rows(sql)] as const
      )
    )
  );
}

let before: Awaited<ReturnType<typeof snapshot>>;

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migration));
  await run(
    `INSERT INTO users (id, created_at, uid, updated_at) VALUES (1, '${now}', 'a', '${now}'), (2, '${now}', 'b', '${now}')`,
    `INSERT INTO images (id, created_at, updated_at, url, user_id) VALUES (1, '${now}', '${now}', 'a', 1), (2, '${now}', '${now}', 'b', 1), (3, '${now}', '${now}', 'c', 2)`,
    `INSERT INTO maps (id, created_at, description, name, updated_at, user_id) VALUES (1, '${now}', '', 'm', '${now}', 1)`,
    `INSERT INTO pins (id, comment, created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES (1, 'first', '${now}', 1, 2, 1, 'Shoyu Ramen', '${now}', 1), (2, '', '${now}', 3, 4, 1, 'Miso Ramen', '${now}', 2), (3, '', '${now}', 5, 6, 1, 'gone', '${now}', 1)`,
    'DELETE FROM pins WHERE id = 3',
    `INSERT INTO pin_revisions (id, comment, created_at, latitude, longitude, name, pin_id, updated_at, user_id) VALUES (1, 'first', '${now}', 1, 2, 'Shoyu Ramen', 1, '${now}', 1), (2, 'second', '${now}', 1, 2, 'Shoyu Ramen', 1, '${now}', NULL), (3, 'gone', '${now}', 3, 4, 'Miso Ramen', 2, '${now}', 2)`,
    'DELETE FROM pin_revisions WHERE id = 3',
    'UPDATE pins SET current_revision_id = 2 WHERE id = 1',
    `INSERT INTO pin_revision_images (id, created_at, image_id, pin_revision_id, updated_at) VALUES (1, '${now}', 1, 1, '${now}')`,
    `INSERT INTO pin_properties (id, map_id, name, created_at, updated_at) VALUES (1, 1, 'heat', '${now}', '${now}')`,
    `INSERT INTO pin_property_options (id, pin_property_id, name, created_at, updated_at) VALUES (1, 1, 'hot', '${now}', '${now}')`,
    `INSERT INTO pin_revision_property_options (id, pin_revision_id, pin_property_option_id, created_at, updated_at) VALUES (1, 2, 1, '${now}', '${now}')`,
    `INSERT INTO notes (id, body, created_at, pin_id, status, updated_at, user_id) VALUES (1, 'Tonkotsu broth', '${now}', 1, 'published', '${now}', 1), (2, 'Second note', '${now}', 2, 'withdrawn', '${now}', 2)`,
    `INSERT INTO note_revisions (id, body, created_at, note_id, updated_at, user_id) VALUES (1, 'Tonkotsu broth', '${now}', 1, '${now}', 1), (2, 'Second note', '${now}', 2, '${now}', 2)`,
    'UPDATE notes SET current_revision_id = id',
    `INSERT INTO note_revision_images (id, created_at, image_id, note_revision_id, updated_at) VALUES (1, '${now}', 1, 1, '${now}'), (2, '${now}', 2, 1, '${now}')`,
    `INSERT INTO journeys (id, created_at, updated_at, user_id) VALUES (1, '${now}', '${now}', 1)`,
    `INSERT INTO milestones (id, created_at, journey_id, latitude, longitude, name, pin_id, position, updated_at) VALUES (1, '${now}', 1, 1, 2, 'on a pin', 1, 0, '${now}'), (2, '${now}', 1, 9, 9, 'free', NULL, 1, '${now}')`,
    `INSERT INTO journey_checkins (id, checked_in_at, created_at, journey_id, latitude, longitude, name, pin_id, updated_at) VALUES (1, '${now}', '${now}', 1, 1, 2, 'at a pin', 1, '${now}'), (2, '${now}', '${now}', 1, 9, 9, 'elsewhere', NULL, '${now}')`,
    `INSERT INTO journey_checkin_images (id, created_at, image_id, journey_checkin_id) VALUES (1, '${now}', 3, 1), (2, '${now}', 2, 2)`
  );
  before = await snapshot();
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migration + 1));
});

describe('0023_default_pin_comments', () => {
  it('keeps the autoincrement sequences, so a deleted id is not reused', async () => {
    expect(
      await rows(
        "SELECT name, seq FROM sqlite_sequence WHERE name IN ('pins', 'pin_revisions') ORDER BY name"
      )
    ).toEqual([
      { name: 'pin_revisions', seq: 3 },
      { name: 'pins', seq: 3 }
    ]);
  });

  it('fills in an empty comment for a pin or a pin revision written without one', async () => {
    await run(
      `INSERT INTO pins (id, created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES (10, '${now}', 0, 0, 1, 'new', '${now}', 1)`,
      `INSERT INTO pin_revisions (id, created_at, latitude, longitude, name, pin_id, updated_at) VALUES (10, '${now}', 0, 0, 'new', 10, '${now}')`
    );

    expect(await rows('SELECT comment FROM pins WHERE id = 10')).toEqual([
      { comment: '' }
    ]);
    expect(
      await rows('SELECT comment FROM pin_revisions WHERE id = 10')
    ).toEqual([{ comment: '' }]);

    await run(
      'DELETE FROM pin_revisions WHERE id = 10',
      'DELETE FROM pins WHERE id = 10'
    );
  });

  it('keeps every row of the rebuilt tables and of the rows that reference them', async () => {
    expect(
      await rows("SELECT name FROM sqlite_master WHERE name GLOB '__*'")
    ).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  it('keeps the foreign keys of the rebuilt tables and of the rows that reference them', async () => {
    expect(await rows('PRAGMA foreign_key_check')).toEqual([]);

    await expect(
      run(
        `INSERT INTO pins (created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES ('${now}', 0, 0, 99, 'x', '${now}', 1)`
      )
    ).rejects.toThrow(/FOREIGN KEY/);
    await expect(
      run(
        `INSERT INTO pin_revisions (created_at, latitude, longitude, name, pin_id, updated_at) VALUES ('${now}', 0, 0, 'x', 99, '${now}')`
      )
    ).rejects.toThrow(/FOREIGN KEY/);
    await expect(run('DELETE FROM pins WHERE id = 1')).rejects.toThrow(
      /FOREIGN KEY/
    );
    await expect(run('DELETE FROM pin_revisions WHERE id = 1')).rejects.toThrow(
      /FOREIGN KEY/
    );
    await expect(run('DELETE FROM pin_revisions WHERE id = 2')).rejects.toThrow(
      /FOREIGN KEY/
    );
  });

  it('keeps the indexes of the rebuilt tables', async () => {
    const indexes = async (table: string) =>
      (await rows(`PRAGMA index_list(${table})`))
        .map((index) => index.name)
        .sort();

    expect(await indexes('pins')).toEqual([
      'index_pins_on_created_at',
      'index_pins_on_current_revision_id',
      'index_pins_on_map_id',
      'index_pins_on_status_and_created_at',
      'index_pins_on_user_id'
    ]);
    expect(await indexes('pin_revisions')).toEqual([
      'index_pin_revisions_on_pin_id',
      'index_pin_revisions_on_pin_id_and_id',
      'index_pin_revisions_on_user_id'
    ]);
  });

  it('keeps the notes searchable', async () => {
    expect(
      await rows(
        "SELECT rowid FROM notes_fts WHERE notes_fts MATCH 'tonkotsu' ORDER BY rowid"
      )
    ).toEqual([{ rowid: 1 }]);
  });

  it('searches pins by name and follows their inserts, renames and deletes', async () => {
    const search = (term: string) =>
      rows(
        `SELECT rowid FROM pins_fts WHERE pins_fts MATCH '${term}' ORDER BY rowid`
      );

    expect(await search('ramen')).toEqual([{ rowid: 1 }, { rowid: 2 }]);
    expect(await search('first')).toEqual([]);

    await run(
      `INSERT INTO pins (id, created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES (11, '${now}', 0, 0, 1, 'Tantanmen', '${now}', 1)`,
      "UPDATE pins SET name = 'Miso Soba' WHERE id = 2"
    );

    expect(await search('tantan')).toEqual([{ rowid: 11 }]);
    expect(await search('ramen')).toEqual([{ rowid: 1 }]);
    expect(await search('soba')).toEqual([{ rowid: 2 }]);

    await run('DELETE FROM pins WHERE id = 11');

    expect(await search('tantan')).toEqual([]);
  });
});
