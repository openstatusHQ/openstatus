CREATE TABLE `alert` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	`dedup_key` text NOT NULL,
	`status` text DEFAULT 'firing' NOT NULL,
	`severity` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`source_url` text,
	`labels` text,
	`event_count` integer DEFAULT 1 NOT NULL,
	`first_seen_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`last_seen_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`resolved_at` integer,
	`expired` integer DEFAULT false NOT NULL,
	`first_event_id` integer,
	`last_event_id` integer,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `alert_source`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`first_event_id`) REFERENCES `alert_event`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`last_event_id`) REFERENCES `alert_event`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_source_id_dedup_key_firing_idx` ON `alert` (`source_id`,`dedup_key`) WHERE "alert"."status" = 'firing';--> statement-breakpoint
CREATE INDEX `alert_status_last_seen_at_idx` ON `alert` (`status`,`last_seen_at`);--> statement-breakpoint
CREATE TABLE `alert_event` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	`delivery_id` text,
	`headers` text,
	`body` text,
	`status` text DEFAULT 'accepted' NOT NULL,
	`error` text,
	`result` text,
	`received_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`processed_at` integer,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `alert_source`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_event_source_id_delivery_id_idx` ON `alert_event` (`source_id`,`delivery_id`) WHERE "alert_event"."delivery_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `alert_event_source_id_id_idx` ON `alert_event` (`source_id`,`id`);--> statement-breakpoint
CREATE INDEX `alert_event_received_at_idx` ON `alert_event` (`received_at`);--> statement-breakpoint
CREATE TABLE `alert_source` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`token` text NOT NULL,
	`previous_token` text,
	`previous_token_expires_at` integer,
	`verify` text DEFAULT '{"mode":"token"}' NOT NULL,
	`signing_secret` text,
	`decode` text DEFAULT 'json' NOT NULL,
	`mapping` text,
	`expire_after_minutes` integer,
	`created_by` integer,
	`updated_by` integer,
	`last_received_at` integer,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_source_token_idx` ON `alert_source` (`token`);--> statement-breakpoint
CREATE UNIQUE INDEX `alert_source_previous_token_idx` ON `alert_source` (`previous_token`) WHERE "alert_source"."previous_token" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `alert_source_workspace_id_idx` ON `alert_source` (`workspace_id`);