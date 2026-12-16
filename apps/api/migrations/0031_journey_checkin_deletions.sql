CREATE TABLE `journey_checkin_deletions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`journey_checkin_id` integer NOT NULL,
	FOREIGN KEY (`journey_checkin_id`) REFERENCES `journey_checkins`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `index_journey_checkin_deletions_on_journey_checkin_id` ON `journey_checkin_deletions` (`journey_checkin_id`);--> statement-breakpoint
CREATE TABLE `journey_checkin_restorations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`journey_checkin_deletion_id` integer NOT NULL,
	FOREIGN KEY (`journey_checkin_deletion_id`) REFERENCES `journey_checkin_deletions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_journey_checkin_restorations_on_journey_checkin_deletion_id` ON `journey_checkin_restorations` (`journey_checkin_deletion_id`);