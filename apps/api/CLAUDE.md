# Claude Code Context for apps/api

The Qoodish API: a Hono app on Cloudflare Workers that keeps its records in D1 through Drizzle ORM. `README.md` covers local development. This file holds the rules for changing it.

## 1. Structure

- Follow Hono's best practices. Each file under `src/routes` is a `new Hono()` exported by default, its path mirrors the URL it serves (`src/routes/guest/v2/pins.ts` serves `/guest/v2/pins`), and `src/app.ts` mounts it with `app.route()`. Write each handler inline after its path. Do not add controllers or a service layer.
- Write middleware with `createMiddleware` from `hono/factory` under `src/middleware`. Read the Drizzle client that `provideDatabase` creates for each request with `c.get('db')`. A route file that acts for the signed-in user applies `authenticateUser` and reads the user with `c.get('viewer')`.
- Queries and response shapes used by more than one route file go in one module per resource at the top of `src` (`maps.ts`, `pins.ts`, `chapters.ts`, ...). A query used by one route file stays in it.
- Response types are declared in `packages/api-contract` and shared with `apps/web` and `apps/admin`. Answer with `c.json<T>()` against the contract type.
- Throw errors as `ApiError` (`src/errors.ts`). Their messages are user-facing and come from `src/i18n`, so a new message needs both an English and a Japanese version.
- Choose a refusal's status by MDN's definitions. Answer `Conflict` (409) when the request conflicts with the current state of what it acts on: a duplicate, a record that still has dependents, a journey that has already started, or a write that lost to a concurrent one. Answer `UnprocessableContent` (422) when the request content itself cannot be processed, such as a value that breaks a rule about the input. When one refusal reports both kinds, answer 422, since the content has to change first. Answer `PreconditionFailed` (412) only when the request carries an `If-Match` that no longer names the current version.
- Validate request bodies and path params with the `jsonBody` and `pathParams` validators in `src/validation.ts`, which wrap `@hono/zod-validator`, and read them with `c.req.valid()`. Express every rule on the input's shape and content (type, presence, length) in the zod schema, with a message key from `src/i18n` as the issue's error so that it answers 422 with that message. Keep in code only the checks that need the database, such as a duplicate name or an image the user does not own.
- Compatibility with the previous API extends to the HTTP contract (paths, status codes, JSON shapes, messages) and stops there. Write the code behind it the way Hono, Drizzle and zod document, rather than reproducing how the previous implementation was structured.

## 2. Queries

- Do not query per record. Read a list with one query for its rows and one `db.batch` for everything its records need (authors, images, likes, comments), and bind id lists with `inIds` as a single JSON array: D1 allows 100 bound parameters per statement.
- Alias every computed select field (`sql`, `$count`, ...) with `.as()`. Drizzle can map an unaliased computed field on D1 to the wrong key.
- Build subqueries with the query builder rather than a hand-written `sql` string, which leaves column names unqualified and ambiguous once the outer query joins.

## 3. Data Model

- **Atomic writes:** D1 has no interactive transactions. Write a change that spans several rows as one `db.batch`, which D1 runs atomically.
- **External calls:** The rows in D1 and the resources at other services (Identity Platform, Cloudflare Images, ...) must never contradict each other, and no transaction can span them.
  - A change whose outcome the stored rows assert at another service (creating or deleting a resource that a row points to) runs as a Workflow (`WorkflowEntrypoint`) with one `step.do` per service, and the route only starts it. Workflows retry each step and persist its result, so a failure halfway is completed instead of left behind for the user to notice. Make every step idempotent, because a step that succeeded can run again, and order the steps so that the state between two of them is one the API already tolerates, as deleting the sign-in first keeps anyone from signing back into an account whose records are being deleted.
  - A call that only reports a stored fact (mail, Web Push, notifications) is sent to a Queue after the batch has succeeded. Sent before it, it cannot be taken back when the batch fails.
- **Integrity:** Back every integrity rule with a constraint in `src/db/schema.ts` (NOT NULL, unique index, foreign key), because a check in code alone races. Check in code as well only to answer a localized error.
- **History:** Update and delete rows in place by default, as lifting a block deletes its row. Keep history only where the product needs it:
  - Content that other users can see (maps, pins, chapters, comments, journals and profiles) keeps every version as a revision, which holds the whole version including its images and property options, so that an edit can be marked as edited and its earlier versions shown. The parent row holds the current version and points to it with `current_revision_id`, which also detects a concurrent edit. Revisions are kept for as long as their content exists. A chapter's draft is saved while its author types, so a save replaces the draft's latest revision until that one is ten minutes old, unless that revision turned the chapter into a draft, the save drops a photo, which purging the chapter could then no longer find, or a decision on a report may point to that revision.
  - Reports and moderation decisions are insert-only, because they are the record of what was reported and reviewed.
  - Deleting a journey, a milestone or a checkin inserts a deletion row, and restoring it inserts a restoration row that refers to that deletion. Whether a record is deleted is derived from these rows, never stored on it, so that when each deletion happened and what undid it stay known. Once the content can no longer be restored, as `README.md` sets out under Deleting content, purging deletes it with its revisions and these rows.
  - Physical deletion required to remove personal data takes precedence.
- **Concurrency:** D1 serializes writes and has no row locks. Prefer a unique index, an insert-only design, or an update conditioned on a version column over reading a row and writing it back.
- **One write path:** Write a table only through the functions of its resource module, so that the rules each write must keep live in one place and reach every route that writes it.

## 4. Tests

- Cover every route change with a test. Tests run inside workerd through `@cloudflare/vitest-plugin` (`pnpm test`), each file against a fresh local D1 seeded by `src/test/world.ts`.
- Put each test file next to the source file it covers and name it after that file: a test of an endpoint goes beside the route file that serves it (`src/routes/guest/v2/pins.ts` → `src/routes/guest/v2/pins.test.ts`), and a test that calls a module directly goes beside that module (`src/votes.test.ts`). Send requests through `src/test/client.ts`.
- Insert fixture rows in chunks that stay under D1's 100 bound parameters per statement.

## 5. Migrations and Deployment

- The schema lives in `src/db/schema.ts`. Generate migrations with `pnpm db:generate`. For what Drizzle cannot express, such as FTS5 tables and triggers, generate an empty migration with `pnpm db:generate --custom` and write its SQL.
- Migrations contain schema changes only. Change existing data with a SQL script under `scripts/`, never inside a migration or with SQL typed by hand. The script has a test beside it that runs it against the test database with `runScript` (`src/test/scripts.ts`), and leaves the data as it found it when run again. Run it once what it relies on is live, following every step `README.md` lists, and send it through `pnpm db:script:*` only, never through the Cloudflare API or another client; if a step cannot be done, stop and ask instead of working around it. Remove it in the pull request that would make running it again wrong, or else in the one after it has run.
- A migration may be edited while its PR is open, but never after it has been merged: D1 records applied migrations by name and never reruns one, so add a new migration instead.
- The previous version keeps serving after a migration applies, so a migration must leave it working: add and backfill first, read the result in the same deploy or a later one, and never remove or rename what the running version still reads.
- Removing a column or a table takes two deploys. First remove every reference to it (schema, queries, routes, scripts, fixtures and tests) and deploy. Only after that deploy is live, drop it with a migration in a separate PR.
- D1 cannot turn foreign keys off, so the rebuild Drizzle generates for a table that other rows reference (which dropping a column with a foreign key also needs) fails, or cascades deletes into the referencing rows, when it drops the old table. Rewrite that migration so that, within its single file:
  - it copies the referencing rows into tables without foreign keys and empties them before dropping the old table, and copies them back after renaming the new one. Emptying a table fires its own foreign keys too, so treat the rows that reference those rows the same way, down to tables nothing references;
  - it copies every row it will restore before it empties any table, because emptying one also sets to null the references that other rows, including those of the rebuilt table itself, hold to it;
  - it creates a table that references the rebuilt one only after the rename, since a foreign key resolves by name;
  - it recreates the triggers of the old table, which dropping it drops along with its indexes;
  - it saves the `sqlite_sequence` entry of each table it drops and restores it afterwards, so that an id deleted before the rebuild is not reused;
  - it drops the copies before it ends.

  This is the one migration that moves existing rows: it returns every row as it found it, as Drizzle's own rebuild does. Test it against rows in every table it empties, including references that emptying a table sets to null and an id deleted above the highest remaining one, and test each recreated trigger.

## 6. Compatibility

- `apps/web` and `apps/admin` deploy separately from the API, and a merge to `master` deploys every worker at once in no guaranteed order, so an API change must keep their deployed versions working. Keep the API backward compatible, and when a change in one worker relies on a change in another being live, split it into pull requests and merge the one that relies on it only after the other is deployed.
- Paths without a version prefix are v1. Extend them in place only in ways their deployed callers do not notice, such as a new response field or a new optional parameter. A breaking change (removing or renaming a field, changing a field's type or meaning, a new required parameter, a different status code) goes under `/v2` (`src/routes/v2/`) next to the v1 endpoint instead. Once nothing calls a v1 endpoint that has a v2 successor, remove it in a PR of its own.
