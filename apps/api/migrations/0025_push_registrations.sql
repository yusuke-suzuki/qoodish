CREATE TABLE `push_registrations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`fid` text NOT NULL,
	`updated_at` text NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_push_registrations_on_fid` ON `push_registrations` (`fid`);--> statement-breakpoint
CREATE INDEX `index_push_registrations_on_user_id` ON `push_registrations` (`user_id`);