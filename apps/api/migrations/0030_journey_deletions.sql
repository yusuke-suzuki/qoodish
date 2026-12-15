CREATE TABLE `journey_deletions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`journey_id` integer NOT NULL,
	FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `index_journey_deletions_on_journey_id` ON `journey_deletions` (`journey_id`);--> statement-breakpoint
CREATE TABLE `journey_restorations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`journey_deletion_id` integer NOT NULL,
	FOREIGN KEY (`journey_deletion_id`) REFERENCES `journey_deletions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_journey_restorations_on_journey_deletion_id` ON `journey_restorations` (`journey_deletion_id`);--> statement-breakpoint
CREATE TABLE `milestone_deletions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`milestone_id` integer NOT NULL,
	FOREIGN KEY (`milestone_id`) REFERENCES `milestones`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `index_milestone_deletions_on_milestone_id` ON `milestone_deletions` (`milestone_id`);--> statement-breakpoint
CREATE TABLE `milestone_restorations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`milestone_deletion_id` integer NOT NULL,
	FOREIGN KEY (`milestone_deletion_id`) REFERENCES `milestone_deletions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_milestone_restorations_on_milestone_deletion_id` ON `milestone_restorations` (`milestone_deletion_id`);