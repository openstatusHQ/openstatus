CREATE TABLE `oncall_device` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`grant_id` integer NOT NULL,
	`installation_id` text NOT NULL,
	`expo_push_token` text,
	`token_invalidated_at` integer,
	`device_configuration` text,
	`test_nonce` text,
	`test_sent_at` integer,
	`test_acked_at` integer,
	`last_reported_at` integer,
	`last_delivered_at` integer,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`grant_id`) REFERENCES `oauth_grant`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oncall_device_installation_id_idx` ON `oncall_device` (`installation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `oncall_device_expo_push_token_idx` ON `oncall_device` (`expo_push_token`) WHERE "oncall_device"."expo_push_token" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `oncall_device_workspace_id_user_id_idx` ON `oncall_device` (`workspace_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `oncall_device_grant_id_idx` ON `oncall_device` (`grant_id`);--> statement-breakpoint
ALTER TABLE `oauth_authorization_code` ADD `resource` text;--> statement-breakpoint
ALTER TABLE `oauth_grant` ADD `resource` text;