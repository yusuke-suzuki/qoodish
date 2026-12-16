ALTER TABLE `user_revisions` ADD `image_id` integer REFERENCES images(id);--> statement-breakpoint
CREATE INDEX `index_user_revisions_on_image_id` ON `user_revisions` (`image_id`);