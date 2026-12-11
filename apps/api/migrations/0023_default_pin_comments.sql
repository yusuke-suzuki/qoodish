CREATE TABLE `__saved_sequences` AS SELECT `name`, `seq` FROM `sqlite_sequence` WHERE `name` IN ('pins', 'pin_revisions');--> statement-breakpoint
CREATE TABLE `__saved_pins` AS SELECT * FROM `pins`;--> statement-breakpoint
CREATE TABLE `__saved_pin_revisions` AS SELECT * FROM `pin_revisions`;--> statement-breakpoint
CREATE TABLE `__saved_pin_revision_images` AS SELECT * FROM `pin_revision_images`;--> statement-breakpoint
CREATE TABLE `__saved_pin_revision_property_options` AS SELECT * FROM `pin_revision_property_options`;--> statement-breakpoint
CREATE TABLE `__saved_notes` AS SELECT * FROM `notes`;--> statement-breakpoint
CREATE TABLE `__saved_note_revisions` AS SELECT * FROM `note_revisions`;--> statement-breakpoint
CREATE TABLE `__saved_note_revision_images` AS SELECT * FROM `note_revision_images`;--> statement-breakpoint
CREATE TABLE `__saved_milestones` AS SELECT * FROM `milestones` WHERE `pin_id` IS NOT NULL;--> statement-breakpoint
CREATE TABLE `__saved_journey_checkins` AS SELECT * FROM `journey_checkins` WHERE `pin_id` IS NOT NULL;--> statement-breakpoint
CREATE TABLE `__saved_journey_checkin_images` AS SELECT * FROM `journey_checkin_images` WHERE `journey_checkin_id` IN (SELECT `id` FROM `__saved_journey_checkins`);--> statement-breakpoint
DELETE FROM `journey_checkin_images` WHERE `id` IN (SELECT `id` FROM `__saved_journey_checkin_images`);--> statement-breakpoint
DELETE FROM `journey_checkins` WHERE `pin_id` IS NOT NULL;--> statement-breakpoint
DELETE FROM `milestones` WHERE `pin_id` IS NOT NULL;--> statement-breakpoint
DELETE FROM `note_revision_images`;--> statement-breakpoint
DELETE FROM `note_revisions`;--> statement-breakpoint
DELETE FROM `notes`;--> statement-breakpoint
DELETE FROM `pin_revision_images`;--> statement-breakpoint
DELETE FROM `pin_revision_property_options`;--> statement-breakpoint
DROP TRIGGER `pins_fts_ai`;--> statement-breakpoint
DROP TRIGGER `pins_fts_ad`;--> statement-breakpoint
DROP TRIGGER `pins_fts_au`;--> statement-breakpoint
DROP TABLE `pins_fts`;--> statement-breakpoint
DROP TABLE `pin_revisions`;--> statement-breakpoint
DROP TABLE `pins`;--> statement-breakpoint
CREATE TABLE `pins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`comment` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`current_revision_id` integer,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`map_id` integer NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'published' NOT NULL,
	`updated_at` text NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`current_revision_id`) REFERENCES `pin_revisions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `pin_revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`comment` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`name` text NOT NULL,
	`pin_id` integer NOT NULL,
	`status` text DEFAULT 'published' NOT NULL,
	`updated_at` text NOT NULL,
	`user_id` integer,
	FOREIGN KEY (`pin_id`) REFERENCES `pins`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `index_pins_on_created_at` ON `pins` (`created_at`);--> statement-breakpoint
CREATE INDEX `index_pins_on_current_revision_id` ON `pins` (`current_revision_id`);--> statement-breakpoint
CREATE INDEX `index_pins_on_map_id` ON `pins` (`map_id`);--> statement-breakpoint
CREATE INDEX `index_pins_on_status_and_created_at` ON `pins` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `index_pins_on_user_id` ON `pins` (`user_id`);--> statement-breakpoint
CREATE INDEX `index_pin_revisions_on_pin_id_and_id` ON `pin_revisions` (`pin_id`,`id`);--> statement-breakpoint
CREATE INDEX `index_pin_revisions_on_pin_id` ON `pin_revisions` (`pin_id`);--> statement-breakpoint
CREATE INDEX `index_pin_revisions_on_user_id` ON `pin_revisions` (`user_id`);--> statement-breakpoint
INSERT INTO `pins` (`id`, `comment`, `created_at`, `current_revision_id`, `latitude`, `longitude`, `map_id`, `name`, `status`, `updated_at`, `user_id`) SELECT `id`, `comment`, `created_at`, NULL, `latitude`, `longitude`, `map_id`, `name`, `status`, `updated_at`, `user_id` FROM `__saved_pins`;--> statement-breakpoint
INSERT INTO `pin_revisions` (`id`, `comment`, `created_at`, `latitude`, `longitude`, `name`, `pin_id`, `status`, `updated_at`, `user_id`) SELECT `id`, `comment`, `created_at`, `latitude`, `longitude`, `name`, `pin_id`, `status`, `updated_at`, `user_id` FROM `__saved_pin_revisions`;--> statement-breakpoint
UPDATE `pins` SET `current_revision_id` = `saved`.`current_revision_id` FROM `__saved_pins` AS `saved` WHERE `saved`.`id` = `pins`.`id` AND `saved`.`current_revision_id` IS NOT NULL;--> statement-breakpoint
INSERT INTO `pin_revision_images` (`id`, `created_at`, `image_id`, `pin_revision_id`, `updated_at`) SELECT `id`, `created_at`, `image_id`, `pin_revision_id`, `updated_at` FROM `__saved_pin_revision_images`;--> statement-breakpoint
INSERT INTO `pin_revision_property_options` (`id`, `pin_revision_id`, `pin_property_option_id`, `created_at`, `updated_at`) SELECT `id`, `pin_revision_id`, `pin_property_option_id`, `created_at`, `updated_at` FROM `__saved_pin_revision_property_options`;--> statement-breakpoint
INSERT INTO `notes` (`id`, `body`, `created_at`, `current_revision_id`, `pin_id`, `status`, `updated_at`, `user_id`) SELECT `id`, `body`, `created_at`, NULL, `pin_id`, `status`, `updated_at`, `user_id` FROM `__saved_notes`;--> statement-breakpoint
INSERT INTO `note_revisions` (`id`, `body`, `created_at`, `note_id`, `status`, `updated_at`, `user_id`) SELECT `id`, `body`, `created_at`, `note_id`, `status`, `updated_at`, `user_id` FROM `__saved_note_revisions`;--> statement-breakpoint
UPDATE `notes` SET `current_revision_id` = `saved`.`current_revision_id` FROM `__saved_notes` AS `saved` WHERE `saved`.`id` = `notes`.`id` AND `saved`.`current_revision_id` IS NOT NULL;--> statement-breakpoint
INSERT INTO `note_revision_images` (`id`, `created_at`, `image_id`, `note_revision_id`, `updated_at`) SELECT `id`, `created_at`, `image_id`, `note_revision_id`, `updated_at` FROM `__saved_note_revision_images`;--> statement-breakpoint
INSERT INTO `milestones` (`id`, `created_at`, `journey_id`, `latitude`, `longitude`, `name`, `pin_id`, `position`, `updated_at`) SELECT `id`, `created_at`, `journey_id`, `latitude`, `longitude`, `name`, `pin_id`, `position`, `updated_at` FROM `__saved_milestones`;--> statement-breakpoint
INSERT INTO `journey_checkins` (`id`, `checked_in_at`, `created_at`, `journey_id`, `latitude`, `longitude`, `name`, `note`, `origin`, `pin_id`, `status`, `updated_at`) SELECT `id`, `checked_in_at`, `created_at`, `journey_id`, `latitude`, `longitude`, `name`, `note`, `origin`, `pin_id`, `status`, `updated_at` FROM `__saved_journey_checkins`;--> statement-breakpoint
INSERT INTO `journey_checkin_images` (`id`, `created_at`, `image_id`, `journey_checkin_id`) SELECT `id`, `created_at`, `image_id`, `journey_checkin_id` FROM `__saved_journey_checkin_images`;--> statement-breakpoint
CREATE VIRTUAL TABLE `pins_fts` USING fts5(`name`, content='pins', content_rowid='id', tokenize='trigram remove_diacritics 1');--> statement-breakpoint
CREATE TRIGGER `pins_fts_ai` AFTER INSERT ON `pins` BEGIN
  INSERT INTO `pins_fts`(`rowid`, `name`) VALUES (new.`id`, new.`name`);
END;--> statement-breakpoint
CREATE TRIGGER `pins_fts_ad` AFTER DELETE ON `pins` BEGIN
  INSERT INTO `pins_fts`(`pins_fts`, `rowid`, `name`) VALUES ('delete', old.`id`, old.`name`);
END;--> statement-breakpoint
CREATE TRIGGER `pins_fts_au` AFTER UPDATE OF `name` ON `pins` BEGIN
  INSERT INTO `pins_fts`(`pins_fts`, `rowid`, `name`) VALUES ('delete', old.`id`, old.`name`);
  INSERT INTO `pins_fts`(`rowid`, `name`) VALUES (new.`id`, new.`name`);
END;--> statement-breakpoint
INSERT INTO `pins_fts`(`pins_fts`) VALUES ('rebuild');--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` IN (SELECT `name` FROM `__saved_sequences`);--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT `name`, `seq` FROM `__saved_sequences`;--> statement-breakpoint
DROP TABLE `__saved_sequences`;--> statement-breakpoint
DROP TABLE `__saved_pins`;--> statement-breakpoint
DROP TABLE `__saved_pin_revisions`;--> statement-breakpoint
DROP TABLE `__saved_pin_revision_images`;--> statement-breakpoint
DROP TABLE `__saved_pin_revision_property_options`;--> statement-breakpoint
DROP TABLE `__saved_notes`;--> statement-breakpoint
DROP TABLE `__saved_note_revisions`;--> statement-breakpoint
DROP TABLE `__saved_note_revision_images`;--> statement-breakpoint
DROP TABLE `__saved_milestones`;--> statement-breakpoint
DROP TABLE `__saved_journey_checkins`;--> statement-breakpoint
DROP TABLE `__saved_journey_checkin_images`;
