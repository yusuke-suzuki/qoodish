import { env } from 'cloudflare:test';
import { asc } from 'drizzle-orm';
import { beforeAll, expect, it } from 'vitest';
import { database } from '../src/db/client.ts';
import {
  moderationDecisionContentSnapshots,
  reportContentSnapshots
} from '../src/db/schema.ts';
import { runScript } from '../src/test/scripts.ts';
import { at, ids, seedWorld } from '../src/test/world.ts';
import script from './copy-content-snapshots.sql?raw';

const db = () => database(env.DB);

beforeAll(async () => {
  await seedWorld(env.DB);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO reports (id, category, content_snapshot, created_at, locale, moderatable_id, moderatable_type, reporter_id)
       VALUES (901, 'spam', 'Shoyu Ramen', ?1, 'en', ?2, 'Pin', ?3),
              (902, 'spam', NULL, ?1, 'en', ?2, 'Pin', ?4)`
    ).bind(at(1), ids.shoyu, ids.bob, ids.carol),
    env.DB.prepare(
      `INSERT INTO moderation_decisions (id, content_snapshot, created_at, moderatable_id, moderatable_type, outcome, reason)
       VALUES (901, 'Shoyu Ramen', ?1, ?2, 'Pin', 'kept', 'Fine.'),
              (902, NULL, ?1, ?2, 'Pin', 'kept', 'Fine.')`
    ).bind(at(2), ids.shoyu)
  ]);
});

function snapshots() {
  return Promise.all([
    db()
      .select()
      .from(reportContentSnapshots)
      .orderBy(asc(reportContentSnapshots.reportId)),
    db()
      .select()
      .from(moderationDecisionContentSnapshots)
      .orderBy(asc(moderationDecisionContentSnapshots.moderationDecisionId))
  ]);
}

it('copies each snapshot once and skips rows without one', async () => {
  await runScript(script);
  await runScript(script);

  expect(await snapshots()).toEqual([
    [{ reportId: 901, body: 'Shoyu Ramen' }],
    [{ moderationDecisionId: 901, body: 'Shoyu Ramen' }]
  ]);
});
