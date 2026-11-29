ALTER TABLE `send_targets` ADD `guild_search` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `send_targets` ADD `channel_search` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE send_targets SET guild_search = fold(guild_name), channel_search = fold(channel_name);
