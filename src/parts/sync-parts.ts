/**
 * What the sync engine's core asks of Fiala (`src/kit/sync/engine.ts`): the
 * table a membership opens and the column its rows name it by, and what a
 * pulled page leaves for the engine to settle.
 */

// Types only: `src/kit/sync/rows.ts` reads `RULES`, and a value import would load the database wherever rows does.
import type { LocalDatabase } from "../kit/sync/engine";
import type { SyncRules } from "../kit/sync/merge-policy";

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
    await sqlite.runAsync("INSERT OR IGNORE INTO sync_state (table_name, last_pulled_at) VALUES (?, ?)", [`${SETTLE}${String(row.id)}`, new Date().toISOString()]);
  }
}

/** Nothing beyond the schema: every value check is the server's, and every column is stored as the server holds it. */
export const RULES: SyncRules = {};
