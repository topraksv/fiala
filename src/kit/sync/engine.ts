/**
 * The sync engine's core, the same in every member: the outbox batch sent
 * whole or row by row, a refused generation sent again at the server's, the
 * session checks and the epoch, and what waited aside sent once more by a new
 * version. Each member's `src/sync/engine.ts` holds its order of tables, its
 * pull and what membership means, and re-exports this.
 */

import { SYNCED_TABLES, type SyncedTableName, UNPULLED } from "../../parts/schema";
import { getSqliteAsync, withTransaction } from "../db/client";
import { SessionEpoch, type SessionEpochToken } from "./session-epoch";
import { classifyRefreshFailure, isNetworkFailure, type RefreshOutcome } from "./status";
import { tr } from "../../i18n/tr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { keyColumns, toLocalRow, toServerRow } from "./rows";
import { classifyOutboxBatch, cursorInstant, formatPullCursor, isAddedAgain, type OutboxEvent, type ParsedOutboxEvent, parsePullCursor, type PullCursor, type RejectedOutboxEvent, remoteSupersededLocal, remoteWinsLww, shouldApplyServerAck } from "./merge-policy";
import { PHOTO_TABLES, sendPendingPhotos } from "./photos";
import { CONTAINER, RULES, pulledRows } from "../../parts/sync-parts";
import { OWNER_COLUMN } from "../../parts/write-parts";
import Constants from "expo-constants";
import { retryDeadLetter } from "./dead-letters";
import { fromDbShape, nowIso, type RowWrite, writeRows } from "../db/mutations";

export const TABLES = Object.keys(SYNCED_TABLES) as SyncedTableName[];
const PULL_PAGE = 1000;
const PUSH_BATCH = 200;
/** Ids bound per statement: five of 200 prepare cheaper than one 1000-placeholder string. */
const ID_CHUNK = 200;
/**
 * How far before its cursor a table's pull starts. `updated_at` is when a
 * transaction began, not when it committed, so a row can become visible after
 * a later one has already moved the cursor past it. Re-reading five seconds
 * costs a few rows the merge takes again unchanged, and a late row is found at
 * its table's next change.
 */
const PULL_OVERLAP_MS = 5000;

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
  rows: readonly Record<string, unknown>[],
  token: SessionEpochToken,
): Promise<Record<string, unknown>[] | null> {
  const key = (row: Record<string, unknown>) => keyColumns(table).map((column) => String(row[column])).join("\u0000");
  // By id, matched by the whole key: a list's copy of an id is another row.
  const { data, error } = await supabase
    .from(table)
    .select<string, Record<string, unknown>>([...keyColumns(table), "tombstone_version", "deleted_at"].join(", "))
    .in("id", rows.map((row) => String(row.id)))
    .abortSignal(token.signal);
  if (error) throw new Error(`push ${table}: ${error.message}`);
  const held = new Map((data ?? []).map((row) => [key(row), row]));
  let ahead = false;
  const level = rows.map((row) => {
    const server = held.get(key(row));
    if (!server || Number(server.tombstone_version) >= Number(row.tombstone_version)) return row;
    ahead = true;
    // A delete this device never saw stands: one generation below, the server
    // answers with what it holds, and the device takes that.
    const behind = server.deleted_at != null && row.deleted_at == null ? 1 : 0;
    return { ...row, tombstone_version: Number(server.tombstone_version) - behind };
  });
  return ahead ? level : null;
}

function* chunks<T>(values: readonly T[]): Generator<T[]> {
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

async function newestOutboxIds(sqlite: LocalDatabase, table: SyncedTableName, rowIds: readonly string[]): Promise<Map<string, number>> {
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

/** Whether `RULES.behind` keeps a row unsent while `aside` holds others of its kind. */
const heldBehind = (aside: ReadonlySet<string>, table: SyncedTableName, row: Record<string, unknown>) =>
  aside.size > 0 && RULES.behind!.holds(table, row) && !aside.has(String(row.id));

/**
 * One statement for the batch, and the server takes it whole or not at all.
 * Refused, it is sent again row by row, so the rows it will take go and only
 * the one it will not waits aside. A refusal at a generation is asked of the
 * server once for the batch, not once per row. `aside` is `RULES.behind`'s:
 * a refused row of the kind joins it, and holds the batch's later ones.
 */
export async function sendRows(
  supabase: SupabaseClient,
  table: SyncedTableName,
  events: ParsedOutboxEvent[],
  rows: Record<string, unknown>[],
  token: SessionEpochToken,
  aside = new Set<string>(),
): Promise<{ acknowledged: Acknowledged[]; refused: RejectedOutboxEvent[]; held: string[] }> {
  const onConflict = keyColumns(table).join(",");
  const send = (batch: Record<string, unknown>[]) =>
    supabase.from(table).upsert(batch, { onConflict }).select("*").abortSignal(token.signal);
  const levelled = async (batch: Record<string, unknown>[]) => {
    const answer = await send(batch);
    if (answer.error?.code !== "23514") return answer;
    const level = await atServerGeneration(supabase, table, batch, token);
    return level ? send(level) : answer;
  };
  const acknowledged: Acknowledged[] = [];
  const refused: RejectedOutboxEvent[] = [];
  const held: string[] = [];
  if (rows.length === 0) return { acknowledged, refused, held };
  const whole = await levelled(rows);
  if (!whole.error) return { acknowledged: matchAnswers(table, events, whole.data), refused, held };
  if (!isRefusal(whole.error)) throw new Error(`push ${table}: ${whole.error.message}`);
  for (const [at, row] of rows.entries()) {
    assertActive(token);
    if (heldBehind(aside, table, row)) {
      held.push(String(row.id));
      continue;
    }
    const one = rows.length === 1 ? whole : await levelled([row]);
    if (!one.error) acknowledged.push(...matchAnswers(table, [events[at]!], one.data));
    else if (isRefusal(one.error)) {
      refused.push({ ...events[at]!, reason: "refused" });
      if (RULES.behind?.holds(table, row)) aside.add(String(row.id));
    } else throw new Error(`push ${table}: ${one.error.message}`);
  }
  return { acknowledged, refused, held };
}

export interface ServerHead {
  table_name: string;
  max_updated_at: string | null;
  max_id: string | null;
}

async function localMergeState(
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

/**
 * What waited aside before this version first pushed, so its own refusals are not sent twice; null once it has had
 * its look. `where` narrows it, as SQL, to what the app sends again unasked.
 */
export async function asideBeforeUpdate(where = "1"): Promise<{ id: number }[] | null> {
  const sqlite = await getSqliteAsync();
  if (await sqlite.getFirstAsync("SELECT 1 FROM sync_state WHERE table_name = ?", [retriedKey()])) return null;
  return sqlite.getAllAsync<{ id: number }>(`SELECT id FROM sync_dead_letters WHERE ${where}`);
}

export async function retryAside(aside: { id: number }[], requeue: (id: number) => Promise<unknown> = retryDeadLetter): Promise<void> {
  const sqlite = await getSqliteAsync();
  for (const { id } of aside) await requeue(id);
  await sqlite.runAsync("DELETE FROM sync_state WHERE table_name LIKE ?", [`${RETRIED}%`]);
  await sqlite.runAsync("INSERT INTO sync_state (table_name, last_pulled_at) VALUES (?, ?)", [retriedKey(), nowIso()]);
}

/**
 * The server's copy, `created_at` included (`isAddedAgain` needs the new one). A row from another
 * container (`CONTAINER`) under an id held here is someone's copy of that id and never moves the local row.
 */
async function upsertLocal(sqlite: LocalDatabase, table: SyncedTableName, row: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(row);
  const column = OWNER_COLUMN ?? (keyColumns(table).includes(CONTAINER.column) ? CONTAINER.column : null);
  const { changes } = await sqlite.runAsync(
    `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})
     ON CONFLICT(id) DO UPDATE SET ${keys.filter((key) => key !== "id").map((key) => `${key} = excluded.${key}`).join(", ")}${column ? ` WHERE ${table}.${column} = excluded.${column}` : ""}`,
    keys.map((key) => row[key] as string | number | null),
  );
  // An owner's row is never someone else's: one that would land on it stops the page.
  if (OWNER_COLUMN && changes !== 1) throw new Error(`pull ${table}: local ownership conflict`);
}

type Pair = { event: ParsedOutboxEvent; row: Record<string, unknown> };

/**
 * Consecutive rows naming the same columns, in order. One statement gives
 * every row the same columns, and PostgREST would write null into one an
 * older event lacks.
 */
function runsOfOneShape(pairs: readonly Pair[]): Pair[][] {
  const runs: Pair[][] = [];
  let last = "";
  for (const pair of pairs) {
    const shape = Object.keys(pair.row).sort().join();
    if (runs.length > 0 && shape === last) runs.at(-1)!.push(pair);
    else runs.push([pair]);
    last = shape;
  }
  return runs;
}

/** Each event's row as the server takes it, in the app's order; one it could not take joins `rejected`. */
function serverRows(table: SyncedTableName, events: Iterable<ParsedOutboxEvent>, owner: string, unpulled: ReadonlySet<string>, rejected: RejectedOutboxEvent[]): Pair[] {
  const pairs: Pair[] = [];
  for (const event of events) {
    const row = toServerRow(table, event.row, owner, unpulled);
    if (row) pairs.push({ event, row });
    else rejected.push({ ...event, reason: "invalid_row" });
  }
  if (RULES.order) pairs.sort((a, b) => RULES.order!(table, a.row, b.row));
  return pairs;
}

/**
 * Held: a row already held, its newer events with it; one `RULES.behind` keeps back; and one naming a held row,
 * which the server would refuse for the missing parent.
 */
const isHeld = (held: ReadonlySet<string>, aside: ReadonlySet<string>, table: SyncedTableName, row: Record<string, unknown>) =>
  held.has(String(row.id)) || heldBehind(aside, table, row) || Object.entries(row).some(([column, value]) => column.endsWith("_id") && held.has(value as string));

/**
 * `owner` is whose a personal row is: the person, or whoever the app says holds that table's rows. A held row's id
 * joins `held`, which a push passes from table to table, and its events stay queued. Returns why rows were set aside.
 */
export async function pushTable(
  supabase: SupabaseClient,
  table: SyncedTableName,
  owner: string,
  ceiling: number,
  token: SessionEpochToken,
  held = new Set<string>(),
): Promise<Set<RejectedOutboxEvent["reason"]>> {
  const sqlite = await getSqliteAsync();
  const reasons = new Set<RejectedOutboxEvent["reason"]>();
  // Read with the table's first batch: only a migration writes the mark, and
  // only the pull after this push clears it.
  let unpulledColumns: Set<string> | undefined;
  // Held rows stay in the outbox, so each read moves on past the last.
  let after = 0;
  for (;;) {
    assertActive(token);
    const events = await sqlite.getAllAsync<OutboxEvent>(
      `SELECT id, payload, row_id FROM outbox WHERE table_name = ? AND id > ? AND id <= ? ORDER BY id ASC LIMIT ${PUSH_BATCH}`,
      [table, after, ceiling],
    );
    if (events.length === 0) return reasons;
    after = events.at(-1)!.id;
    // After the batch is read, not once before the push: a row naming a photo
    // must never reach a device before the photo can, and one written while
    // this run was pushing an earlier table would otherwise go up without it.
    if (PHOTO_TABLES.has(table)) await sendPendingPhotos(supabase, token.signal);
    const aside = new Set(RULES.behind ? (await sqlite.getAllAsync<{ row_id: string }>(RULES.behind.sql)).map((letter) => letter.row_id) : []);
    const { latestByRow, rejected } = classifyOutboxBatch(events, OWNER_COLUMN ? owner : undefined);
    if (!unpulledColumns) {
      const marked = await sqlite.getFirstAsync<{ last_pulled_at: string }>("SELECT last_pulled_at FROM sync_state WHERE table_name = ?", [UNPULLED + table]);
      unpulledColumns = new Set<string>(marked ? JSON.parse(marked.last_pulled_at) : []);
    }
    const pairs = serverRows(table, latestByRow.values(), owner, unpulledColumns, rejected);
    const acknowledged: Acknowledged[] = [];
    for (const shaped of runsOfOneShape(pairs)) {
      // Asked run by run: an earlier run may have refused a row `RULES.behind` names.
      const run = shaped.filter((pair) => {
        const kept = isHeld(held, aside, table, pair.row);
        if (kept) held.add(pair.event.row_id);
        return !kept;
      });
      const sent = await sendRows(supabase, table, run.map(({ event }) => event), run.map(({ row }) => row), token, aside);
      acknowledged.push(...sent.acknowledged);
      rejected.push(...sent.refused);
      for (const id of sent.held) held.add(id);
    }
    for (const event of rejected) reasons.add(event.reason);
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
        if (RULES.madeAfresh !== false && isAddedAgain(event.row, local)) {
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
      const done = events.filter((event) => !held.has(event.row_id)).map((event) => event.id);
      await sqlite.runAsync(`DELETE FROM outbox WHERE id IN (${done.map(() => "?").join(", ")})`, done);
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

/**
 * After every table's pull: each row is now the server's, except one with an edit still to send, which the pull
 * skipped, or refused and held to retry; its table stays unpulled until that edit is sent or let go.
 */
export async function releaseUnpulled(): Promise<void> {
  const sqlite = await getSqliteAsync();
  await sqlite.runAsync(
    "DELETE FROM sync_state WHERE table_name LIKE ? AND substr(table_name, ?) NOT IN (SELECT table_name FROM outbox UNION SELECT table_name FROM sync_dead_letters)",
    [`${UNPULLED}%`, UNPULLED.length + 1],
  );
}

/** Returns how many taken rows replaced a version the device already showed: its own acknowledged writes are not among them. */
export async function pullTable(supabase: SupabaseClient, table: SyncedTableName, from: PullCursor, owner: string, token: SessionEpochToken, firstPage: Page, container?: string): Promise<number> {
  const sqlite = await getSqliteAsync();
  let cursor = from;
  let next = firstPage;
  let replaced = 0;
  for (;;) {
    assertActive(token);
    const { data, error } = await next;
    if (error) throw new Error(`pull ${table}: ${error.message}`);
    if (!data || data.length === 0) return replaced;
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
        const merge = [held?.updated_at ?? null, String(remote.updated_at), held?.tombstone_version ?? 0, Number(remote.tombstone_version)] as const;
        if (remoteWinsLww(...merge)) {
          await upsertLocal(sqlite, table, remote);
          taken.push(remote);
          if (remoteSupersededLocal(...merge)) replaced += 1;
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
    if (data.length < PULL_PAGE) return replaced;
    next = fetchPage(supabase, table, cursor, false, token, container);
  }
}
