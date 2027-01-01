CREATE TABLE `draft` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` integer NOT NULL,
	`verb` text NOT NULL,
	`scope_group` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`input` text NOT NULL,
	`subject_type` text,
	`subject_id` integer,
	`subject_fingerprint` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`drafted_by` text NOT NULL,
	`created_by` integer,
	`updated_by` integer,
	`published_by` integer,
	`published_at` integer,
	`expires_at` integer NOT NULL,
	`result_type` text,
	`result_id` integer,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`published_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `draft_workspace_status_idx` ON `draft` (`workspace_id`,`status`);--> statement-breakpoint
CREATE INDEX `draft_subject_idx` ON `draft` (`workspace_id`,`subject_type`,`subject_id`);--> statement-breakpoint
CREATE INDEX `draft_status_expires_idx` ON `draft` (`status`,`expires_at`);