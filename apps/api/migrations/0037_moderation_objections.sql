CREATE TABLE `moderation_objections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`decision_id` integer NOT NULL,
	`details` text NOT NULL,
	`staff_member_id` integer NOT NULL,
	FOREIGN KEY (`decision_id`) REFERENCES `moderation_decisions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`staff_member_id`) REFERENCES `staff_members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_moderation_objections_on_decision_id` ON `moderation_objections` (`decision_id`);--> statement-breakpoint
CREATE INDEX `index_moderation_objections_on_staff_member_id` ON `moderation_objections` (`staff_member_id`);