/**
 * What the sync engine's core asks of Fiala (`src/kit/sync/engine.ts`): the
 * table a membership opens and the column its rows name it by, and what a
 * pulled page leaves for the engine to settle.
 */

import type { LocalDatabase } from "../kit/sync/engine";

import { nowIso } from "../kit/db/mutations";
import type { SyncedTableName } from "./schema";

export const CONTAINER = { table: "cabinets", column: "cabinet_id" } as const;

/** The `sync_state` prefix of a pulled dose whose answer is still to settle. */
export const SETTLE = "settle:";

/**
 * A pulled dose answer is marked in the page's own transaction, so a sync cut
 * short before the settling still settles it next time (`settlePulledDoses`).
 */
export async function pulledRows(sqlite: LocalDatabase, table: SyncedTableName, taken: readonly Record<string, unknown>[]): Promise<void> {
  if (table !== "dose_logs") return;
  for (const row of taken) {
    await sqlite.runAsync("INSERT OR IGNORE INTO sync_state (table_name, last_pulled_at) VALUES (?, ?)", [`${SETTLE}${String(row.id)}`, nowIso()]);
  }
}
