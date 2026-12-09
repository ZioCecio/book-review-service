ALTER TABLE `books` MODIFY COLUMN `external_id` varchar(20) NOT NULL;--> statement-breakpoint
ALTER TABLE `reviews` MODIFY COLUMN `external_book_id` varchar(20) NOT NULL;--> statement-breakpoint
ALTER TABLE `books` ADD `cover_id` int;