CREATE TABLE `escalation_path` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` integer NOT NULL,
	`name` text(256) NOT NULL,
	`description` text,
	`enabled` integer DEFAULT true NOT NULL,
	`definition` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_by` integer,
	`updated_by` integer,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `escalation_path_workspace_id_idx` ON `escalation_path` (`workspace_id`) WHERE "escalation_path"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `escalation_run` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` integer NOT NULL,
	`path_id` integer NOT NULL,
	`alert_id` integer,
	`path_version` integer NOT NULL,
	`definition_snapshot` text NOT NULL,
	`idempotency_key` text,
	`title` text(512) NOT NULL,
	`summary` text,
	`severity` text(64) NOT NULL,
	`trigger_payload` text NOT NULL,
	`live_attributes` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`state` text NOT NULL,
	`step_seq` integer DEFAULT 0 NOT NULL,
	`next_step_at` integer,
	`acknowledged_at` integer,
	`resolved_at` integer,
	`canceled_at` integer,
	`completed_at` integer,
	`acknowledged_by` integer,
	`resolved_by` integer,
	`canceled_by` integer,
	`last_error` text,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`path_id`) REFERENCES `escalation_path`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`alert_id`) REFERENCES `alert`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`acknowledged_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`canceled_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `escalation_run_workspace_idempotency_idx` ON `escalation_run` (`workspace_id`,`idempotency_key`) WHERE "escalation_run"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `escalation_run_workspace_status_idx` ON `escalation_run` (`workspace_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `escalation_run_path_id_idx` ON `escalation_run` (`path_id`);--> statement-breakpoint
CREATE INDEX `escalation_run_workspace_alert_id_idx` ON `escalation_run` (`workspace_id`,`alert_id`);--> statement-breakpoint
CREATE TABLE `escalation_run_event` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`workspace_id` integer NOT NULL,
	`step_seq` integer,
	`node_id` text,
	`type` text NOT NULL,
	`summary` text NOT NULL,
	`metadata` text,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `escalation_run`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `escalation_run_event_run_id_id_idx` ON `escalation_run_event` (`run_id`,`id`);
--> statement-breakpoint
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
CREATE INDEX `oncall_device_grant_id_idx` ON `oncall_device` (`grant_id`);