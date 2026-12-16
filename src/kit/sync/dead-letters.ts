/**
 * What sync set aside, for the screen that shows it: each is a
 * clue that a row stays on this device alone, never the row itself.
 */

import { asc } from "drizzle-orm";
import { getDb, getSqliteAsync } from "../db/client";
import { findRow, fromDbShape, writeRows } from "../db/mutations";
import { FILE_TABLES, SYNCED_TABLES, syncDeadLetters, type SyncedTableName } from "../../parts/schema";
import { OWNER_COLUMN } from "../../parts/write-parts";
import { giveUp, offerAgain, type FileTable } from "./photos";
import { toServerRow } from "./rows";

export type DeadLetter = Pick<typeof syncDeadLetters.$inferSelect, "id" | "tableName" | "rowId" | "reason" | "quarantinedAt"> & {
  /** The row as the person would know it — a name, a setting's key, or a link — when it has one. */
  subject: string | null;
};

function subjectOf(payload: string): string | null {
  try {
    const row = JSON.parse(payload) as Record<string, unknown>;
    const subject = row.name ?? row.key ?? row.url;
    return typeof subject === "string" ? subject : null;
  } catch {
    return null;
  }
}

export async function readDeadLetters(): Promise<DeadLetter[]> {
  const { id, tableName, rowId, reason, quarantinedAt, payload } = syncDeadLetters;
  const letters = await getDb().select({ id, tableName, rowId, reason, quarantinedAt, payload }).from(syncDeadLetters).orderBy(asc(id));
  return letters.map(({ payload, ...letter }) => ({ ...letter, subject: subjectOf(payload) }));
}

/** What a retry did; `unsupported` names a table this version does not sync, `unrepairable` a row the push would set aside again. */
export type DeadLetterRetry = "requeued" | "missing" | "unsupported" | "unrepairable";

export interface RetryOptions {
  /** The account retrying: with it, a row the push would refuse is not queued, nor one `OWNER_COLUMN` gives another owner. */
  readonly owner?: string;
  /** The app's one repair of the row before the check, such as cutting a note to its limit. */
  readonly repair?: (table: SyncedTableName, row: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

/**
 * Queue the row as it is on the device now — not the payload that was set
 * aside, which is kept only to say what was refused — and forget the clue. A
 * row the device no longer holds keeps its clue: it is the only trace left.
 */
export async function retryDeadLetter(id: number, { owner, repair }: RetryOptions = {}): Promise<DeadLetterRetry> {
  const letter = await letterOf(id);
  if (!letter) return "missing";
  if (isFileTable(letter.table_name)) {
    if (!(await offerAgain(letter.table_name, letter.row_id))) return "missing";
    await forget(id);
    return "requeued";
  }
  if (!Object.hasOwn(SYNCED_TABLES, letter.table_name)) return "unsupported";
  const table = letter.table_name as SyncedTableName;
  const found = await findRow(table, letter.row_id);
  if (!found || (owner !== undefined && OWNER_COLUMN && found[OWNER_COLUMN] !== owner)) return "missing";
  const current = repair ? await repair(table, { ...found }) : found;
  if (owner !== undefined && toServerRow(table, current, owner) === null) return "unrepairable";
  await writeRows([{ table, row: fromDbShape(table, current) }]);
  await dismissDeadLetter(id);
  return "requeued";
}

/** Forget the clue, saying whether there was one; the row it names stays on the device as it is, and a file is never offered again. */
export async function dismissDeadLetter(id: number): Promise<boolean> {
  const letter = await letterOf(id);
  if (!letter) return false;
  if (isFileTable(letter.table_name)) await giveUp(letter.table_name, letter.row_id);
  await forget(id);
  return true;
}

const letterOf = async (id: number) =>
  (await getSqliteAsync()).getFirstAsync<{ table_name: string; row_id: string }>("SELECT table_name, row_id FROM sync_dead_letters WHERE id = ?", [id]);

const forget = async (id: number) => (await getSqliteAsync()).runAsync("DELETE FROM sync_dead_letters WHERE id = ?", [id]);

const isFileTable = (table: string): table is FileTable => (FILE_TABLES as readonly string[]).includes(table);
