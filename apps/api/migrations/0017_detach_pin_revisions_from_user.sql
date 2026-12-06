CREATE TABLE `__saved_sequences` AS SELECT `name`, `seq` FROM `sqlite_sequence` WHERE `name` = 'pin_revisions';--> statement-breakpoint
CREATE TABLE `__saved_pin_revision_images` AS SELECT * FROM `pin_revision_images`;--> statement-breakpoint
CREATE TABLE `__saved_pin_revision_property_options` AS SELECT * FROM `pin_revision_property_options`;--> statement-breakpoint
CREATE TABLE `__saved_pin_current_revisions` AS SELECT `id`, `current_revision_id` FROM `pins` WHERE `current_revision_id` IS NOT NULL;--> statement-breakpoint
CREATE TABLE `__new_pin_revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`comment` text NOT NULL,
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
INSERT INTO `__new_pin_revisions`("id", "comment", "created_at", "latitude", "longitude", "name", "pin_id", "status", "updated_at", "user_id") SELECT "id", "comment", "created_at", "latitude", "longitude", "name", "pin_id", "status", "updated_at", "user_id" FROM `pin_revisions`;--> statement-breakpoint
DELETE FROM `pin_revision_images`;--> statement-breakpoint
DELETE FROM `pin_revision_property_options`;--> statement-breakpoint
UPDATE `pins` SET `current_revision_id` = NULL WHERE `current_revision_id` IS NOT NULL;--> statement-breakpoint
DROP TABLE `pin_revisions`;--> statement-breakpoint
ALTER TABLE `__new_pin_revisions` RENAME TO `pin_revisions`;--> statement-breakpoint
CREATE INDEX `index_pin_revisions_on_pin_id_and_id` ON `pin_revisions` (`pin_id`,`id`);--> statement-breakpoint
CREATE INDEX `index_pin_revisions_on_pin_id` ON `pin_revisions` (`pin_id`);--> statement-breakpoint
CREATE INDEX `index_pin_revisions_on_user_id` ON `pin_revisions` (`user_id`);--> statement-breakpoint
INSERT INTO `pin_revision_images` SELECT * FROM `__saved_pin_revision_images`;--> statement-breakpoint
INSERT INTO `pin_revision_property_options` SELECT * FROM `__saved_pin_revision_property_options`;--> statement-breakpoint
UPDATE `pins` SET `current_revision_id` = `saved`.`current_revision_id` FROM `__saved_pin_current_revisions` AS `saved` WHERE `saved`.`id` = `pins`.`id`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` IN (SELECT `name` FROM `__saved_sequences`);--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT `name`, `seq` FROM `__saved_sequences`;--> statement-breakpoint
DROP TABLE `__saved_sequences`;--> statement-breakpoint
DROP TABLE `__saved_pin_revision_images`;--> statement-breakpoint
DROP TABLE `__saved_pin_revision_property_options`;--> statement-breakpoint
DROP TABLE `__saved_pin_current_revisions`;
