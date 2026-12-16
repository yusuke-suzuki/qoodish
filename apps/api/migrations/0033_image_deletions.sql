CREATE TABLE `image_deletions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`image_id` integer NOT NULL,
	`url` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_image_deletions_on_image_id` ON `image_deletions` (`image_id`);