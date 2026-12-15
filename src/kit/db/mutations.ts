/**
 * The write layer. Every write goes through
 * `writeRows`, which in one transaction upserts the row and queues its outbox
 * event, so the screen never waits on the network and sync never misses a
 * write. Deletes are tombstones, which is also what undo restores from.
 *
 * Rows carry no `user_id`: a device holds one account's rows, and the push
 * stamps the person on each (`docs/ARCHITECTURE.md`). What the app adds to a
 * row as it is written, and what it keeps of a tombstone, are its own
 * (`write-parts.ts`).
 */

import { getTableColumns } from "drizzle-orm";
import type { SQLiteBindValue } from "expo-sqlite";
import { getSqliteAsync, withTransaction } from "./client";
import { SYNCED_TABLES, type SyncedTableName } from "../../parts/schema";
import { asStored, ASKS_THE_PERSON, LOCAL_TABLES, OWNER_COLUMN, SERVER_STAMPED, shapeWrite, unmade } from "../../parts/write-parts";

export interface RowWrite {
  table: SyncedTableName;
  /** The whole row in Drizzle's camelCase shape, id included. */
  row: Record<string, unknown>;
}

/** A row as SQLite stores it, snake_case, taken before a delete so undo can restore it. */
export type RowSnapshot = Record<string, unknown>;

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * camelCase write → snake_case stored row, every column named: the upsert
 * updates only what a write supplies, so a column left out would keep what a
 * revived row held before its delete — a row written again would come back
 * with its old note. Left out, a column takes its default.
 */
function toDbShape(table: SyncedTableName, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(getTableColumns(SYNCED_TABLES[table]))) {
    const value = key in row ? row[key] : column.default;
    out[column.name] = value == null ? null : column.mapToDriverValue(value);
  }
  return out;
}

/** snake_case stored row → camelCase write shape. */
export function fromDbShape(table: SyncedTableName, dbRow: object): Record<string, unknown> {
  // `object`, because a typed SELECT result is an interface and TypeScript
  // will not pass one as an index signature; the one narrowing lives here.
  const source = dbRow as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(getTableColumns(SYNCED_TABLES[table]))) {
    // Drizzle's own mapping, so a boolean stored as 1 is the `true` an edit compares it with.
    if (column.name in source) out[key] = source[column.name] == null ? null : column.mapFromDriverValue(source[column.name]);
  }
  return out;
}

/**
 * A delete moves the generation on by exactly one; an edit or an undo keeps
 * the highest generation already seen. Kept here because it decides what a
 * write stores, and this layer may not import sync.
 */
function resolveTombstoneVersion(
  existing: { deletedAt: string | null; tombstoneVersion: number } | null,
  requestedDeletedAt: string | null,
  requestedVersion: number,
): number {
  if (!existing) return requestedDeletedAt ? Math.max(1, requestedVersion) : requestedVersion;
  const version = Math.max(existing.tombstoneVersion, requestedVersion);
  return requestedDeletedAt && existing.deletedAt == null ? version + 1 : version;
}

/** `created_at` is set once: an edit that re-supplied it would reset the row's age. */
const UPSERT_IMMUTABLE_COLUMNS = new Set(["id", "created_at"]);

function upsertSql(table: SyncedTableName, dbRow: Record<string, unknown>): { sql: string; args: SQLiteBindValue[] } {
  const keys = Object.keys(dbRow);
  const updates = keys
    .filter((key) => !UPSERT_IMMUTABLE_COLUMNS.has(key))
    .map((key) => `${key} = excluded.${key}`)
    .join(", ");
  return {
    // A screen held across an account switch would otherwise turn the other
    // account's row under the same id into this one's.
    sql: `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")}) ON CONFLICT(id) DO UPDATE SET ${updates}${OWNER_COLUMN ? ` WHERE ${table}.${OWNER_COLUMN} = excluded.${OWNER_COLUMN}` : ""}`,
    args: keys.map((key) => dbRow[key] as SQLiteBindValue),
  };
}

/** The stored row a write lands on, as SQLite holds it. */
export type ExistingRow = { deleted_at: string | null; tombstone_version: number } & Record<string, unknown>;

let localWriteListener: (() => void) | null = null;

/** Told after every write that queued something; sync sets it, since this layer may not import sync. */
export function onLocalWrite(listener: () => void): void {
  localWriteListener = listener;
}

/** Rows are read a chunk at a time: on the web each read is a round trip to the SQLite worker. */
const READ_CHUNK = 400;

async function storedRows(sqlite: Awaited<ReturnType<typeof getSqliteAsync>>, batch: readonly RowWrite[]): Promise<Map<string, ExistingRow>> {
  const byTable = new Map<SyncedTableName, Set<string>>();
  for (const { table, row } of batch) {
    if (typeof row.id !== "string" || row.id === "") throw new Error(`Write row id is invalid in ${table}`);
    byTable.set(table, (byTable.get(table) ?? new Set()).add(row.id));
  }
  const stored = new Map<string, ExistingRow>();
  for (const [table, set] of byTable) {
    const ids = [...set];
    for (let at = 0; at < ids.length; at += READ_CHUNK) {
      const chunk = ids.slice(at, at + READ_CHUNK);
      const rows = await sqlite.getAllAsync<ExistingRow & { id: string }>(`SELECT * FROM ${table} WHERE id IN (${chunk.map(() => "?").join(", ")})`, chunk);
      for (const row of rows) stored.set(`${table}\u0000${row.id}`, row);
    }
  }
  return stored;
}

/** The row as stored and sent: what the write names, over what this layer and the app stamp. */
function storedWrite(table: SyncedTableName, row: Record<string, unknown>, existing: ExistingRow | null, timestamp: string): Record<string, unknown> {
  const deletedAt = "deletedAt" in row ? ((row.deletedAt as string | null | undefined) ?? null) : (existing?.deleted_at ?? null);
  const requestedVersion = Number.isSafeInteger(row.tombstoneVersion) && Number(row.tombstoneVersion) >= 0
    ? Number(row.tombstoneVersion)
    : 0;
  const shaped = shapeWrite(table, { ...row, deletedAt }, existing);
  return toDbShape(table, {
    ...shaped,
    // Stored locally it never changes; this is what the event carries. A write
    // that names one makes the row afresh on purpose (FAMILY "A row made afresh
    // over a live one keeps the values its write leaves empty"); one naming none is an edit.
    createdAt: shaped.createdAt ?? existing?.created_at ?? timestamp,
    updatedAt: timestamp,
    deletedAt,
    tombstoneVersion: resolveTombstoneVersion(
      existing ? { deletedAt: existing.deleted_at, tombstoneVersion: existing.tombstone_version } : null,
      deletedAt,
      requestedVersion,
    ),
  });
}

/**
 * Upsert each row and queue its outbox event, all in one transaction. A write
 * that depends on what is stored passes a function: it reads inside the same
 * transaction, so no other local write can land between its read and the
 * commit, and it refuses by throwing.
 */
export function writeRows(writes: readonly RowWrite[] | (() => Promise<readonly RowWrite[]>), options: { after?: () => Promise<void> } = {}): Promise<void> {
  return writeRowBatches((async function* () {
    yield typeof writes === "function" ? await writes() : writes;
  })(), options);
}

/**
 * `writeRows` over batches taken one at a time, so a restore never holds a
 * second whole copy of what it writes. `after` checks what was written, inside
 * the transaction: its throw stores nothing.
 */
export async function writeRowBatches(
  batches: Iterable<readonly RowWrite[]> | AsyncIterable<readonly RowWrite[]>,
  { after }: { after?: () => Promise<void> } = {},
): Promise<void> {
  const sqlite = await getSqliteAsync();
  let queued = 0;
  await withTransaction(async () => {
    for await (const batch of batches) {
      const stored = await storedRows(sqlite, batch);
      for (const { table, row } of batch) {
        queued += 1;
        const id = row.id as string;
        const key = `${table}\u0000${id}`;
        const existing = stored.get(key) ?? null;
        const timestamp = nowIso();
        const dbRow = storedWrite(table, row, existing, timestamp);
        const { sql, args } = upsertSql(table, dbRow);
        const { changes } = await sqlite.runAsync(sql, args);
        if (OWNER_COLUMN && changes !== 1) throw new Error(`Write ownership conflict in ${table}`);
        // The same row written twice in one millisecond shares a key; the newer
        // payload replaces the older, or the stale one would be pushed and echoed
        // back over the edit. The table is in the key because the index is global.
        await sqlite.runAsync(
          `INSERT INTO outbox (table_name, row_id, op, payload, idempotency_key, created_at)
           VALUES (?, ?, 'upsert', ?, ?, ?)
           ON CONFLICT(idempotency_key) DO UPDATE SET payload = excluded.payload, created_at = excluded.created_at`,
          [table, id, JSON.stringify(dbRow), `${table}:${id}:${timestamp}`, timestamp],
        );
        // A later write of the same row in this batch lands on this one. Its
        // `created_at` is what was sent, not what SQLite kept, so a later event
        // still carries a row made afresh as fresh.
        stored.set(key, dbRow as ExistingRow);
      }
    }
    await after?.();
  });
  if (queued > 0) localWriteListener?.();
}

/**
 * The write an edit makes: the whole stored row with `patch` over it, or none
 * when every patched column already holds its value. Nothing new is not an
 * edit: stamped as one, it would beat a real change made elsewhere under
 * last-writer-wins. The whole row, never the changed columns alone, because
 * the server may meet this event before it has the row.
 */
export function editRow(table: SyncedTableName, stored: RowSnapshot, patch: Record<string, unknown>): RowWrite[] {
  const row = fromDbShape(table, stored);
  return Object.entries(patch).every(([key, value]) => row[key] === value) ? [] : [{ table, row: { ...row, ...patch } }];
}

/** The row under `id`, live or a tombstone. */
export async function findRow(table: SyncedTableName, id: string): Promise<RowSnapshot | null> {
  const sqlite = await getSqliteAsync();
  return sqlite.getFirstAsync<RowSnapshot>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
}

export async function findLiveRow(table: SyncedTableName, id: string): Promise<RowSnapshot | null> {
  const row = await findRow(table, id);
  return row?.deleted_at == null ? row : null;
}

/** The live row, or a refusal: a stale screen must not revive a row deleted under it. */
export async function readLiveRow(table: SyncedTableName, id: string): Promise<RowSnapshot> {
  const row = await findLiveRow(table, id);
  if (!row) throw new Error(`Cannot edit missing ${table} row`);
  return row;
}

/** What undoing a write needs: each row it wrote, and that row as it was before, or `null` when it made it. */
export interface RowsWritten {
  writes: readonly RowWrite[];
  before: readonly (RowSnapshot | null)[];
}

/** `writeRows`, keeping each row as the transaction found it, for `revertRows`. */
export async function writeUndoable(build: () => Promise<readonly RowWrite[]>): Promise<RowsWritten> {
  let written!: RowsWritten;
  await writeRows(async () => {
    const writes = await build();
    const before: (RowSnapshot | null)[] = [];
    for (const { table, row } of writes) before.push(await findRow(table, String(row.id)));
    written = { writes, before };
    return writes;
  });
  return written;
}

/**
 * Columns the write layer or the server stamps; every other column is what
 * the caller wrote. A column the server stamps comes back in the answer to the
 * push, so a row sent in between still undoes.
 */
const STAMPED = new Set(["createdAt", "updatedAt", "tombstoneVersion", ...SERVER_STAMPED]);

/**
 * Undo a `writeUndoable` write: each row back as it was, and a row it made
 * tombstoned. Refused, whole, when any of them has changed since — a tick, an
 * edit, a sync — because the snapshot would overwrite the newer write. The
 * same row written twice in one write is refused too. `check` runs first, in
 * the same transaction.
 */
export function revertRows({ writes, before }: RowsWritten, check: () => Promise<unknown>): Promise<void> {
  return writeRows(async () => {
    await check();
    const reverts: RowWrite[] = [];
    for (const [at, { table, row }] of writes.entries()) {
      const stored = await findRow(table, String(row.id));
      const current = stored && fromDbShape(table, stored);
      // What was written is what is stored of it: a tombstone scrubbed, say.
      const written = asStored(table, { ...row, deletedAt: "deletedAt" in row ? row.deletedAt : current?.deletedAt });
      if (!current || !Object.entries(written).every(([key, value]) => STAMPED.has(key) || current[key] === value)) {
        throw new Error(`Cannot undo: the ${table} row has changed since`);
      }
      const was = before[at];
      reverts.push({ table, row: was ? fromDbShape(table, was) : { ...unmade(table, current), deletedAt: nowIso() } });
    }
    return reverts;
  });
}

/**
 * Tombstone rows in one write, for `revertRows` to take back whole; `null`
 * when every one was already gone. Each is read inside the transaction: read
 * before it, a write that landed in between would be reverted by this one.
 * What is gone is skipped rather than refused, since a selection outlives
 * the rows a sync takes from under it; an id named twice is written once,
 * because `revertRows` refuses the same row twice. The undo is refused once
 * any tombstone has changed, as any undo is, so it cannot overwrite a row
 * that came back another way.
 */
export async function deleteRows(table: SyncedTableName, ids: readonly string[]): Promise<RowsWritten | null> {
  const written = await writeUndoable(async () => {
    const deletedAt = nowIso();
    const writes: RowWrite[] = [];
    for (const id of new Set(ids)) {
      const live = await findLiveRow(table, id);
      if (live) writes.push({ table, row: { ...fromDbShape(table, live), deletedAt } });
    }
    return writes;
  });
  return written.writes.length > 0 ? written : null;
}

/** Take back a write that needs nothing else to be true. */
export function undoRows(written: RowsWritten): Promise<void> {
  return revertRows(written, async () => {});
}

/**
 * Writes the server does not hold: queued, or set aside after it refused them.
 * A row set aside has left the outbox and reached nobody, so a sign-out that
 * counted the outbox alone wiped it unasked.
 */
export async function pendingOutboxCount(): Promise<number> {
  const sqlite = await getSqliteAsync();
  return (await sqlite.getFirstAsync<{ n: number }>(`SELECT (SELECT COUNT(*) FROM outbox) + (SELECT COUNT(*) FROM sync_dead_letters WHERE ${ASKS_THE_PERSON}) AS n`))!.n;
}

/**
 * Every row this device holds, for a sign-out, a deleted account or another
 * account signing in. One transaction, so a failure leaves the
 * workspace whole and its account still signed in.
 */
export async function resetLocalWorkspace(): Promise<void> {
  const sqlite = await getSqliteAsync();
  // One script rather than a statement per table: on the web every call is a
  // round trip to the SQLite worker, and a sign-out waited on each of them.
  const tables = [...Object.keys(SYNCED_TABLES), ...LOCAL_TABLES, "outbox", "sync_dead_letters", "sync_state"];
  await withTransaction(() => sqlite.execAsync(tables.map((table) => `DELETE FROM ${table};`).join("\n")));
}
