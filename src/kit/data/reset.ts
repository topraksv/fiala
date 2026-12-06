/**
 * Resetting the data: the person chooses parts, and each goes whole with what
 * hangs from it. Everything leaves as a tombstone, so the account's other
 * devices follow; settings stay, since a reset keeps the account, but for one
 * a part names.
 *
 * The parts, whose rows are another's to keep, and which parts this person
 * cannot reset at all are the app's (`reset-parts.ts`). The registry and the
 * held parts are parameters, so the mechanism is proven over parts no feature has.
 */

import { getSqliteAsync } from "../db/client";
import { fromDbShape, nowIso, writeRows, type RowSnapshot, type RowWrite } from "../db/mutations";
import type { SyncedTableName } from "../../parts/schema";
import { heldScopes, notTheirs, RESET_PARTS, tombstoneOf } from "../../parts/reset-parts";

/** Each part's tables and which of their rows, as a SQL condition. */
export type ResetParts = Readonly<Record<string, readonly (readonly [SyncedTableName, string])[]>>;

/** The parts this person cannot reset, being another's to keep. */
export type HeldScopes = (me: string) => Promise<readonly string[]>;

/** Every live row the parts take, once each. */
async function chosenRows(scopes: readonly string[], me: string, parts: ResetParts, holds: HeldScopes): Promise<Map<string, readonly [SyncedTableName, RowSnapshot]>> {
  const sqlite = await getSqliteAsync();
  const rows = new Map<string, readonly [SyncedTableName, RowSnapshot]>();
  const held = await holds(me);
  for (const [table, which] of scopes.filter((scope) => !held.includes(scope)).flatMap((scope) => parts[scope] ?? [])) {
    const own = notTheirs(table);
    for (const row of await sqlite.getAllAsync<RowSnapshot>(`SELECT * FROM ${table} WHERE deleted_at IS NULL AND (${which})${own}`, own ? [me] : [])) {
      rows.set(`${table}:${String(row.id)}`, [table, row]);
    }
  }
  return rows;
}

/** How many records the parts would take, shown before anything goes. */
export async function countDataReset(scopes: readonly string[], me: string, parts: ResetParts = RESET_PARTS, holds: HeldScopes = heldScopes): Promise<number> {
  return (await chosenRows(scopes, me, parts, holds)).size;
}

/** Take them, in one transaction, and say how many went. */
export async function resetData(scopes: readonly string[], me: string, parts: ResetParts = RESET_PARTS, holds: HeldScopes = heldScopes): Promise<number> {
  let taken = 0;
  await writeRows(async () => {
    const deletedAt = nowIso();
    // The write layer keeps a table's own columns and drops the rest.
    const writes: RowWrite[] = [...(await chosenRows(scopes, me, parts, holds)).values()].map(([table, row]) => ({
      table,
      row: { ...fromDbShape(table, row), ...tombstoneOf(deletedAt) },
    }));
    taken = writes.length;
    return writes;
  });
  return taken;
}
