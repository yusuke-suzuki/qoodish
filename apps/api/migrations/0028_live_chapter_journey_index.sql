DROP INDEX `index_chapters_on_journey_id`;--> statement-breakpoint
CREATE UNIQUE INDEX `index_chapters_on_journey_id` ON `chapters` (`journey_id`) WHERE "chapters"."status" != 'deleted';