CREATE TABLE `sla_policy` (
	`id` integer PRIMARY KEY NOT NULL,
	`workspace_id` integer NOT NULL,
	`name` text(256) NOT NULL,
	`type` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`target` integer NOT NULL,
	`configuration` text NOT NULL,
	`created_by` integer,
	`updated_by` integer,
	`created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	`updated_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sla_policy_workspace_id_idx` ON `sla_policy` (`workspace_id`);--> statement-breakpoint
ALTER TABLE `page` ADD `sla_policy_id` integer REFERENCES sla_policy(id);--> statement-breakpoint
ALTER TABLE `monitor` ADD `sla_policy_id` integer REFERENCES sla_policy(id);