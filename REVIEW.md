# Review Instructions

These instructions calibrate `/code-review` for this repository. The rules themselves live in `CLAUDE.md` and `apps/api/CLAUDE.md`; this file says which of them a review must enforce and how severely.

## Severity

- Report a break of any rule under "Always check" as Important, not as a nit.
- Report at most five nits.
- Do not ask for docstrings or explanatory comments. The codebase keeps comments to a last resort and states intent through names, types and tests.

## Skip

- `pnpm-lock.yaml` and `apps/api/migrations/meta/`, which are generated.

## Always check

### Comments and commits

- Every comment that the diff adds, or leaves in code it changes, meets the Code Comments rule of `CLAUDE.md`. Ask for one that does not to be deleted, not reworded.
- The commits, title and description of the pull request follow section 6 of `CLAUDE.md`. CI checks only the form of the messages, so read each one for the rest: English, the imperative mood, a body that explains why, and one logical change. When reviewing by number, read the commits of that pull request, not of the branch checked out.

### Asynchronous UI

Most defects found in past reviews were races between a pending request and what the user does meanwhile. For every `await` in a component, hook or Server Action caller, check what happens when:

- the request fails, or its response is lost and the user retries, which must not create a duplicate;
- the user submits again, edits, undoes or deletes before it settles;
- the dialog, menu or page that started it has closed or moved on, so a late result must not close, overwrite or restore state that now belongs to something else.

### Product behavior

Many follow-up fixes came from behavior that solved the request within the existing implementation but did not match what comparable services do. For a change to what users can do, as section 5 of `CLAUDE.md` defines it:

- The description names the comparable services it was checked against, with links, and how Qoodish's behavior compares. A missing comparison is a finding in itself.
- The shipped behavior matches that common practice, or the description gives a reason for each difference. "The existing code already works this way" is not a reason.
- The behavior is consistent everywhere users meet it (creating and editing, every screen that shows it, the API), not changed only in the case that was reported.

### Dictionaries

These apply to `apps/web/src/dictionaries` and `apps/api/src/i18n`.

- A new key is added only when no existing key already says the same thing, and it exists in every locale.
- A message tells the user what they need to know or do. It does not spell out internal states the user cannot tell apart, such as two kinds of failure that leave the user with the same next step.
- An `ApiError` keeps the default message for its status (`error_403`, ...) unless that would leave the user unsure what went wrong or what to do next.
- The Japanese reads as natural Japanese, not as a translation of the English. textlint checks notation only, so read each sentence as a sentence.

### Web app (`apps/web`)

- User-facing text comes from the dictionaries through `useDictionary`.
- Types follow the placement rules in `CLAUDE.md`: contract types imported from `@qoodish/api-contract` under their own names, a derived type exported by the module that produces its data, a type only one file needs kept in that file, and no barrel file or catch-all types module.
- No `useMemo`, `useCallback` or `memo` added for performance, and Effects follow the React Compiler rules in `CLAUDE.md`.
- Mutations go through Server Actions in `src/actions/`, and the UI refreshes from the server afterwards.
- The layout works on a small screen, and every control can be reached and operated with the keyboard.
- A published revision of the Terms under `src/content/legal/terms/` is never edited; a change of substance is a new revision.

### API (`apps/api`)

- Privacy and permissions: every path that shows, publishes, restores or notifies about content checks visibility, blocks and membership again at that moment, not only when the content was first created.
- A change spanning several rows is one `db.batch`; a call to another service follows the Workflow and Queue rules in `apps/api/CLAUDE.md`.
- A refusal answers 409 when the request conflicts with the current state of what it acts on, and 422 when its content cannot be processed, as MDN defines them and `apps/api/CLAUDE.md` describes.
- An integrity rule is backed by a constraint in `src/db/schema.ts`.
- A list does not query per record, and no statement binds more than 100 parameters.
- The HTTP contract stays compatible with the deployed `apps/web` and `apps/admin`; a breaking change goes under `/v2`.
- A migration leaves the running version working, changes schema only, and a merged migration is never edited.
- Every route change has a test beside the file it covers.
