# qoodish-api

The Qoodish API: a Cloudflare Worker written with Hono that keeps its records in D1 through Drizzle ORM. The JSON shapes of its responses are declared in `packages/api-contract` and shared with `apps/web` and `apps/admin`. The rules for changing it are in `CLAUDE.md`.

## Develop

```bash
pnpm db:reset:local    # rebuild the local D1 that cf dev uses: migrations, then the test fixtures
pnpm db:migrate:local  # apply new migrations to the local D1 and keep its rows
pnpm dev               # run the dev worker locally on http://localhost:5173
pnpm test
pnpm typecheck
```

The end-to-end tests of `apps/web` run this worker with `vite dev --mode e2e`, which accepts the unsigned ID tokens of a Firebase Auth emulator; see the [web README](../web/README.md#tests).

## Routes

| Paths                                                                                                | For                                                                                                                                                                                                                   | Authentication                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`, `/healthcheck`                                                                                  | Health checks                                                                                                                                                                                                         | None                                                                                                                                                      |
| `/guest/*`, `/guest/v2/*`                                                                            | Public content, read without signing in                                                                                                                                                                               | None                                                                                                                                                      |
| `/me`, `/v2/me`                                                                                      | The signed-in user's own account and content: profile, preferences, account deletion, push registrations, notifications, own maps, pins, chapters and journeys, coauthorship invitations, bookmarks, blocks and mutes | A Firebase ID token in `Authorization: Bearer <token>`, of a user who has signed in before                                                                |
| `/users`, `/maps`, `/pins`, `/chapters`, `/journals`, `/images`, `/reports`, and the rest of `/v2/*` | Content and other users, read and written as the signed-in user                                                                                                                                                       | A Firebase ID token in `Authorization: Bearer <token>`, of a user who has signed in before. `POST /users`, which signs the user in, needs only the token. |
| `/admin/*`                                                                                           | Staff, through `apps/admin`                                                                                                                                                                                           | A Cloudflare Access assertion in `Cf-Access-Jwt-Assertion`                                                                                                |

Paths without a version prefix are v1.

## Errors

Every error is answered as an [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details object, with `Content-Type: application/problem+json`.

| Member   | Content                                                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`   | `tag:qoodish.com,2026:<message key>`, the problem type of a refusal, named by a message key of `src/i18n`. Absent, and so `about:blank`, for any other error. |
| `title`  | For a refusal, the localized message of its problem type. Otherwise the phrase of the response status, such as `Not Found`.                                   |
| `status` | The response status.                                                                                                                                          |
| `detail` | The localized message of every message key the refusal reports, or what went wrong for any other error.                                                       |

Clients tell refusals apart by `type`, never by `title` or `detail`.
The problem types are the message keys of `src/i18n/en.ts`, each titled by the message it states.
A refusal answers 409 when every key it reports is a conflict with the current state (`STATE_CONFLICTS` in `src/errors.ts`), 400 for an unsupported report target, and 422 otherwise.
A change to one's own chapter, or its deletion, answers 412 when it carries an `If-Match` that does not name the chapter's current `ETag`. While it has a draft, that is the `ETag` of the draft (`GET /me/chapters/:id/draft`).
A change to a checkin, but not its deletion, does the same against the `etag` that each checkin of a journey comes with, and a change to a note against the `etag` that each note of a pin comes with, unless the note already reads as the change would leave it.
When a refusal reports several keys, `type` and `title` name the first, as RFC 9457 recommends naming the most relevant problem, and `detail` states them all.

## Authorization

Who may do what is decided in the API, and the app offers only what the API accepts: a map lists the viewer's `permissions`, a pin and a note say whether they are `editable` and `deletable`, a comment whether it is `deletable`, and a pin whether it is `reportable`.

This section is the specification of these rules: change it in the same pull request as the code. `MAP_ROLE_PERMISSIONS` in `src/map-roles.ts` lists exactly the permissions the map roles table below gives each role, and the `permissions` field and the checks are derived from it.

### Reading

- A public map and what is on it are readable by anyone, signed in or not. A private map is readable only by its author and its coauthors.
- A block works both ways: neither user can read the other's maps and the pins on them, notes, chapters, journals or comments, nor like, comment on, bookmark or invite the other. Blocking someone ends the bookmarks and coauthorships between the two.
- Muting hides the muted user from the muter's own feeds and from the notes and comments listed under a pin or a chapter. The muter can still open, like and comment on a note the muted user wrote.
- Content the viewer cannot read, including content a moderation decision removed, is left out of lists and counts and answers 404, as if it did not exist.

### Map roles

A map has two roles: its author (`maps.user_id`) and its coauthors (users who accepted an invitation). Everyone else who can read the map is a reader; a reader who is not signed in is a guest.

| Action                                                  | Permission               | Author | Coauthor | Reader | Guest |
| ------------------------------------------------------- | ------------------------ | :----: | :------: | :----: | :---: |
| Edit the map's name, description and image              | `edit_map`               |   ✓    |    ✓     |        |       |
| Add and edit pins, and manage the map's tags            | `edit_map`               |   ✓    |    ✓     |        |       |
| Write notes on its pins                                 | `edit_map`               |   ✓    |    ✓     |        |       |
| Change whether the map is public or private             | `change_visibility`      |   ✓    |          |        |       |
| Delete the map                                          | `delete_map`             |   ✓    |          |        |       |
| Invite coauthors                                        | `invite_coauthors`       |   ✓    |          |        |       |
| Remove a coauthor                                       | `remove_coauthors`       |   ✓    |          |        |       |
| Delete a pin that has no notes                          | `delete_pin`             |   ✓    |    ✓     |        |       |
| Delete a pin with the notes on it                       | `delete_pins_with_notes` |   ✓    |          |        |       |
| Delete a note by another user                           | `delete_others_notes`    |   ✓    |          |        |       |
| Leave the map                                           |                          |        |    ✓     |        |       |
| Bookmark the map, if it is public                       |                          |        |          |   ✓    |       |
| Record a journey on the map and write a chapter from it |                          |   ✓    |    ✓     |   ✓    |       |
| Like and comment on its notes and chapters              |                          |   ✓    |    ✓     |   ✓    |       |

- A map action outside the viewer's role answers 404, except a change of visibility in a coauthor's update, which answers 403 and writes nothing.
- A coauthor deletes a pin only once it has no notes: deleting one that still has a note answers 409. A note the coauthor cannot see because of a block still counts. The author deletes a pin with every note on it, including notes a block or a mute hides from them. A pin's `has_notes` says whether any note is left on it, counting the hidden ones, so that a client can ask before deleting them. A pin belongs to its map, as a tag does, not to whoever added it: adding a pin or writing a note on it gives no right to the pin after leaving the map.
- Deleting a pin leaves its notes as they are: they are hidden along with the pin, and come back with it when it is restored.
- The author is the only role that removes what others wrote on the map: one note at a time, or every note on a pin along with it.
- Accepting an invitation to a map that was deleted or removed by moderation answers 404; declining it still works.

### Own content

| Action                                  | Who                                                                                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Edit a note, a chapter or a comment     | Its author, while they can still read it                                                                                                                                                          |
| Delete a note                           | Its author, or the author of the map it is on                                                                                                                                                     |
| Delete a chapter or a comment           | Its author                                                                                                                                                                                        |
| Delete a comment on a note or a chapter | The author of that note or chapter                                                                                                                                                                |
| Report content                          | Anyone signed in who can read it, or could but for their own block of its author, except its author (for a pin, the author of its current version, or the map's author once that account is gone) |

- Publishing a chapter needs a map its author can read when the chapter is written, blocks included; otherwise it answers 422 as a chapter whose map is not specified. A draft can still be edited, and so can a published chapter, whose changes are published without checking the map again.
- Saving the draft of a published chapter (`PUT /me/chapters/:id/draft`) leaves what readers see as it was until `PUT /me/chapters/:id` publishes the draft with the status `published`, or turns the chapter back into it with `draft`. While there is a draft, that needs both the `status` and an `If-Match`, and answers 409 without them, as whoever sent it may not know of the draft. Only the author reads the draft.
- Only the author reads the earlier versions of a chapter (`GET /me/chapters/:id/revisions`), where a version that changed nothing is left out. Restoring one (`POST /me/chapters/:chapterId/revisions/:id/restore`) saves it as the draft, so readers of a published chapter get it once the draft is published, and keeps the version it replaces.

### Restoring deleted content

Deleting content keeps it, so that the deletion can be undone. `POST …/restore` on the content's own path brings it back as it was before the deletion.

| Content          | Who may restore it                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| Map              | Whoever deleted it, while they may still delete it                                                |
| Pin              | Whoever deleted it, while they may still delete it                                                |
| Note             | Whoever deleted it, while they may still delete it and can read its pin                           |
| Comment          | Whoever deleted it, while they may still delete it                                                |
| Chapter          | Its author                                                                                        |
| Journey          | Its traveller, while they can still read the map of an unfinished journey                         |
| Milestone        | The traveller of its journey, while the journey is unfinished and its pin can still be referenced |
| Checkin          | The traveller of its journey                                                                      |
| Tag group or tag | Anyone who may edit the map                                                                       |

- Restoring something that is not deleted, that the viewer did not delete, that they could no longer delete, or whose restorable period under [Deleting content](#deleting-content) has ended answers 404.
- A chapter comes back as the draft or the published chapter it was, still written from its journey and with the draft of its unpublished changes. A published chapter whose map its author can no longer read comes back as a draft, as publishing it would be refused. If another chapter has been written from its journey since, restoring it answers 409. A chapter deleted before chapters could be restored comes back without its journey, which its deletion did not keep.
- A journey comes back with its milestones, checkins and the link from its chapter, which its deletion only hid. Restoring an unfinished journey answers 409 while another unfinished journey exists on its map.
- A milestone comes back only while its journey is unfinished, as removing one is allowed then. Restoring one of a finished journey answers 409.
- Adding a deleted milestone's pin to the journey again restores that milestone at the end of the plan, with the pin's current name and position.
- Restoring a map brings back its pins, and restoring a pin the notes it hid; a pin or a note deleted on its own before stays deleted.

### Staff

Staff reach `/admin/*` through `apps/admin`. Each staff role (`roles`) grants permissions (`role_permissions`), and a staff member may do what any of their roles permits.

| Permission       | Allows                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------- |
| `read_reports`   | Listing reports and reading the reported content                                        |
| `decide_reports` | Recording a moderation decision on a report                                             |
| `manage_staff`   | Listing roles, adding and revoking staff members, and granting and removing their roles |

- A staff member cannot change their own roles: granting one to themselves answers 403, and removing their roles or revoking themselves answers 422.

## Notifications

A notification tells a user what someone else did to them or to their content. Like the authorization rules, this section is the specification: change it in the same pull request as the code.

| Key                | Recipient                                         | When                                                                               | Listed while                                                                                   | Leads to                      |
| ------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------- |
| `coauthor_invited` | The invitee                                       | Someone invites them to coauthor a map                                             | The map can be shown                                                                           | The invitations               |
| `coauthor_joined`  | The inviter                                       | The invitee accepts; declining tells no one                                        | The map can be shown                                                                           | The map                       |
| `liked`            | The author of the note, chapter or comment        | Someone likes it                                                                   | The like stands and the content can be shown                                                   | The note's pin or the chapter |
| `comment`          | The author of the note or chapter                 | Someone comments on it                                                             | The notifier still has a comment on it that can be shown, and the note or chapter can be shown | The note's pin or the chapter |
| `published`        | The author and the coauthors of the chapter's map | A chapter is published from the map                                                | The chapter stays published                                                                    | The chapter                   |
| `note_deleted`     | The writer of the note                            | The author of the map deletes the note, or deletes its pin while the note is on it | The deletion stands: undoing it takes the notice back                                          | The map                       |

- No one is told about their own action, and nothing is recorded across a block. A user who blocks or mutes the notifier is neither shown nor pushed their notifications.
- Notifications are kept as they were recorded, and listing them decides which still hold: a notice about content that was deleted, removed by moderation or left on a map that is gone is not listed, nor pushed, nor marked read. They are deleted along with an account (the recipient's, the notifier's, or that of the author of the content they are about) and along with the content they are about when it is purged.
- A user is told once per notifier about the same like, publication or deleted note, even if it is undone and done again.
- Each notification of a key is pushed to the recipient's registered browsers unless they turned that key off in their preferences; every key is on until they do. A `note_deleted` notice is only listed: the writer can do nothing about the deletion, so it has neither a push nor a preference.
- An invitation notice stays as a record of the invitation whatever its answer, which the invitations list shows.

## Deleting content

Deleted content is hidden at once and can be restored for a period that depends on what it is to the people who use it; after that it is purged. Like the authorization rules, this section is the specification: change it in the same pull request as the code.

| Content                   | What it is                                    | Restorable for | Purged with                                                 |
| ------------------------- | --------------------------------------------- | -------------- | ----------------------------------------------------------- |
| Map, pin                  | A collection of places that coauthors share   | 30 days        | Everything on it, including what others added               |
| Note                      | A post that others react to                   | 30 days        | Its revisions, its images, and the comments and likes on it |
| Comment                   | A short remark                                | 1 day          | Its revisions, the likes on it and the notices about it     |
| Chapter                   | A piece of writing                            | 30 days        | Its revisions, its images, and the comments and likes on it |
| Journey                   | The record of a trip                          | 30 days        | Its milestones, checkins, photos and path                   |
| Checkin                   | Where the traveller was at a moment           | 1 day          | Its photos                                                  |
| Milestone, tag group, tag | An edit to a journey's plan or a map's fields | 1 day          | Nothing else                                                |

- A long piece of work, or a whole trip that cannot be recorded again, can be restored for 30 days, as a post on Instagram, a blog post in WordPress or an activity on Strava can. A short remark, a single place the traveller was, or an edit can be restored for a day, enough to undo it, and is then gone, as a deleted point on Google Maps Timeline is: deleting a single place is usually meant to remove it.
- Purging deletes the content's rows, every revision of it and the deletion and restoration rows recorded for it, in one batch. D1 Time Travel keeps purged rows for up to 30 days.
- `ContentPurge`, a Workflow scheduled every hour, purges a bounded batch of what can no longer be restored, so content is purged within an hour after its period ends unless a backlog has built up.
- Purging a checkin, a note, a pin, a map or a chapter deletes, in the same batch, the records of its photos that nothing else shows, such as the cover or the content of another of the author's chapters, and queues their URLs (`image_deletions`). Each run deletes a bounded number of queued photos at Cloudflare Images, and a photo stays queued until that has succeeded.
- Taking back a like, a bookmark, a mute or a block deletes it at once: doing it again undoes that.
- Deleting an account deletes at once everything the account owns, deleted content included. Pins belong to their maps, so a pin the account added to someone else's map stays, and so does the account's edit in its history, without the account behind it. A journal, which each account has one of, is deleted only with its account.
- Content that someone has reported is not purged while the report awaits a decision, and is kept for 6 months after a moderation decision on it so that the decision can be objected to, and for as long as an objection to that decision awaits a new one. Staff record an objection that reaches them by mail against the number of the decision it objects to, and answer it by recording a decision on the report. Content that would take reported content with it, such as a note with a reported comment or a map with a reported pin, is kept for as long. A report and a moderation decision are kept as the record of what was reported and decided. They show the content through the revision that was reported or reviewed, which goes with the content when it is purged or its author's account is deleted.
- A tag group or a tag that a revision of a pin still shows is kept for as long as that revision, so that the pin's history keeps showing it. A tag group goes with its tags.

## Data model

The diagram below is generated from `src/db/schema.ts`. After changing the schema, run `pnpm db:erd` to update it; `pnpm test` fails while it is out of date.

```mermaid
erDiagram
  users ||..o{ blocks : "blocked_id"
  users ||..o{ blocks : "blocker_id"
  maps ||..o{ bookmarks : "map_id"
  users ||..o{ bookmarks : "user_id"
  chapter_revisions ||..o{ chapter_revision_images : "chapter_revision_id"
  images ||..o{ chapter_revision_images : "image_id"
  chapters ||..o{ chapter_revisions : "chapter_id"
  users ||..o{ chapter_revisions : "user_id"
  chapter_revisions |o..o{ chapters : "current_revision_id"
  chapter_revisions |o..o{ chapters : "draft_revision_id"
  journeys |o..o| chapters : "journey_id"
  maps |o..o{ chapters : "map_id"
  users ||..o{ chapters : "user_id"
  maps ||..o{ coauthorship_invitations : "map_id"
  users ||..o{ coauthorship_invitations : "invitee_id"
  users ||..o{ coauthorship_invitations : "inviter_id"
  maps ||..o{ coauthorships : "map_id"
  users ||..o{ coauthorships : "user_id"
  comments ||..o{ comment_revisions : "comment_id"
  users ||..o{ comment_revisions : "user_id"
  comment_revisions |o..o{ comments : "current_revision_id"
  maps ||..o{ featured_maps : "map_id"
  users ||..o{ images : "user_id"
  journals ||..o{ journal_bookmarks : "journal_id"
  users ||..o{ journal_bookmarks : "user_id"
  journals ||..o{ journal_revisions : "journal_id"
  users ||..o{ journal_revisions : "user_id"
  journal_revisions |o..o{ journals : "current_revision_id"
  users ||..o| journals : "user_id"
  journey_checkins ||..o{ journey_checkin_deletions : "journey_checkin_id"
  images ||..o{ journey_checkin_images : "image_id"
  journey_checkins ||..o{ journey_checkin_images : "journey_checkin_id"
  journey_checkin_deletions ||..o| journey_checkin_restorations : "journey_checkin_deletion_id"
  journeys ||..o{ journey_checkins : "journey_id"
  pins |o..o{ journey_checkins : "pin_id"
  journeys ||..o{ journey_deletions : "journey_id"
  journey_deletions ||..o| journey_restorations : "journey_deletion_id"
  maps |o..o{ journeys : "map_id"
  users ||..o{ journeys : "user_id"
  images ||..o{ map_revision_images : "image_id"
  map_revisions ||..o{ map_revision_images : "map_revision_id"
  maps ||..o{ map_revisions : "map_id"
  users |o..o{ map_revisions : "user_id"
  map_revisions |o..o{ maps : "current_revision_id"
  users ||..o{ maps : "user_id"
  milestones ||..o{ milestone_deletions : "milestone_id"
  milestone_deletions ||..o| milestone_restorations : "milestone_deletion_id"
  journeys ||..o{ milestones : "journey_id"
  pins |o..o{ milestones : "pin_id"
  staff_members |o..o{ moderation_decisions : "staff_member_id"
  users |o..o{ moderation_decisions : "author_id"
  users |o..o{ moderation_decisions : "moderator_id"
  moderation_decisions ||..o| moderation_objections : "decision_id"
  staff_members ||..o{ moderation_objections : "staff_member_id"
  users ||..o{ mutes : "muted_id"
  users ||..o{ mutes : "muter_id"
  images ||..o{ note_revision_images : "image_id"
  note_revisions ||..o{ note_revision_images : "note_revision_id"
  notes ||..o{ note_revisions : "note_id"
  users ||..o{ note_revisions : "user_id"
  note_revisions |o..o{ notes : "current_revision_id"
  pins ||..o{ notes : "pin_id"
  users ||..o{ notes : "user_id"
  maps ||..o{ pin_properties : "map_id"
  pin_properties ||..o{ pin_property_options : "pin_property_id"
  pin_property_options ||..o{ pin_revision_property_options : "pin_property_option_id"
  pin_revisions ||..o{ pin_revision_property_options : "pin_revision_id"
  pins ||..o{ pin_revisions : "pin_id"
  users |o..o{ pin_revisions : "user_id"
  maps ||..o{ pins : "map_id"
  pin_revisions |o..o{ pins : "current_revision_id"
  users ||..o{ push_registrations : "user_id"
  users |o..o{ reports : "reporter_id"
  roles ||..o{ role_permissions : "role_id"
  roles ||..o{ staff_member_roles : "role_id"
  staff_members ||..o{ staff_member_roles : "staff_member_id"
  users ||..o{ user_preferences : "user_id"
  images |o..o{ user_revisions : "image_id"
  users ||..o{ user_revisions : "user_id"
  images |o..o{ users : "image_id"
  user_revisions |o..o{ users : "current_revision_id"
  blocks {
    integer id PK
    integer blocked_id FK
    integer blocker_id FK
    text created_at
  }
  bookmarks {
    integer id PK
    text created_at
    integer map_id FK
    text updated_at
    integer user_id FK
  }
  chapter_revision_images {
    integer id PK
    integer chapter_revision_id FK
    text created_at
    integer image_id FK
    text updated_at
  }
  chapter_revisions {
    integer id PK
    integer chapter_id FK
    text content
    text created_at
    text map_features
    text status
    integer status_changed
    text title
    text updated_at
    integer user_id FK
  }
  chapters {
    integer id PK
    text content
    text created_at
    integer current_revision_id FK
    integer draft_revision_id FK
    integer journey_id FK, UK
    text map_features
    integer map_id FK
    text status
    text title
    text updated_at
    integer user_id FK
  }
  coauthorship_invitations {
    integer id PK
    text created_at
    integer invitee_id FK
    integer inviter_id FK
    integer map_id FK
    integer status
    text updated_at
  }
  coauthorships {
    integer id PK
    text created_at
    integer map_id FK
    text updated_at
    integer user_id FK
  }
  comment_revisions {
    integer id PK
    text body
    integer comment_id FK
    text created_at
    text status
    text updated_at
    integer user_id FK
  }
  comments {
    integer id PK
    text body
    integer commentable_id
    text commentable_type
    text created_at
    integer current_revision_id FK
    text status
    text updated_at
    integer user_id
  }
  featured_maps {
    integer id PK
    text created_at
    integer map_id FK
    text updated_at
  }
  image_deletions {
    integer id PK
    text created_at
    integer image_id UK
    text url
  }
  images {
    integer id PK
    text created_at
    text updated_at
    text url UK
    integer user_id FK
  }
  journal_bookmarks {
    integer id PK
    text created_at
    integer journal_id FK
    text updated_at
    integer user_id FK
  }
  journal_revisions {
    integer id PK
    text created_at
    text description
    integer journal_id FK
    text title
    text updated_at
    integer user_id FK
  }
  journals {
    integer id PK
    text created_at
    integer current_revision_id FK
    text description
    text title
    text updated_at
    integer user_id FK, UK
  }
  journey_checkin_deletions {
    integer id PK
    text created_at
    integer journey_checkin_id FK
  }
  journey_checkin_images {
    integer id PK
    text created_at
    integer image_id FK
    integer journey_checkin_id FK
  }
  journey_checkin_restorations {
    integer id PK
    text created_at
    integer journey_checkin_deletion_id FK, UK
  }
  journey_checkins {
    integer id PK
    text checked_in_at
    text created_at
    integer journey_id FK
    real latitude
    real longitude
    text name
    text note
    text origin
    integer pin_id FK
    text request_key
    text updated_at
  }
  journey_deletions {
    integer id PK
    text created_at
    integer journey_id FK
  }
  journey_restorations {
    integer id PK
    text created_at
    integer journey_deletion_id FK, UK
  }
  journeys {
    integer id PK
    text created_at
    text encoded_path
    text finished_at
    integer map_id FK
    text started_at
    text updated_at
    integer user_id FK
  }
  map_revision_images {
    integer id PK
    text created_at
    integer image_id FK
    integer map_revision_id FK
    text updated_at
  }
  map_revisions {
    integer id PK
    text created_at
    text description
    real latitude
    real longitude
    integer map_id FK
    text name
    integer private
    text status
    text updated_at
    integer user_id FK
  }
  maps {
    integer id PK
    text base_id_val
    text base_name
    text created_at
    integer current_revision_id FK
    text description
    integer invitable
    real latitude
    real longitude
    text name
    integer private
    integer shared
    text status
    text updated_at
    integer user_id FK
  }
  milestone_deletions {
    integer id PK
    text created_at
    integer milestone_id FK
  }
  milestone_restorations {
    integer id PK
    text created_at
    integer milestone_deletion_id FK, UK
  }
  milestones {
    integer id PK
    text created_at
    integer journey_id FK
    real latitude
    real longitude
    text name
    integer pin_id FK
    integer position
    text updated_at
  }
  moderation_decisions {
    integer id PK
    integer author_id FK
    text created_at
    integer moderatable_id
    text moderatable_type
    integer moderator_id FK
    text outcome
    text reason
    integer reviewed_revision_id
    integer staff_member_id FK
  }
  moderation_objections {
    integer id PK
    text created_at
    integer decision_id FK, UK
    text details
    integer staff_member_id FK
  }
  mutes {
    integer id PK
    text created_at
    integer muted_id FK
    integer muter_id FK
  }
  note_revision_images {
    integer id PK
    text created_at
    integer image_id FK
    integer note_revision_id FK
    text updated_at
  }
  note_revisions {
    integer id PK
    text body
    text created_at
    integer note_id FK
    text status
    text updated_at
    integer user_id FK
  }
  notes {
    integer id PK
    text body
    text created_at
    integer current_revision_id FK
    integer pin_id FK
    text status
    text updated_at
    integer user_id FK
  }
  notifications {
    integer id PK
    text created_at
    text key
    integer notifiable_id
    text notifiable_type
    integer notifier_id
    text notifier_type
    integer read
    integer recipient_id
    text recipient_type
    text updated_at
  }
  pin_properties {
    integer id PK
    integer map_id FK
    text name
    integer position
    integer multiple
    text icon
    text color
    text status
    text created_at
    text updated_at
  }
  pin_property_options {
    integer id PK
    integer pin_property_id FK
    text name
    integer position
    text icon
    text status
    text created_at
    text updated_at
  }
  pin_revision_property_options {
    integer id PK
    integer pin_revision_id FK
    integer pin_property_option_id FK
    text created_at
    text updated_at
  }
  pin_revisions {
    integer id PK
    text created_at
    real latitude
    real longitude
    text name
    integer pin_id FK
    text status
    text updated_at
    integer user_id FK
  }
  pins {
    integer id PK
    text created_at
    integer current_revision_id FK
    real latitude
    real longitude
    integer map_id FK
    text name
    text status
    text updated_at
  }
  push_registrations {
    integer id PK
    text created_at
    text fid UK
    text updated_at
    integer user_id FK
  }
  reports {
    integer id PK
    text category
    text created_at
    text details
    text locale
    integer moderatable_id
    text moderatable_type
    integer reported_revision_id
    integer reporter_id FK
  }
  role_permissions {
    integer id PK
    text created_at
    text permission
    integer role_id FK
    text updated_at
  }
  roles {
    integer id PK
    text created_at
    text description
    text name UK
    text updated_at
  }
  staff_member_roles {
    integer id PK
    text created_at
    integer role_id FK
    integer staff_member_id FK
    text updated_at
  }
  staff_members {
    integer id PK
    text created_at
    text email UK
    text revoked_at
    text updated_at
  }
  user_preferences {
    integer id PK
    text created_at
    text updated_at
    integer user_id FK
    text web_push
  }
  user_revisions {
    integer id PK
    text biography
    text created_at
    integer image_id FK
    text name
    text updated_at
    integer user_id FK
  }
  users {
    integer id PK
    text biography
    text created_at
    integer current_revision_id FK
    text email
    integer image_id FK
    text locale
    text name
    text uid UK
    text updated_at
  }
  votes {
    integer id PK
    text created_at
    text updated_at
    integer votable_id
    text votable_type
    integer vote_flag
    text vote_scope
    integer vote_weight
    integer voter_id
    text voter_type
  }
```

## Deploy

Workers Builds applies pending migrations and deploys the worker from `master`, so a merge is the release, and deploys every other branch of the dev worker as a Worker Preview. To deploy the checked-out revision from a machine that is logged in to Cloudflare:

```bash
pnpm db:migrate:dev && pnpm exec cf deploy --mode dev
```

A change to existing data ships as a SQL script under `scripts/`, which leaves the data as it found it when run again. Run it from this directory, on dev and then on prod, with these commands and no other client: `db:script:*` sends its statements as one batch, so a failing statement leaves the database as it was.

```bash
pnpm db:script:local "$(cat scripts/<script>.sql)"  # the local D1 that cf dev uses
```

On dev and prod:

1. Log in with the device flow, which prints a URL and a code for an account owner to approve, and keeps the token out of the keychain:

   ```bash
   pnpm exec cf auth login --no-browser --no-use-keyring
   ```

2. Take a Time Travel bookmark of each database, and keep it until the result is checked:

   ```bash
   pnpm db:bookmark:dev
   pnpm db:bookmark:prod
   ```

3. Run the script on dev, check the result, then run it on prod:

   ```bash
   pnpm db:script:dev "$(cat scripts/<script>.sql)"
   pnpm db:script:prod "$(cat scripts/<script>.sql)"
   ```

4. Log out:

   ```bash
   pnpm exec cf auth logout
   ```

To undo a run, restore the database to its bookmark with `pnpm exec cf d1 time-travel restore <database-id> --bookmark <bookmark>`.
