ALTER TABLE `page` ADD `sender_domain` text(256);--> statement-breakpoint
ALTER TABLE `page` ADD `sender_domain_resend_id` text;--> statement-breakpoint
ALTER TABLE `page` ADD `sender_domain_status` text;--> statement-breakpoint
CREATE INDEX `page_lower_sender_domain_idx` ON `page` (LOWER("sender_domain"));