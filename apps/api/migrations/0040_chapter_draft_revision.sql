ALTER TABLE `chapters` ADD `draft_revision_id` integer REFERENCES chapter_revisions(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `index_chapters_on_draft_revision_id` ON `chapters` (`draft_revision_id`);--> statement-breakpoint
ALTER TABLE `chapter_revisions` ADD `status_changed` integer DEFAULT false NOT NULL;