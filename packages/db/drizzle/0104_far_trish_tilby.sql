ALTER TABLE `page` ADD `sender_domain` text(256);--> statement-breakpoint
ALTER TABLE `page` ADD `sender_domain_resend_id` text;--> statement-breakpoint
ALTER TABLE `page` ADD `sender_domain_status` text;