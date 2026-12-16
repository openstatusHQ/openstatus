CREATE TABLE `workspace_downgrade_grace` (
	`workspace_id` integer PRIMARY KEY NOT NULL,
	`trim_at` integer NOT NULL,
	`config` text NOT NULL,
	`created_at` integer DEFAULT (strftime('%s', 'now')),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
