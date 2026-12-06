/**
 * What every member's local schema holds alike (the app's tables are in
 * `schema.ts`, which re-exports these): the sync columns each synced table
 * starts with, and the tables only the device keeps, for photos, the outbox,
 * what the server refused, and how far each table is pulled.
 */

import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * The sync columns, without a `user_id`: what scopes a row (its list, its
 * cabinet, its person) belongs to each table.
 */
export const syncColumns = {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  deletedAt: text("deleted_at"),
  /** Monotonic delete generation: a device that last saw generation N cannot
   *  revive a row deleted at N+1, whatever its clock says. */
  tombstoneVersion: integer("tombstone_version").notNull().default(0),
};

/**
 * Local only: a photo's bytes, as JPEG data URIs. A row names it by id; the
 * bytes never ride the outbox: they go to Storage, beside the row rather
 * than in it. A photo is never edited — a
 * new one is a new id — so an undo that puts the old id back finds it here.
 */
export const photos = sqliteTable("photos", {
  id: text("id").primaryKey(),
  /** The longest edge at most `PHOTO_EDGE`, for the full view. */
  data: text("data").notNull(),
  /** At most `THUMB_EDGE`, for a row's tile, so a list never decodes the full photo. */
  thumb: text("thumb").notNull(),
  createdAt: text("created_at").notNull(),
  /** When Storage took both sizes, or when they came from it; `null` is still to send. */
  uploadedAt: text("uploaded_at"),
});

/** Local only: every write waiting to be pushed. Never synced itself. */
export const outbox = sqliteTable(
  "outbox",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tableName: text("table_name").notNull(),
    rowId: text("row_id").notNull(),
    op: text("op", { enum: ["upsert"] }).notNull().default("upsert"),
    payload: text("payload").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("idx_outbox_table_id").on(t.tableName, t.id),
    index("idx_outbox_table_row_id_id").on(t.tableName, t.rowId, t.id),
  ],
);

/**
 * Local only: an outbox event the push would not send, or the server would not
 * take. The row itself stays as it is on the device; this is the
 * clue, kept until a retry sends it or the person dismisses it.
 */
export const syncDeadLetters = sqliteTable("sync_dead_letters", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  outboxId: integer("outbox_id").notNull().unique(),
  tableName: text("table_name").notNull(),
  rowId: text("row_id").notNull(),
  payload: text("payload").notNull(),
  reason: text("reason", { enum: ["malformed_payload", "invalid_row", "refused"] }).notNull(),
  quarantinedAt: text("quarantined_at").notNull(),
});

/** Local only: how far each table has been pulled, as `"<updated_at>|<id>"`. */
export const syncState = sqliteTable("sync_state", {
  tableName: text("table_name").primaryKey(),
  lastPulledAt: text("last_pulled_at").notNull(),
});
