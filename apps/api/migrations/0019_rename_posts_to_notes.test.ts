import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

const db = env.MIGRATION_DB;
const migration = env.TEST_MIGRATIONS.findIndex((m) =>
  m.name.startsWith('0019_')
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
    `INSERT INTO images (id, created_at, updated_at, url, user_id) VALUES (1, '${now}', '${now}', 'a', 1)`,
    `INSERT INTO maps (id, created_at, description, name, updated_at, user_id) VALUES (1, '${now}', '', 'm', '${now}', 1)`,
    `INSERT INTO pins (id, comment, created_at, latitude, longitude, map_id, name, updated_at, user_id) VALUES (1, '', '${now}', 1, 2, 1, 'p', '${now}', 1)`,
    `INSERT INTO posts (id, body, created_at, pin_id, status, updated_at, user_id) VALUES (1, 'first', '${now}', 1, 'published', '${now}', 1), (2, 'second', '${now}', 1, 'published', '${now}', 2), (3, 'gone', '${now}', 1, 'withdrawn', '${now}', 2)`,
    `INSERT INTO post_revisions (id, body, created_at, post_id, updated_at, user_id) VALUES (1, 'first', '${now}', 1, '${now}', 1), (2, 'second', '${now}', 2, '${now}', 2), (3, 'gone', '${now}', 3, '${now}', 2)`,
    `INSERT INTO post_revision_images (id, created_at, image_id, post_revision_id, updated_at) VALUES (1, '${now}', 1, 1, '${now}')`,
    'UPDATE posts SET current_revision_id = id',
    'DELETE FROM post_revisions WHERE id = 3',
    'DELETE FROM posts WHERE id = 3'
  );
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migration + 1));
});

describe('0019_rename_posts_to_notes', () => {
  it('keeps every row under the new names', async () => {
    expect(
      await rows(
        'SELECT id, body, current_revision_id, pin_id, status, user_id FROM notes ORDER BY id'
      )
    ).toEqual([
      {
        id: 1,
        body: 'first',
        current_revision_id: 1,
        pin_id: 1,
        status: 'published',
        user_id: 1
      },
      {
        id: 2,
        body: 'second',
        current_revision_id: 2,
        pin_id: 1,
        status: 'published',
        user_id: 2
      }
    ]);
    expect(
      await rows('SELECT id, note_id FROM note_revisions ORDER BY id')
    ).toEqual([
      { id: 1, note_id: 1 },
      { id: 2, note_id: 2 }
    ]);
    expect(
      await rows(
        'SELECT id, image_id, note_revision_id FROM note_revision_images'
      )
    ).toEqual([{ id: 1, image_id: 1, note_revision_id: 1 }]);
  });

  it('serves the rows under the old names to the version still running', async () => {
    expect(
      await rows(
        'SELECT posts.id, post_revisions.post_id, post_revision_images.post_revision_id FROM posts JOIN post_revisions ON post_revisions.id = posts.current_revision_id LEFT JOIN post_revision_images ON post_revision_images.post_revision_id = post_revisions.id ORDER BY posts.id'
      )
    ).toEqual([
      { id: 1, post_id: 1, post_revision_id: 1 },
      { id: 2, post_id: 2, post_revision_id: null }
    ]);
  });

  it('points the foreign keys at the renamed tables and columns', async () => {
    const references = async (table: string) =>
      (
        await rows(
          `SELECT "table", "from", "to" FROM pragma_foreign_key_list('${table}') ORDER BY "from"`
        )
      ).filter(({ table }) => String(table).includes('note'));

    expect(await references('notes')).toEqual([
      { table: 'note_revisions', from: 'current_revision_id', to: 'id' }
    ]);
    expect(await references('note_revisions')).toEqual([
      { table: 'notes', from: 'note_id', to: 'id' }
    ]);
    expect(await references('note_revision_images')).toEqual([
      { table: 'note_revisions', from: 'note_revision_id', to: 'id' }
    ]);
    await expect(
      run(
        `INSERT INTO note_revisions (body, created_at, note_id, updated_at, user_id) VALUES ('x', '${now}', 99, '${now}', 1)`
      )
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('keeps one published note per pin and author', async () => {
    await expect(
      run(
        `INSERT INTO notes (body, created_at, pin_id, updated_at, user_id) VALUES ('again', '${now}', 1, '${now}', 1)`
      )
    ).rejects.toThrow(/UNIQUE/);
  });

  it('renames every index of the renamed tables', async () => {
    expect(
      await rows(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name GLOB 'note*' AND name NOT GLOB 'sqlite_*' ORDER BY name"
      )
    ).toEqual(
      [
        'index_note_revision_images_on_image_id',
        'index_note_revision_images_on_note_revision_id_and_image_id',
        'index_note_revisions_on_note_id_and_id',
        'index_note_revisions_on_user_id',
        'index_notes_on_current_revision_id',
        'index_notes_on_pin_id',
        'index_notes_on_pin_id_and_user_id_published',
        'index_notes_on_status_and_created_at',
        'index_notes_on_user_id_and_created_at'
      ].map((name) => ({ name }))
    );
  });

  it('does not reuse the id of a note deleted before the rename', async () => {
    await run(
      `INSERT INTO notes (body, created_at, pin_id, status, updated_at, user_id) VALUES ('later', '${now}', 1, 'withdrawn', '${now}', 1)`
    );

    expect(await rows("SELECT id FROM notes WHERE body = 'later'")).toEqual([
      { id: 4 }
    ]);
  });
});
