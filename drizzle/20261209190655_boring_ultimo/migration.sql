ALTER TABLE `books` MODIFY COLUMN `id` varchar(36) NOT NULL;--> statement-breakpoint
ALTER TABLE `reviews` MODIFY COLUMN `book_id` varchar(36);