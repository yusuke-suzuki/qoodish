CREATE TABLE `__saved_sequences` AS SELECT `name`, `seq` FROM `sqlite_sequence` WHERE `name` = 'pins';--> statement-breakpoint
CREATE TABLE `__saved_pins` AS SELECT * FROM `pins`;--> statement-breakpoint
CREATE TABLE `__saved_milestone_restorations` AS SELECT * FROM `milestone_restorations`;--> statement-breakpoint
CREATE TABLE `__saved_milestone_deletions` AS SELECT * FROM `milestone_deletions`;--> statement-breakpoint
CREATE TABLE `__saved_milestones` AS SELECT * FROM `milestones`;--> statement-breakpoint
CREATE TABLE `__saved_journey_checkin_restorations` AS SELECT * FROM `journey_checkin_restorations`;--> statement-breakpoint
CREATE TABLE `__saved_journey_checkin_deletions` AS SELECT * FROM `journey_checkin_deletions`;--> statement-breakpoint
CREATE TABLE `__saved_journey_checkin_images` AS SELECT * FROM `journey_checkin_images`;--> statement-breakpoint
CREATE TABLE `__saved_journey_checkins` AS SELECT * FROM `journey_checkins`;--> statement-breakpoint
CREATE TABLE `__saved_note_revision_images` AS SELECT * FROM `note_revision_images`;--> statement-breakpoint
CREATE TABLE `__saved_note_revisions` AS SELECT * FROM `note_revisions`;--> statement-breakpoint
CREATE TABLE `__saved_notes` AS SELECT * FROM `notes`;--> statement-breakpoint
CREATE TABLE `__saved_pin_revision_property_options` AS SELECT * FROM `pin_revision_property_options`;--> statement-breakpoint
CREATE TABLE `__saved_pin_revisions` AS SELECT * FROM `pin_revisions`;--> statement-breakpoint
DELETE FROM `milestone_restorations`;--> statement-breakpoint
DELETE FROM `milestone_deletions`;--> statement-breakpoint
DELETE FROM `milestones`;--> statement-breakpoint
DELETE FROM `journey_checkin_restorations`;--> statement-breakpoint
DELETE FROM `journey_checkin_deletions`;--> statement-breakpoint
DELETE FROM `journey_checkin_images`;--> statement-breakpoint
DELETE FROM `journey_checkins`;--> statement-breakpoint
DELETE FROM `note_revision_images`;--> statement-breakpoint
DELETE FROM `note_revisions`;--> statement-breakpoint
DELETE FROM `notes`;--> statement-breakpoint
DELETE FROM `pin_revision_property_options`;--> statement-breakpoint
DELETE FROM `pin_revisions`;--> statement-breakpoint
DROP TABLE `pins`;--> statement-breakpoint
CREATE TABLE `pins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`current_revision_id` integer,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`map_id` integer NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'published' NOT NULL,
	`updated_at` text NOT NULL,
	`user_id` integer,
	FOREIGN KEY (`current_revision_id`) REFERENCES `pin_revisions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
INSERT INTO `pins` (`id`, `created_at`, `latitude`, `longitude`, `map_id`, `name`, `status`, `updated_at`, `user_id`) SELECT `id`, `created_at`, `latitude`, `longitude`, `map_id`, `name`, `status`, `updated_at`, `user_id` FROM `__saved_pins`;--> statement-breakpoint
INSERT INTO `pin_revisions` SELECT * FROM `__saved_pin_revisions`;--> statement-breakpoint
INSERT INTO `pin_revision_property_options` SELECT * FROM `__saved_pin_revision_property_options`;--> statement-breakpoint
UPDATE `pins` SET `current_revision_id` = `saved`.`current_revision_id` FROM `__saved_pins` AS `saved` WHERE `saved`.`id` = `pins`.`id` AND `saved`.`current_revision_id` IS NOT NULL;--> statement-breakpoint
INSERT INTO `notes` (`id`, `body`, `created_at`, `pin_id`, `status`, `updated_at`, `user_id`) SELECT `id`, `body`, `created_at`, `pin_id`, `status`, `updated_at`, `user_id` FROM `__saved_notes`;--> statement-breakpoint
INSERT INTO `note_revisions` SELECT * FROM `__saved_note_revisions`;--> statement-breakpoint
INSERT INTO `note_revision_images` SELECT * FROM `__saved_note_revision_images`;--> statement-breakpoint
UPDATE `notes` SET `current_revision_id` = `saved`.`current_revision_id` FROM `__saved_notes` AS `saved` WHERE `saved`.`id` = `notes`.`id` AND `saved`.`current_revision_id` IS NOT NULL;--> statement-breakpoint
INSERT INTO `journey_checkins` SELECT * FROM `__saved_journey_checkins`;--> statement-breakpoint
INSERT INTO `journey_checkin_images` SELECT * FROM `__saved_journey_checkin_images`;--> statement-breakpoint
DROP TRIGGER `journey_checkin_deletions_not_while_deleted`;--> statement-breakpoint
INSERT INTO `journey_checkin_deletions` SELECT * FROM `__saved_journey_checkin_deletions`;--> statement-breakpoint
INSERT INTO `journey_checkin_restorations` SELECT * FROM `__saved_journey_checkin_restorations`;--> statement-breakpoint
CREATE TRIGGER `journey_checkin_deletions_not_while_deleted` BEFORE INSERT ON `journey_checkin_deletions`
WHEN EXISTS (
  SELECT 1 FROM `journey_checkin_deletions`
  WHERE `journey_checkin_deletions`.`journey_checkin_id` = new.`journey_checkin_id`
    AND NOT EXISTS (
      SELECT 1 FROM `journey_checkin_restorations`
      WHERE `journey_checkin_restorations`.`journey_checkin_deletion_id` = `journey_checkin_deletions`.`id`
    )
)
BEGIN
  SELECT RAISE(ABORT, 'journey_checkin_deletions: already deleted');
END;--> statement-breakpoint
INSERT INTO `milestones` SELECT * FROM `__saved_milestones`;--> statement-breakpoint
DROP TRIGGER `milestone_deletions_not_while_deleted`;--> statement-breakpoint
INSERT INTO `milestone_deletions` SELECT * FROM `__saved_milestone_deletions`;--> statement-breakpoint
INSERT INTO `milestone_restorations` SELECT * FROM `__saved_milestone_restorations`;--> statement-breakpoint
CREATE TRIGGER `milestone_deletions_not_while_deleted` BEFORE INSERT ON `milestone_deletions`
WHEN EXISTS (
  SELECT 1 FROM `milestone_deletions`
  WHERE `milestone_deletions`.`milestone_id` = new.`milestone_id`
    AND NOT EXISTS (
      SELECT 1 FROM `milestone_restorations`
      WHERE `milestone_restorations`.`milestone_deletion_id` = `milestone_deletions`.`id`
    )
)
BEGIN
  SELECT RAISE(ABORT, 'milestone_deletions: already deleted');
END;--> statement-breakpoint
CREATE INDEX `index_pins_on_created_at` ON `pins` (`created_at`);--> statement-breakpoint
CREATE INDEX `index_pins_on_current_revision_id` ON `pins` (`current_revision_id`);--> statement-breakpoint
CREATE INDEX `index_pins_on_map_id` ON `pins` (`map_id`);--> statement-breakpoint
CREATE INDEX `index_pins_on_status_and_created_at` ON `pins` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `index_pins_on_user_id` ON `pins` (`user_id`);--> statement-breakpoint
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
DELETE FROM `sqlite_sequence` WHERE `name` IN (SELECT `name` FROM `__saved_sequences`);--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT `name`, `seq` FROM `__saved_sequences`;--> statement-breakpoint
DROP TABLE `__saved_sequences`;--> statement-breakpoint
DROP TABLE `__saved_pins`;--> statement-breakpoint
DROP TABLE `__saved_milestone_restorations`;--> statement-breakpoint
DROP TABLE `__saved_milestone_deletions`;--> statement-breakpoint
DROP TABLE `__saved_milestones`;--> statement-breakpoint
DROP TABLE `__saved_journey_checkin_restorations`;--> statement-breakpoint
DROP TABLE `__saved_journey_checkin_deletions`;--> statement-breakpoint
DROP TABLE `__saved_journey_checkin_images`;--> statement-breakpoint
DROP TABLE `__saved_journey_checkins`;--> statement-breakpoint
DROP TABLE `__saved_note_revision_images`;--> statement-breakpoint
DROP TABLE `__saved_note_revisions`;--> statement-breakpoint
DROP TABLE `__saved_notes`;--> statement-breakpoint
DROP TABLE `__saved_pin_revision_property_options`;--> statement-breakpoint
DROP TABLE `__saved_pin_revisions`;
