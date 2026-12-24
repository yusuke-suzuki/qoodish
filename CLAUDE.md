# Claude Code Context for Qoodish

This document provides essential context for Claude Code to understand the Qoodish project, and the web app in `apps/web` in particular. Please use this information to generate code that is consistent with the existing architecture, conventions, and dependencies. The API Worker in `apps/api` has its own `CLAUDE.md` with the rules for changing it.

## 1. Project Overview

- **Name:** Qoodish
- **Description:** A web application for sharing and discovering information about places through maps.
- **Repository:** `github.com/yusuke-suzuki/qoodish`

## 2. Technology Stack

- **Framework:** Next.js (v16) APIs with App Router and React 19, built on Vite by vinext and deployed to Cloudflare Workers. vinext reimplements the `next/*` modules, so check its compatibility before reaching for a Next.js feature the app does not use yet.
- **Language:** TypeScript 7 (the native compiler). It ships no JavaScript compiler API, so tooling that imports `typescript` programmatically will not work; type errors surface through `pnpm typecheck`, not the build.
- **UI Components:** Material-UI (MUI) v7 and Emotion for styling.
- **Data Fetching:** An internal BFF (`src/lib/api.ts`) wraps the API. Server Components and Server Actions call per-domain fetchers in `src/lib/`; client components reach the same backend through internal route handlers under `src/app/api/`. SWR is no longer used.
- **Backend & Authentication:** The backend is the API Worker in `apps/api`, a Hono app that keeps its records in D1 through Drizzle ORM. Firebase is used for authentication, and images are stored in Cloudflare Images.
- **Mapping:** Google Maps JavaScript API, loaded via `@googlemaps/js-api-loader`.
- **Package Manager:** pnpm

## 3. Architectural Patterns & Conventions

- **Directory Structure:** The repository is a pnpm workspace. `apps/web` is the web app, and every `src/` path in this document is relative to it. `apps/admin` (moderation dashboard) and `apps/synthetics` (scheduled production checks) are separate Workers with their own READMEs. `apps/api` is the API Worker, with its own README and `CLAUDE.md`. `packages/api-contract` declares the API's response types shared by the apps.
  - `src/app`: App Router routes, locale-prefixed under `[lang]`. Internal API route handlers live under `src/app/api/`.
  - `src/actions`: Server Actions (`'use server'`) for all mutations.
  - `src/lib`: Internal BFF — `api.ts` wraps the API with auth and `Accept-Language` headers; per-domain fetchers (`maps.ts`, `pins.ts`, `chapters.ts`, `journeys.ts`, `users.ts`, `auth.ts`) call it from Server Components and Server Actions.
  - `src/components`: Reusable React components, organized by feature/domain.
  - `src/components/common`: Shared components referenced by multiple features. Place components here when they are used across two or more feature directories.
  - `src/hooks`: Custom client hooks (e.g., `useDictionary`, `useMapSearch`). Data-fetching SWR hooks have been removed — fetch on the server in `src/lib/` instead.
  - `src/context`: React context providers (e.g., `AuthContext`, `GoogleMapsContext`).
  - `src/utils`: Utility functions.
  - `src/dictionaries`: JSON files for internationalization (i18n).
- **Component Style:** Components are written as functions using TypeScript (`.tsx`). Styling is done using Emotion and MUI components.
- **Data Fetching:** For initial render, fetch on the server in Server Components via the per-domain fetchers in `src/lib/`. For client-side fetches (e.g., search-as-you-type), call the internal API route handlers under `src/app/api/`. Mutations go through Server Actions in `src/actions/`.
- **State Management:** For global state, React Context is used. Server state is fetched on the server and passed down as props; after a Server Action mutation, refresh by re-invoking the server fetch (e.g., `router.refresh()` or refetching the parent query) — there is no client-side cache layer like SWR to mutate.
- **Internationalization (i18n):** The app supports English and Japanese. Text displayed to the user should be retrieved via the `useDictionary` hook.
- **Authentication Flow:** The app uses a unified sign-in/sign-up pattern:
  - Firebase Authentication handles authentication (Google OAuth, Email Link)
  - After successful Firebase auth, `AuthProvider` listens via `onAuthStateChanged`
  - `AuthProvider.signIn(user)` calls backend `POST /users` (the API determines if user is new or existing)
  - Backend response sets `currentUser` in AuthContext
  - Supported methods: Google OAuth (`signInWithPopup`), Email Link (`sendSignInLinkToEmail`)
  - Facebook and Twitter authentication have been removed
- **Terms of Service Revisions:** Each revision of the Terms is a separate file per locale, `src/content/legal/terms/<effective date>.<locale>.md`, registered in `src/utils/getLegalDocument.ts` newest first. `/terms` serves the newest revision as soon as it is published, with its effective date stated in the text. Earlier revisions are served under `/terms/archive/<effective date>`, and each entry in the newest revision's revision history links to its own revision there. Until the newest revision takes effect (midnight Asia/Tokyo), a site-wide snackbar announces it to signed-in users. To revise the Terms, add a new revision file with an effective date far enough ahead to give users notice (Article 13), instead of editing an existing revision. A published revision is what users were notified of, so any change to its substance is a new revision.

## 4. Code Generation & Modification Guidelines

- **Skills:** Before any edit, load `dev:coding-standards` with the Skill tool, and do git operations through `dev:branch`, `dev:commit`, `dev:fixup`, `dev:squash` and `dev:sync`. Where they are not available, the Code Comments rule below and section 6 stand in for them.
- When adding new features, follow the existing architectural patterns. For example, a new data type should have its server fetchers in `src/lib/`, mutations in `src/actions/`, components in `src/components/`, and routes in `src/app/[lang]/`. This governs where code goes, not how the product behaves: section 5 decides that.
- **Component Library (MUI):** MUI is the assumed component library — build UI from its components (`<Button>`, `<Card>`, `<Typography>`, etc.). Satisfy a requirement with MUI's default behavior and built-in props (`variant`, `size`, `color`, `slotProps`, etc.) first; reach for `sx` or custom CSS only when the defaults cannot express it. Do not override MUI's internal styles to reproduce what a default or prop already provides.
- Ensure all new code is strongly typed with TypeScript.
- **Types:** Keep each type with the code that owns it, in every app and package, rather than in a shared types module. A reader should find a type next to the code that creates its values, and a change to one feature's types should not touch a file every other feature imports.
  - API response types come from `@qoodish/api-contract`. Import them from the package directly, under the names it gives them, and do not re-export them from an app module. Alias one on import only where the file already has something of that name, such as the derived `Chapter` below or a `UserProfile` component.
  - A type an app derives, such as `Chapter` with its Lexical content or `CursorPage`, is declared and exported by the module that produces that data (in `apps/web`, the fetcher in `src/lib/` or the utility that builds it). When several modules produce it, as with `CommentItem` for chapter and note comments, it lives in the `src/lib/` module for that domain. Other files import it from there. Build it from the contract type with generics and utility types (`Pick`, `Partial`, `&`) instead of copying its fields.
  - A type only one file needs stays in that file. Export it only when another file uses it or it appears in the signature of something the file exports.
  - Do not add barrel files (an `index.ts` that re-exports other modules) or a catch-all types module to an app. A package's entry point, such as `packages/api-contract/src/index.ts`, is the one place a re-export file belongs. `apps/web/types/` holds ambient declaration files (`.d.ts`) only.
  - Use the types a library ships, such as `google.maps.*` from `@types/google.maps`, as they are; do not wrap or copy them. Declare a type of your own for a shape the app composes itself, and declare it where it is produced. Data that crosses a serialization boundary (props from a Server Component to a Client Component, `localStorage`, the URL) is a plain object type, not a library class such as `google.maps.LatLng`.
  - Import types with `import type` (Biome's `useImportType` enforces it). The import is erased at build time, so a Client Component can take a type from a server module in `src/lib/` without pulling that module into its bundle.
- **React Compiler:** The web app is built with the React Compiler (`react: { compiler: true }` in `vite.config.ts`), which memoizes components, hooks and the values computed in them. Do not add `useMemo`, `useCallback` or `memo` for performance. An Effect must not rely on its caller memoizing what it receives: depend on primitive fields (such as `lat` and `lng`) rather than on an object, and call a callback prop such as `onChange` through `useEffectEvent`. Keep `useMemo` or `useCallback` only for a value whose change is meant to re-run an Effect, such as the `search` passed to `useDebouncedSearch`, or for a function that an Effect in the same file lists as a dependency. Biome's `useExhaustiveDependencies` checks only the latter, because it cannot follow a value across props, Context or hook arguments.
- **Code Comments:** Write none. Put the fact in a name, an extracted function, a type, a test, the commit message or documentation. The only exceptions are a constraint from outside the code that none of those can hold, such as an upstream bug or a vendor quirk, and the reason for an unavoidable lint suppression, each in one short sentence. Existing comments are no reason to add one; delete those that break this rule in the code you change. Write in English, also because a multibyte character can crash Biome's React Compiler rule, which then skips the rest of the file while the command still exits 0.
- For user-facing text, always use the i18n dictionaries and the `useDictionary` hook. Do not hardcode strings in English or Japanese.
- **Responsive Layout:** Design mobile-first. Every layout must function on small screens — buttons must not overflow their containers, and text must not be truncated in a way that makes it ambiguous or unintelligible. Use MUI's responsive utilities (`sx` breakpoints, `useMediaQuery`) to adapt layouts across screen sizes.
- **Web Standards:** Prefer web standards (HTML/CSS/JavaScript built-ins and Web APIs documented on MDN) over third-party library equivalents. Question whether a dependency is needed before reaching for one; browser-native solutions (Intersection Observer, ResizeObserver, CSS animations, etc.) are preferred when they fully cover the use case.
- **End-to-end tests:** A change to what a signed-in user can do, such as creating, editing or deleting content, comes with a Playwright test under `apps/web/e2e` that drives it through the UI. Sign in with the `signIn` fixture of `e2e/fixtures.ts`, which gives each test an account of its own, and write to private maps so that the guest smoke tests never see the records. Run `pnpm e2e` from `apps/web` (see its README) when the change touches a flow these tests cover.
- **IMPORTANT:** Before pushing code, run both `pnpm lint` (lint/format) and `pnpm typecheck` (type check) from the repository root. All checks must pass.

## 5. Product Behavior

Qoodish should behave the way people expect from comparable web services. Decide a change to what users can do against that common practice before writing any code. This covers new features and changes to a flow, to permissions or visibility, to notifications, to limits, or to the choices a screen offers. It does not cover changes to wording or styling that leave what users can do unchanged, refactors, dependency updates, or fixes that restore behavior already agreed on.

- **Research before reading the code:** Find how two well-known services with an equivalent feature handle each point the change touches, from their own documentation or help pages, and keep the links. Add a third service only when the two disagree. Do this before reading the code the change affects, so that the current implementation does not shape what counts as common: a subagent given the requirement but not the code suits this, and it returns only a table of how each service handles each point, with the links. When no comparable service exists, or the services still disagree, say so instead of picking one silently.
- **Reuse earlier comparisons:** The pull requests that last changed the same feature record the comparison made then (see the last rule). Start from that comparison and research only the points it does not cover.
- **Agree before implementing:** Show the user a table with, for each point, the common behavior, Qoodish's current behavior, and the proposed behavior, and implement only after the user agrees. Every point where the proposal departs from common practice states why.
- **The current behavior is not a requirement:** What the app and the API do today is evidence of what was built, not of what is right. When it differs from common practice, report the difference and propose the common behavior rather than fitting the change around what exists. Fix the behavior where it is defined, and apply it everywhere users meet it (creating and editing, every screen that shows it, the API and its other clients), instead of solving only the case that was reported.
- **Record it in the pull request:** The description's Motivation names the services compared, with links, and lists each point where Qoodish's behavior differs from them and why.

## 6. Commits and Pull Requests

Pull requests are merged by rebase, so every commit message lands on `master` as it is on the branch.

- **Subject:** `<type>(<scope>): <summary>`, in English and the imperative mood, at most 50 characters in all, with no final period. The scope is optional, `!` before the colon marks a breaking change, and the type is one of `feat`, `fix`, `perf`, `deps`, `revert`, `docs`, `style`, `chore`, `refactor`, `test`, `build` and `ci`.
- **Body:** After a blank line, explain why, not what or how, and describe the final change, not the steps that led to it. Start each sentence on a new line and wrap at 72 characters.
- **Commits:** Make one logical change in each, with refactoring and cleanup apart from changes in behavior. Fix an unmerged commit by rewriting it, not by adding another.
- **Pull request:** Open it as a draft, titled with the subject of its most representative commit, verbatim. Keep the title and description true to the final diff.
- Before pushing, run `.github/scripts/check-commits.sh <base> HEAD "<title>"`, the check that CI runs.
