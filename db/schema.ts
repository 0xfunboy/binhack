import {integer,sqliteTable,text} from 'drizzle-orm/sqlite-core';

/** Public chain observations only. No visitor identifiers, wallets, or secrets. */
export const liveMonitorState=sqliteTable('live_monitor_state',{
  id:text('id').primaryKey(),
  stateJson:text('state_json').notNull(),
  observedAt:integer('observed_at').notNull(),
  revision:integer('revision').notNull().default(0),
});

/** Last completed public snapshots, retained separately from canonical tracing cursors. */
export const lastGoodObservations=sqliteTable('last_good_observations',{
  id:text('id').primaryKey(),
  payloadJson:text('payload_json').notNull(),
  updatedAt:integer('updated_at').notNull(),
  revision:integer('revision').notNull().default(0),
});
