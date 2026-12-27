# qoodish-web

The Next.js app behind https://qoodish.com, built with [vinext](https://github.com/cloudflare/vinext) and deployed to Cloudflare Workers. It reaches the API Worker in [`apps/api`](../api/README.md). Run the commands below from `apps/web`.

## Environment variables

`.env.example` lists every variable the build reads. Copy it to `.env.local` and fill in the values. `.env` files are ignored by git, so never commit one.

`APP_ENV` and the bindings of each environment are declared in `cloudflare.config.ts`.

## Develop

The app reaches the API through the `API` service binding, so run the API Worker locally first, from `apps/api` (see its [README](../api/README.md)):

```bash
pnpm db:reset:local   # once: schema and sample content
pnpm dev
```

Then, from `apps/web`:

```bash
pnpm dev
```

The dev server runs the app in the Workers runtime on http://localhost:5000 with the bindings of the dev environment, simulated locally. The `API` binding finds the local API Worker through the dev registry.

To run the worker as it is deployed, build it for the dev environment and serve it on http://localhost:8787:

```bash
pnpm cf:build:dev
pnpm preview
```

## Tests

```bash
pnpm test        # unit tests (node:test)
pnpm e2e         # Playwright end-to-end tests
```

`pnpm e2e` serves the worker with `pnpm preview`, the local API Worker and a Firebase Auth emulator beside it, unless `E2E_BASE_URL` points at a running app. Build the worker with `pnpm cf:build:e2e` and seed the local API (`pnpm db:reset:local` in `apps/api`) first. Pull requests run them in CI.

The smoke tests read as a guest and find content through the app's own guest API routes. The other tests sign in and write: each signs in as a new account at the emulator through an email link, so tests running side by side never share records, and they write to private maps, which the guest smoke tests never read.

Google bills every map a page creates, so the tests run on a blank stand-in for the Maps JavaScript API (`e2e/blankMaps.ts`) that takes the app's buttons but draws nothing and answers no click. A test of the map itself loads the real one with `test.use({ realMaps: true })`; keep those few.

The e2e mode trusts the unsigned ID tokens the emulator issues:

- `pnpm cf:build:e2e` builds the worker against the emulator, whatever Firebase project the shell is configured for. Every other build refuses to start with `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST` set.
- The e2e mode of each worker is a worker of its own, `e2e-qoodish-web` and `e2e-qoodish-api`, with no domain, so a mistaken deploy of it replaces no worker that serves users.
- The API Worker accepts emulator tokens only in its `e2e` mode, and never with `APP_ENV` set to `production`.

A running dev server is reused outside CI, so stop an API Worker started with `pnpm dev` before running the tests: it does not accept emulator tokens. Tests that sign in are skipped against `E2E_BASE_URL`.

## Deploy

Workers Builds deploys the worker from `master`, so a merge is the release, and deploys every other branch of the dev worker as a Worker Preview. It runs the `cf:*` scripts, so they keep their names. To deploy the checked-out revision from a machine that is logged in to Cloudflare:

```bash
pnpm cf:build && pnpm cf:deploy            # qoodish.com
pnpm cf:build:dev && pnpm cf:deploy:dev    # the dev environment
```

`vite build` writes the service worker into the build output once the bundle is done, and fails if the worker would precache none of the bundle's chunks. `pnpm cf:preview` builds and deploys the branch as a Worker Preview of the dev worker.

## Caching

Rendered responses and cached fetches live in the [Workers Response Store](https://vinext.dev/docs/guides/caching): the bodies in the R2 bucket `<worker name>-response-store`, their metadata and tags in a Durable Object of the worker itself. `revalidateTag` reaches every isolate through it.

Workers Cache keeps edge copies of guest pages in front of the store. Every Worker in the account shares 5 edge purge requests a minute, so each worker version queues its purges and invalidations and sends them once a minute (`purgeBatchWindow` in `vite.config.ts`), up to 100 tags a request. Once this worker learns of a write, a guest can be served the edge copy of a page it changed for up to that minute, plus a minute for each retry of a refused request. Signed-in viewers read from the API and see the change at once.

Moderation happens in the admin app, so the admin app announces each decision that removes or keeps content: it sends the reported content, with its parent, author and map, to the queue `<environment>-qoodish-visibility-changes`, which this worker consumes. The announcement is best effort: a change that never arrives leaves the pages cached until they expire. `src/worker.ts` wraps the worker vinext builds to add the queue handler. vinext expires tags only while it handles a request, so the handler passes each change to `POST /api/visibility-changes` within the isolate, with a token the isolate made up. The route answers `404` to any other request. A change that fails to expire is retried a minute later.

## Maintenance mode

The `MAINTENANCE` KV namespace holds one key, `maintenance`. While it is set, every page shows a maintenance notice to signed-in users and guests alike, and every write the app would send to the API answers `503` without reaching it: Server Actions, the image upload allocation and the account registration that follows a sign-in. Reads keep working, and a visitor who already holds a session stays signed in. The flag is read per environment, so the dev worker and the production worker are toggled independently through the ID of their namespace, which `cloudflare.config.ts` lists as `maintenanceNamespaceId`.

Turn it on by storing an empty object:

```bash
pnpm exec cf kv keys put maintenance --namespace-id <namespace ID> --body '{}'
```

The notice says that posting and editing are unavailable, in the viewer's language. To replace it, add a `message` with the text for either or both languages:

```bash
pnpm exec cf kv keys put maintenance --namespace-id <namespace ID> --body '{"message":{"en":"Qoodish is moving to a new database until 15:00 JST.","ja":"15:00 までデータベースを移行しています。"}}'
```

Turn it off by deleting the key:

```bash
pnpm exec cf kv keys delete maintenance --namespace-id <namespace ID>
```

Each isolate rereads the flag every 30 seconds, so a change takes up to that long to reach every visitor. A value the app cannot parse is treated as no maintenance.
