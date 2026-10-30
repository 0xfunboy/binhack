CREATE TABLE `live_monitor_state` (
	`id` text PRIMARY KEY NOT NULL,
	`state_json` text NOT NULL,
	`observed_at` integer NOT NULL
);
