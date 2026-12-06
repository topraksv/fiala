/**
 * The sync engine's core, the same in every member: the outbox batch sent
 * whole or row by row, a refused generation sent again at the server's, the
 * session checks and the epoch, and what waited aside sent once more by a new
 * version. Each member's `src/sync/engine.ts` holds its order of tables, its
 * pull and what membership means, and re-exports this.
 */

import { SYNCED_TABLES, type SyncedTableName, UNPULLED } from "../../db/schema";
import { getSqliteAsync, withTransaction } from "../../db/client";
import { SessionEpoch, type SessionEpochToken } from "../session-epoch";
import { classifyRefreshFailure, isNetworkFailure, type RefreshOutcome } from "../status";
import { tr } from "../../i18n/tr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { keyColumns, toLocalRow, toServerRow } from "../rows";
import { classifyOutboxBatch, cursorInstant, formatPullCursor, isAddedAgain, type OutboxEvent, type ParsedOutboxEvent, parsePullCursor, type PullCursor, type RejectedOutboxEvent, remoteWinsLww, shouldApplyServerAck } from "../merge-policy";
import { PHOTO_TABLES, sendPendingPhotos } from "../photos";
import { CONTAINER, pulledRows } from "../sync-parts";
import Constants from "expo-constants";
import { retryDeadLetter } from "../dead-letters";
import { fromDbShape, nowIso, type RowWrite, writeRows } from "../../db/mutations";

export const TABLES = Object.keys(SYNCED_TABLES) as SyncedTableName[];
export const PULL_PAGE = 1000;
export const PUSH_BATCH = 200;
/** Ids bound per statement: five of 200 prepare cheaper than one 1000-placeholder string. */
const ID_CHUNK = 200;
/**
 * How far before its cursor a table's pull starts. `updated_at` is when a
 * transaction began, not when it committed, so a row can become visible after
 * a later one has already moved the cursor past it. Re-reading five seconds
 * costs a few rows the merge takes again unchanged, and a late row is found at
 * its table's next change.
 */
export const PULL_OVERLAP_MS = 5000;

export type LocalDatabase = Awaited<ReturnType<typeof getSqliteAsync>>;

/** The session the client holds is not the account whose rows these are. */
export class SessionMismatchError extends Error {}

export const sessionEpoch = new SessionEpoch();

export const isAuthError = (raw: string) => /jwt|token|401|unauthorized|not authenticated|permission denied/i.test(raw);

export function friendlySyncError(raw: string): string {
  return isNetworkFailure(raw) ? tr.sync.errNetwork : tr.sync.errGeneric;
}

/**
 * What the server will never take as sent: a value out of bounds (class 22),
 * a constraint or a generation it refuses (23), a row the caller may not
 * write. "Permission denied for table" is not here: that is a request with no
 * signed-in role, which a new session fixes.
 */
function isRefusal(error: { code?: string; message: string }): boolean {
  return /^2[23]/.test(error.code ?? "") || (error.code === "42501" && /row-level security/i.test(error.message));
}

/**
 * A delete taken back, or made twice, before any of it was sent leaves the row
 * generations ahead of the server, which takes one step at a time and only the
 * newest event is sent. Nobody else saw those steps, so the row goes again at
 * the generation the server holds, and its answer brings the device back to it.
 * Asked by what the server holds, not by the refusal's words: ahead is the only
 * way the trigger refuses a generation, and a message can be reworded.
 * Without this such rows wait aside for good. Stepping a live row down onto a
 * delete made elsewhere would restore it over that delete.
 */
async function atServerGeneration(
  supabase: SupabaseClient,
  table: SyncedTableName,
  row: Record<string, unknown>,
  token: SessionEpochToken,
): Promise<Record<string, unknown> | null> {
  let query = supabase.from(table).select("tombstone_version, deleted_at");
  for (const column of keyColumns(table)) query = query.eq(column, String(row[column]));
  const { data, error } = await query.limit(1).abortSignal(token.signal);
  if (error) throw new Error(`push ${table}: ${error.message}`);
  const held = (data as { tombstone_version: number; deleted_at: string | null }[] | null)?.[0];
  if (!held || held.tombstone_version >= Number(row.tombstone_version)) return null;
  // A delete this device never saw stands: one generation below, the server
  // answers with what it holds, and the device takes that.
  const behind = held.deleted_at != null && row.deleted_at == null ? 1 : 0;
  return { ...row, tombstone_version: held.tombstone_version - behind };
}

export function* chunks<T>(values: readonly T[]): Generator<T[]> {
  for (let at = 0; at < values.length; at += ID_CHUNK) yield values.slice(at, at + ID_CHUNK);
}

export function assertActive(token: SessionEpochToken): void {
  sessionEpoch.assertCurrent(token);
}

export async function tryRefreshSession(supabase: SupabaseClient): Promise<RefreshOutcome> {
  const { data, error } = await supabase.auth.refreshSession();
  return !error && data.session ? "refreshed" : classifyRefreshFailure(error);
}

/**
 * The client's session must be this account's before anything is sent: a
 * personal row is stamped with `userId`, and under another account's session
 * every one of them would be refused and set aside as if it were bad.
 */
export async function assertSessionIs(supabase: SupabaseClient, userId: string): Promise<void> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session?.user.id !== userId) throw new SessionMismatchError("session: not this account's");
}

export async function newestOutboxIds(sqlite: LocalDatabase, table: SyncedTableName, rowIds: readonly string[]): Promise<Map<string, number>> {
  const newest = new Map<string, number>();
  for (const chunk of chunks(rowIds)) {
    const rows = await sqlite.getAllAsync<{ row_id: string; id: number }>(
      `SELECT row_id, MAX(id) AS id FROM outbox WHERE table_name = ? AND row_id IN (${chunk.map(() => "?").join(", ")}) GROUP BY row_id`,
      [table, ...chunk],
    );
    for (const row of rows) newest.set(row.row_id, row.id);
  }
  return newest;
}

export interface Acknowledged {
  event: ParsedOutboxEvent;
  answer: Record<string, unknown>;
}

function matchAnswers(table: SyncedTableName, events: readonly ParsedOutboxEvent[], data: unknown): Acknowledged[] {
  const answers = (data ?? []) as Record<string, unknown>[];
  if (answers.length !== events.length) throw new Error(`push ${table}: incomplete acknowledgement`);
  const byRow = new Map(events.map((event) => [event.row_id, event]));
  return answers.map((answer) => {
    const event = byRow.get(String(answer.id));
    if (!event) throw new Error(`push ${table}: unknown acknowledgement`);
    return { event, answer };
  });
}

/**
 * One statement for the batch, and the server takes it whole or not at all.
 * Refused, it is sent again row by row, so the rows it will take go and only
 * the one it will not waits aside.
 */
export async function sendRows(
  supabase: SupabaseClient,
  table: SyncedTableName,
  events: ParsedOutboxEvent[],
  rows: Record<string, unknown>[],
  token: SessionEpochToken,
): Promise<{ acknowledged: Acknowledged[]; refused: RejectedOutboxEvent[] }> {
  const onConflict = keyColumns(table).join(",");
  const send = (batch: Record<string, unknown>[]) =>
    supabase.from(table).upsert(batch, { onConflict }).select("*").abortSignal(token.signal);
  const acknowledged: Acknowledged[] = [];
  const refused: RejectedOutboxEvent[] = [];
  if (rows.length === 0) return { acknowledged, refused };
  const { data, error } = await send(rows);
  if (!error) return { acknowledged: matchAnswers(table, events, data), refused };
  if (!isRefusal(error)) throw new Error(`push ${table}: ${error.message}`);
  for (const [at, row] of rows.entries()) {
    assertActive(token);
    let one = rows.length === 1 ? { data: null, error } : await send([row]);
    if (one.error?.code === "23514") {
      const level = await atServerGeneration(supabase, table, row, token);
      if (level) one = await send([level]);
    }
    if (!one.error) acknowledged.push(...matchAnswers(table, [events[at]!], one.data));
    else if (isRefusal(one.error)) refused.push({ ...events[at]!, reason: "refused" });
    else throw new Error(`push ${table}: ${one.error.message}`);
  }
  return { acknowledged, refused };
}

export interface ServerHead {
  table_name: string;
  max_updated_at: string | null;
  max_id: string | null;
}

export async function localMergeState(
  sqlite: LocalDatabase,
  table: SyncedTableName,
  ids: readonly string[],
): Promise<Map<string, { updated_at: string; tombstone_version: number }>> {
  const state = new Map<string, { updated_at: string; tombstone_version: number }>();
  for (const chunk of chunks(ids)) {
    const rows = await sqlite.getAllAsync<{ id: string; updated_at: string; tombstone_version: number }>(
      `SELECT id, updated_at, tombstone_version FROM ${table} WHERE id IN (${chunk.map(() => "?").join(", ")})`,
      chunk,
    );
    for (const row of rows) state.set(row.id, row);
  }
  return state;
}
export const FROM_START = parsePullCursor(null);
export const SWEEP_LIMIT = 1000;

/** Long past any undo, and past a clock a few days wrong. */
export const PURGE_AFTER_MS = 7 * 86_400_000;

const RETRIED = "retried:";

/**
 * A refusal is final only for the engine that met it: 1.4.0 sends at the
 * server's generation the rows 1.3 set aside, and those waited on the owner's
 * phone until a sign-out wiped them. A new version sends
 * what waits aside once more, after its first pull: the requeue stamps the
 * row as edited now, so before the pull it would overwrite what another device
 * wrote since. A row it refuses too waits until the next version, not the next
 * sync.
 */
const retriedKey = (): string => RETRIED + (Constants.expoConfig?.version ?? "");

/** What waited aside before this version first pushed, so its own refusals are not sent twice; null once it has had its look. */
export async function asideBeforeUpdate(): Promise<{ id: number }[] | null> {
  const sqlite = await getSqliteAsync();
  if (await sqlite.getFirstAsync("SELECT 1 FROM sync_state WHERE table_name = ?", [retriedKey()])) return null;
  return sqlite.getAllAsync<{ id: number }>("SELECT id FROM sync_dead_letters");
}

export async function retryAside(aside: { id: number }[]): Promise<void> {
  const sqlite = await getSqliteAsync();
  for (const { id } of aside) await retryDeadLetter(id);
  await sqlite.runAsync("DELETE FROM sync_state WHERE table_name LIKE ?", [`${RETRIED}%`]);
  await sqlite.runAsync("INSERT INTO sync_state (table_name, last_pulled_at) VALUES (?, ?)", [retriedKey(), nowIso()]);
}

/**
 * The server's copy, `created_at` included (`isAddedAgain` needs the new one). A row from another
 * container (`CONTAINER`) under an id held here is someone's copy of that id and never moves the local row.
 */
async function upsertLocal(sqlite: LocalDatabase, table: SyncedTableName, row: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(row);
  const sameKey = keyColumns(table).includes(CONTAINER.column) ? ` WHERE ${table}.${CONTAINER.column} = excluded.${CONTAINER.column}` : "";
  await sqlite.runAsync(
    `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})
     ON CONFLICT(id) DO UPDATE SET ${keys.filter((key) => key !== "id").map((key) => `${key} = excluded.${key}`).join(", ")}${sameKey}`,
    keys.map((key) => row[key] as string | number | null),
  );
}

/** `owner` is whose a personal row is: the person, or whoever the app says holds that table's rows. */
export async function pushTable(supabase: SupabaseClient, table: SyncedTableName, owner: string, ceiling: number, token: SessionEpochToken): Promise<void> {
  const sqlite = await getSqliteAsync();
  // Read with the table's first batch: only a migration writes the mark, and
  // only the pull after this push clears it.
  let unpulledColumns: Set<string> | undefined;
  for (;;) {
    assertActive(token);
    const events = await sqlite.getAllAsync<OutboxEvent>(
      `SELECT id, payload, row_id FROM outbox WHERE table_name = ? AND id <= ? ORDER BY id ASC LIMIT ${PUSH_BATCH}`,
      [table, ceiling],
    );
    if (events.length === 0) return;
    // After the batch is read, not once before the push: a row naming a photo
    // must never reach a device before the photo can, and one written while
    // this run was pushing an earlier table would otherwise go up without it.
    if (PHOTO_TABLES.has(table)) await sendPendingPhotos(supabase, token.signal);
    const { latestByRow, rejected } = classifyOutboxBatch(events);
    if (!unpulledColumns) {
      const marked = await sqlite.getFirstAsync<{ last_pulled_at: string }>("SELECT last_pulled_at FROM sync_state WHERE table_name = ?", [UNPULLED + table]);
      unpulledColumns = new Set<string>(marked ? JSON.parse(marked.last_pulled_at) : []);
    }
    // By the columns each row names: one statement gives every row the same
    // columns, and PostgREST would write null into one an older event lacks.
    const shapes = new Map<string, { events: ParsedOutboxEvent[]; rows: Record<string, unknown>[] }>();
    for (const event of latestByRow.values()) {
      const row = toServerRow(table, event.row, owner, unpulledColumns);
      if (!row) {
        rejected.push({ ...event, reason: "invalid_row" });
        continue;
      }
      const shape = Object.keys(row).sort().join();
      const group = shapes.get(shape) ?? { events: [], rows: [] };
      group.events.push(event);
      group.rows.push(row);
      shapes.set(shape, group);
    }
    const acknowledged: Acknowledged[] = [];
    for (const group of shapes.values()) {
      const sent = await sendRows(supabase, table, group.events, group.rows, token);
      acknowledged.push(...sent.acknowledged);
      rejected.push(...sent.refused);
    }
    // A sign-out or another account may have come while PostgREST was
    // answering: the outbox is never cleared for a session that has ended.
    assertActive(token);
    const addedAgain: RowWrite[] = [];
    await withTransaction(async () => {
      assertActive(token);
      const newest = await newestOutboxIds(sqlite, table, acknowledged.map(({ event }) => event.row_id));
      for (const { event, answer } of acknowledged) {
        if (!shouldApplyServerAck(event.id, newest.get(event.row_id) ?? null)) continue;
        const local = toLocalRow(table, answer, owner);
        if (isAddedAgain(event.row, local)) {
          addedAgain.push({ table, row: { ...fromDbShape(table, event.row), tombstoneVersion: local.tombstone_version } });
        } else {
          await upsertLocal(sqlite, table, local);
        }
      }
      // A clue is only as old as the row it names: once a newer version is taken, it is history.
      for (const chunk of chunks(acknowledged.map(({ event }) => event.row_id))) {
        await sqlite.runAsync(
          `DELETE FROM sync_dead_letters WHERE table_name = ? AND row_id IN (${chunk.map(() => "?").join(", ")})`,
          [table, ...chunk],
        );
      }
      for (const event of rejected) {
        await sqlite.runAsync(
          `INSERT OR IGNORE INTO sync_dead_letters (outbox_id, table_name, row_id, payload, reason, quarantined_at) VALUES (?, ?, ?, ?, ?, ?)`,
          [event.id, table, event.row_id, event.payload, event.reason, nowIso()],
        );
      }
      await sqlite.runAsync(`DELETE FROM outbox WHERE id IN (${events.map(() => "?").join(", ")})`, events.map((event) => event.id));
    });
    // At the generation the server holds, so the next pass of this loop sends it and it lands.
    if (addedAgain.length > 0) {
      await writeRows(addedAgain);
      // Their events are new, and this table's next pass must still read them.
      ceiling = (await sqlite.getFirstAsync<{ id: number }>("SELECT MAX(id) AS id FROM outbox"))!.id;
    }
  }
}

/** One page of `table` after `cursor`; with `container`, that container's rows from the start, moving no cursor. */
function fetchPage(supabase: SupabaseClient, table: SyncedTableName, cursor: PullCursor, first: boolean, token: SessionEpochToken, container?: string) {
  let query = supabase.from(table).select("*").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(PULL_PAGE);
  if (container) query = query.eq(table === CONTAINER.table ? "id" : CONTAINER.column, container);
  const page = first
    ? query.gte("updated_at", new Date(Date.parse(cursor.ts) - PULL_OVERLAP_MS).toISOString())
    : query.or(`updated_at.gt.${cursor.ts},and(updated_at.eq.${cursor.ts},id.gt.${cursor.id})`);
  return Promise.resolve(page.abortSignal(token.signal));
}

export type Page = ReturnType<typeof fetchPage>;

/**
 * Every table's first page asked for at once; only the merge stays in order,
 * so a pull cut short still never leaves a child ahead of its parent. One after
 * another, a first pull was a round trip per table before anything showed. A
 * page never merged — the pull stopped at an earlier table — is dropped; it
 * cannot reject unobserved, since PostgREST without `throwOnError` answers a
 * failed or aborted fetch with `{ error }`.
 */
export function prefetch(tables: readonly SyncedTableName[], cursorFor: (table: SyncedTableName) => PullCursor, supabase: SupabaseClient, token: SessionEpochToken, container?: string): Map<SyncedTableName, Page> {
  return new Map(tables.map((table) => [table, fetchPage(supabase, table, cursorFor(table), true, token, container)] as const));
}

export async function pullTable(supabase: SupabaseClient, table: SyncedTableName, from: PullCursor, owner: string, token: SessionEpochToken, firstPage: Page, container?: string): Promise<void> {
  const sqlite = await getSqliteAsync();
  let cursor = from;
  let next = firstPage;
  for (;;) {
    assertActive(token);
    const { data, error } = await next;
    if (error) throw new Error(`pull ${table}: ${error.message}`);
    if (!data || data.length === 0) return;
    assertActive(token);
    // The whole page is checked before any of it lands or the cursor moves:
    // a bad row retries in place rather than hiding behind a newer cursor.
    const remotes = (data as Record<string, unknown>[]).map((raw) => toLocalRow(table, raw, owner));
    await withTransaction(async () => {
      const ids = remotes.map((remote) => String(remote.id));
      const local = await localMergeState(sqlite, table, ids);
      // A row with an edit still to send keeps it: the push that follows
      // decides, and taking the server's copy meanwhile would show the older
      // value until then — for ever, if that push is refused.
      const unsent = await newestOutboxIds(sqlite, table, ids);
      const taken: Record<string, unknown>[] = [];
      for (const remote of remotes) {
        assertActive(token);
        const held = local.get(String(remote.id));
        if (unsent.has(String(remote.id))) continue;
        if (remoteWinsLww(held?.updated_at ?? null, String(remote.updated_at), held?.tombstone_version ?? 0, Number(remote.tombstone_version))) {
          await upsertLocal(sqlite, table, remote);
          taken.push(remote);
        }
      }
      await pulledRows(sqlite, table, taken);
      const last = (data as Record<string, unknown>[]).at(-1)!;
      cursor = { ts: cursorInstant(String(last.updated_at)), id: String(last.id) };
      if (container) return;
      await sqlite.runAsync(
        `INSERT INTO sync_state (table_name, last_pulled_at) VALUES (?, ?) ON CONFLICT(table_name) DO UPDATE SET last_pulled_at = excluded.last_pulled_at`,
        [table, formatPullCursor(cursor)],
      );
    });
    if (data.length < PULL_PAGE) return;
    next = fetchPage(supabase, table, cursor, false, token, container);
  }
}
