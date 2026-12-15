CREATE TABLE `outbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`dedup_key` text NOT NULL,
	`ordering_key` text,
	`subject_key` text NOT NULL,
	`workspace_id` integer,
	`payload` text NOT NULL,
	`delivery_status` text DEFAULT 'pending' NOT NULL,
	`outcome` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`deadline_at` integer NOT NULL,
	`locked_by` text,
	`locked_until` integer,
	`settled_at` integer,
	`last_error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_dedup_key_idx` ON `outbox` (`dedup_key`);--> statement-breakpoint
CREATE INDEX `outbox_retention_idx` ON `outbox` (`kind`,`settled_at`) WHERE "outbox"."delivery_status" = 'settled';--> statement-breakpoint
CREATE INDEX `outbox_claim_idx` ON `outbox` (`kind`,`next_attempt_at`) WHERE "outbox"."delivery_status" = 'pending';--> statement-breakpoint
CREATE INDEX `outbox_ordering_idx` ON `outbox` (`ordering_key`) WHERE "outbox"."delivery_status" = 'pending';--> statement-breakpoint
CREATE INDEX `outbox_subject_idx` ON `outbox` (`subject_key`);--> statement-breakpoint
CREATE TABLE `outbox_dead_letter` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`outbox_id` integer NOT NULL,
	`kind` text NOT NULL,
	`dedup_key` text NOT NULL,
	`ordering_key` text,
	`subject_key` text NOT NULL,
	`workspace_id` integer,
	`payload` text NOT NULL,
	`attempts` integer NOT NULL,
	`final_error` text,
	`died_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_dead_letter_outbox_id_idx` ON `outbox_dead_letter` (`outbox_id`);--> statement-breakpoint
CREATE INDEX `outbox_dead_letter_dedup_key_idx` ON `outbox_dead_letter` (`dedup_key`);--> statement-breakpoint
CREATE INDEX `outbox_dead_letter_died_at_idx` ON `outbox_dead_letter` (`died_at`);--> statement-breakpoint
CREATE INDEX `outbox_dead_letter_workspace_id_died_at_idx` ON `outbox_dead_letter` (`workspace_id`,`died_at`);--> statement-breakpoint
CREATE INDEX `outbox_dead_letter_subject_idx` ON `outbox_dead_letter` (`subject_key`);--> statement-breakpoint
CREATE TABLE `outbox_summary` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`subject_key` text NOT NULL,
	`kind` text NOT NULL,
	`workspace_id` integer,
	`delivered` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`canceled` integer DEFAULT 0 NOT NULL,
	`failed` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_summary_subject_kind_idx` ON `outbox_summary` (`subject_key`,`kind`);