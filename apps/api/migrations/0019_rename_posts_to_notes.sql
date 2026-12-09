ALTER TABLE `posts` RENAME TO `notes`;--> statement-breakpoint
ALTER TABLE `post_revisions` RENAME TO `note_revisions`;--> statement-breakpoint
ALTER TABLE `post_revision_images` RENAME TO `note_revision_images`;--> statement-breakpoint
ALTER TABLE `note_revisions` RENAME COLUMN `post_id` TO `note_id`;--> statement-breakpoint
ALTER TABLE `note_revision_images` RENAME COLUMN `post_revision_id` TO `note_revision_id`;--> statement-breakpoint
DROP INDEX `index_posts_on_pin_id_and_user_id_published`;--> statement-breakpoint
DROP INDEX `index_posts_on_current_revision_id`;--> statement-breakpoint
DROP INDEX `index_posts_on_pin_id`;--> statement-breakpoint
DROP INDEX `index_posts_on_status_and_created_at`;--> statement-breakpoint
DROP INDEX `index_posts_on_user_id_and_created_at`;--> statement-breakpoint
DROP INDEX `index_post_revisions_on_post_id_and_id`;--> statement-breakpoint
DROP INDEX `index_post_revisions_on_user_id`;--> statement-breakpoint
DROP INDEX `index_post_revision_images_on_post_revision_id_and_image_id`;--> statement-breakpoint
DROP INDEX `index_post_revision_images_on_image_id`;--> statement-breakpoint
CREATE UNIQUE INDEX `index_notes_on_pin_id_and_user_id_published` ON `notes` (`pin_id`,`user_id`) WHERE status = 'published';--> statement-breakpoint
CREATE INDEX `index_notes_on_current_revision_id` ON `notes` (`current_revision_id`);--> statement-breakpoint
CREATE INDEX `index_notes_on_pin_id` ON `notes` (`pin_id`);--> statement-breakpoint
CREATE INDEX `index_notes_on_status_and_created_at` ON `notes` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `index_notes_on_user_id_and_created_at` ON `notes` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `index_note_revisions_on_note_id_and_id` ON `note_revisions` (`note_id`,`id`);--> statement-breakpoint
CREATE INDEX `index_note_revisions_on_user_id` ON `note_revisions` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `index_note_revision_images_on_note_revision_id_and_image_id` ON `note_revision_images` (`note_revision_id`,`image_id`);--> statement-breakpoint
CREATE INDEX `index_note_revision_images_on_image_id` ON `note_revision_images` (`image_id`);--> statement-breakpoint
CREATE VIEW `posts` AS SELECT `id`, `body`, `created_at`, `current_revision_id`, `pin_id`, `status`, `updated_at`, `user_id` FROM `notes`;--> statement-breakpoint
CREATE VIEW `post_revisions` AS SELECT `id`, `body`, `created_at`, `note_id` AS `post_id`, `status`, `updated_at`, `user_id` FROM `note_revisions`;--> statement-breakpoint
CREATE VIEW `post_revision_images` AS SELECT `id`, `created_at`, `image_id`, `note_revision_id` AS `post_revision_id`, `updated_at` FROM `note_revision_images`;
