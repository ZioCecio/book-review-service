ALTER TABLE `outbox_events` RENAME COLUMN `aggregate_id` TO `review_id`;--> statement-breakpoint
ALTER TABLE `outbox_events` ADD `payload` json NOT NULL;