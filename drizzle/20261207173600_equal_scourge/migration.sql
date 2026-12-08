CREATE TABLE `books` (
	`id` int AUTO_INCREMENT PRIMARY KEY,
	`external_id` int NOT NULL,
	`title` varchar(500) NOT NULL,
	`authors` json,
	`cover_url` text,
	`metadata` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `external_id_unique` UNIQUE INDEX(`external_id`)
);
--> statement-breakpoint
CREATE TABLE `outbox_events` (
	`id` varchar(36) PRIMARY KEY,
	`aggregate_id` varchar(36) NOT NULL,
	`event_type` varchar(100) NOT NULL,
	`status` varchar(20) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`next_attempt_at` timestamp,
	`locked_until` timestamp,
	`published_at` timestamp,
	`last_error` text,
	`created_at` timestamp NOT NULL DEFAULT (now())
);
--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` varchar(36) PRIMARY KEY,
	`book_id` int,
	`external_book_id` int NOT NULL,
	`review` text NOT NULL,
	`score` int NOT NULL,
	`status` varchar(20) NOT NULL,
	`error_code` varchar(100),
	`error_message` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now())
);
--> statement-breakpoint
CREATE INDEX `reviews_status_idx` ON `reviews` (`status`);