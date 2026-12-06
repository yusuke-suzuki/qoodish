CREATE TABLE `post_revision_images` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`image_id` integer NOT NULL,
	`post_revision_id` integer NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`image_id`) REFERENCES `images`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`post_revision_id`) REFERENCES `post_revisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_post_revision_images_on_post_revision_id_and_image_id` ON `post_revision_images` (`post_revision_id`,`image_id`);--> statement-breakpoint
CREATE INDEX `index_post_revision_images_on_image_id` ON `post_revision_images` (`image_id`);--> statement-breakpoint
CREATE TABLE `post_revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	`post_id` integer NOT NULL,
	`status` text DEFAULT 'published' NOT NULL,
	`updated_at` text NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `index_post_revisions_on_post_id_and_id` ON `post_revisions` (`post_id`,`id`);--> statement-breakpoint
CREATE INDEX `index_post_revisions_on_user_id` ON `post_revisions` (`user_id`);--> statement-breakpoint
CREATE TABLE `posts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	`current_revision_id` integer,
	`pin_id` integer NOT NULL,
	`status` text DEFAULT 'published' NOT NULL,
	`updated_at` text NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`current_revision_id`) REFERENCES `post_revisions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`pin_id`) REFERENCES `pins`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_posts_on_pin_id_and_user_id_published` ON `posts` (`pin_id`,`user_id`) WHERE status = 'published';--> statement-breakpoint
CREATE INDEX `index_posts_on_current_revision_id` ON `posts` (`current_revision_id`);--> statement-breakpoint
CREATE INDEX `index_posts_on_pin_id` ON `posts` (`pin_id`);--> statement-breakpoint
CREATE INDEX `index_posts_on_user_id_and_created_at` ON `posts` (`user_id`,`created_at`);