/**
 * The outbox engine (SPEC 3.1): push, then pull, one run at a time, last
 * writer wins on the server's clock, a delete generation over any clock. A
 * failure is shown in the status store and retried with backoff; a late
 * answer from a session that has ended is dropped by the epoch.
 *
 * Beyond that (`docs/ARCHITECTURE.md`): a personal row is keyed by its person
 * on the server, and a medicine row by its cabinet; a batch the server refuses
 * is sent row by row, so one bad row waits aside instead of stopping every
 * other; a row this device made afresh over a delete it never saw is added
 * again rather than lost; the pull reaches back a few seconds past its
 * cursor; and photos travel beside the rows, before the row naming one.
 */

import { type SyncedTableName, UNPULLED } from "../parts/schema";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionEpochToken } from "../kit/sync/session-epoch";
import { getSqliteAsync, withTransaction } from "../kit/db/client";
import { cursorIsAtServerHead, isUuidShaped, parsePullCursor, type PullCursor } from "../kit/sync/merge-policy";
import { fetchMissingPhotos, rememberRefused, sweepUnnamedPhotos } from "../kit/sync/photos";
import { nowIso } from "../kit/db/mutations";
import { forgetOffers, listOffers, useOffers } from "./sharing";
import { retryDeadLetter } from "../kit/sync/dead-letters";
import { readHouseholds, writes } from "../data/cabinet";
import { settleDoseMoves } from "../data/doses";
import { ASKS_THE_PERSON } from "../parts/write-parts";
import { sendPendingDocuments, sweepUnnamedDocuments } from "./documents";
import { prefetch, pullTable, pushTable, FROM_START, type LocalDatabase, PURGE_AFTER_MS, SWEEP_LIMIT, type ServerHead, TABLES, assertActive } from "../kit/sync/engine";
import { scheduler } from "../kit/sync/scheduler";
import { SETTLE } from "../parts/sync-parts";

export * from "../kit/sync/engine";

/** Set when the server has no `sync_cursors()`, until the session ends. */
let changeProbeUnavailable = false;

async function pushOutbox(supabase: SupabaseClient, userId: string, token: SessionEpochToken, ceiling: number): Promise<void> {
  for (const table of TABLES) await pushTable(supabase, table, userId, ceiling, token);
}

/**
 * Each table's keyset head in one request, and a hash of the offers waiting
 * on this person (`offers`, migration 6; `undefined` from a server before
 * it); `null` pulls every table. A table the answer leaves out is pulled too:
 * the function's list is a second copy of `SYNCED_TABLES`, and a copy can
 * fall behind.
 */
async function fetchServerHeads(
  supabase: SupabaseClient,
  token: SessionEpochToken,
): Promise<{ heads: Map<string, PullCursor | null>; offers: string | null | undefined } | null> {
  if (changeProbeUnavailable) return null;
  const { data, error } = await supabase.rpc("sync_cursors").abortSignal(token.signal);
  if (error) {
    if (error.code !== "PGRST202") throw new Error(`pull probe: ${error.message}`);
    changeProbeUnavailable = true;
    return null;
  }
  const heads = new Map<string, PullCursor | null>();
  let offers: string | null | undefined;
  for (const row of (data ?? []) as ServerHead[]) {
    if (row.table_name === "offers") offers = isUuidShaped(row.max_id) ? row.max_id : null;
    else if (row.max_updated_at == null && row.max_id == null) heads.set(row.table_name, null);
    else if (typeof row.max_updated_at === "string" && isUuidShaped(row.max_id)) heads.set(row.table_name, { ts: row.max_updated_at, id: row.max_id });
  }
  return { heads, offers };
}

/**
 * The offers waiting on this person, asked for only when the probe's hash of
 * them moves. One that does not arrive keeps the old hash, and the next sync
 * asks again; the sync itself goes on, as it owes nothing to them.
 */
async function followOffers(hash: string | null | undefined, userId: string, token: SessionEpochToken): Promise<void> {
  if (hash === undefined || hash === useOffers.getState().seen) return;
  const answer = hash === null ? { offers: [] } : await listOffers(token.signal);
  assertActive(token);
  if ("refused" in answer) return;
  useOffers.setState({ seen: hash, received: answer.offers.filter((offer) => offer.to === userId) });
}

async function pullAll(supabase: SupabaseClient, userId: string, token: SessionEpochToken): Promise<void> {
  const sqlite = await getSqliteAsync();
  assertActive(token);
  const probe = await fetchServerHeads(supabase, token);
  await followOffers(probe?.offers, userId, token);
  const heads = probe?.heads;
  const stored = await sqlite.getAllAsync<{ table_name: string; last_pulled_at: string }>("SELECT table_name, last_pulled_at FROM sync_state");
  const cursors = new Map(stored.map((row) => [row.table_name, parsePullCursor(row.last_pulled_at)]));
  const cursorFor = (table: SyncedTableName) => cursors.get(table) ?? parsePullCursor(null);
  // Merged parents first, so a pull cut short never leaves a child ahead of its parent.
  const pending = TABLES.filter((table) => !(heads?.has(table) && cursorIsAtServerHead(cursorFor(table), heads.get(table) ?? null)));
  const pages = prefetch(pending, cursorFor, supabase, token);
  for (const table of pending) {
    await pullTable(supabase, table, cursorFor(table), userId, token, pages.get(table)!);
  }
  // Every row is now the server's, except one with an edit still to send,
  // which the pull skipped, or refused and held to retry: its table stays
  // unpulled until that edit is sent or let go.
  await sqlite.runAsync(
    "DELETE FROM sync_state WHERE table_name LIKE ? AND substr(table_name, ?) NOT IN (SELECT table_name FROM outbox UNION SELECT table_name FROM sync_dead_letters)",
    [`${UNPULLED}%`, UNPULLED.length + 1],
  );
}

/** The tables a cabinet's membership opens, parents first, with the column that names the cabinet. */
const CABINET_SCOPED = TABLES.filter((table) => table !== "settings").map((table) => [table, table === "cabinets" ? "id" : "cabinet_id"] as const);
const FETCHED = "cabinet:";

/**
 * Joining and leaving, Gital's `followMemberships`. A cabinet shared with
 * this person has rows older than every cursor here, so a membership seen for
 * the first time fetches its cabinet whole, once per device. A membership
 * ended — left, or removed by the owner — drops the cabinet from the device,
 * with whatever was still to send for it, since the server will take none of it.
 *
 * A household brought back changes no row under it, and while it was deleted
 * the server hid them and refused writes into it (migration 18): a device that
 * fetched it then holds none of its rows, and one that pushed then had them
 * set aside. So each delete a live household has come back from sends again
 * what waited aside for it, then fetches it whole, once per device.
 */
async function followMemberships(supabase: SupabaseClient, userId: string, token: SessionEpochToken): Promise<void> {
  const sqlite = await getSqliteAsync();
  if (membershipsSweptFor !== userId) {
    await sweepMemberships(sqlite, supabase, userId, token);
    membershipsSweptFor = userId;
  }
  const mine = await sqlite.getAllAsync<{ cabinet_id: string; deleted_at: string | null; tombstone_version: number }>(
    "SELECT cabinet_id, deleted_at, tombstone_version FROM cabinet_members WHERE user_id = ? AND role <> 'owner'",
    [userId],
  );
  const fetched = new Set(
    (await sqlite.getAllAsync<{ table_name: string }>("SELECT table_name FROM sync_state WHERE table_name LIKE ?", [`${FETCHED}%`])).map((row) => row.table_name),
  );
  for (const { cabinet_id: cabinet, deleted_at: left, tombstone_version: generation } of mine) {
    assertActive(token);
    // A removal raises the membership's generation and a return keeps it, so a
    // person removed and let back in between two syncs, whose cursors passed
    // what changed while they were out, fetches the cabinet whole again.
    const key = `${FETCHED}${cabinet}@${generation}`;
    if (left) await forgetCabinet(sqlite, cabinet);
    else if (!fetched.has(key)) await fetchWhole(cabinet, key, "@");
  }
  const restored = await sqlite.getAllAsync<{ id: string; tombstone_version: number }>(
    "SELECT id, tombstone_version FROM cabinets WHERE deleted_at IS NULL AND tombstone_version > 0",
  );
  for (const { id: cabinet, tombstone_version: generation } of restored) {
    assertActive(token);
    const key = `${FETCHED}${cabinet}~${generation}`;
    if (fetched.has(key)) continue;
    const aside = await sqlite.getAllAsync<{ id: number }>("SELECT id FROM sync_dead_letters WHERE json_extract(payload, '$.cabinet_id') = ?", [cabinet]);
    for (const { id } of aside) await retryDeadLetter(id);
    await fetchWhole(cabinet, key, "~");
  }

  // A membership's key and a restore's are kept apart, so neither answers for the other.
  async function fetchWhole(cabinet: string, key: string, kind: "@" | "~"): Promise<void> {
    const tables = CABINET_SCOPED.map(([table]) => table);
    const pages = prefetch(tables, () => FROM_START, supabase, token, cabinet);
    for (const table of tables) await pullTable(supabase, table, FROM_START, userId, token, pages.get(table)!, cabinet);
    await withTransaction(async () => {
      await sqlite.runAsync("DELETE FROM sync_state WHERE table_name LIKE ?", [`${FETCHED}${cabinet}${kind}%`]);
      await sqlite.runAsync("INSERT INTO sync_state (table_name, last_pulled_at) VALUES (?, ?)", [key, nowIso()]);
    });
  }
}

/** Once a session: the sweep costs a request that the poll need not repeat. */
let membershipsSweptFor: string | null = null;

/**
 * An account deleted takes its cabinets and memberships with it by cascade:
 * hard deletes, which no keyset pull ever sees. So the memberships the server
 * still holds are asked for whole, and one this device holds that is gone from
 * it goes here too — the person's own drops its cabinet, as a removal does;
 * another's leaves the members list.
 */
async function sweepMemberships(sqlite: LocalDatabase, supabase: SupabaseClient, userId: string, token: SessionEpochToken): Promise<void> {
  const { data, error } = await supabase.from("cabinet_members").select("id").limit(SWEEP_LIMIT).abortSignal(token.signal);
  if (error) throw new Error(`memberships: ${error.message}`);
  const held = new Set((data as { id: string }[]).map((row) => row.id));
  // A page that may not be all of them proves nothing gone.
  if (held.size >= SWEEP_LIMIT) return;
  assertActive(token);
  const local = await sqlite.getAllAsync<{ id: string; cabinet_id: string; user_id: string; role: string }>("SELECT id, cabinet_id, user_id, role FROM cabinet_members");
  for (const row of local) {
    if (held.has(row.id)) continue;
    if (row.user_id === userId && row.role !== "owner") await forgetCabinet(sqlite, row.cabinet_id);
    else await sqlite.runAsync("DELETE FROM cabinet_members WHERE id = ?", [row.id]);
  }
}

/** A bare DELETE, as Gital's `dropList`: these rows are gone from the server's view of this person, not deleted by them. */
function forgetCabinet(sqlite: LocalDatabase, cabinet: string): Promise<void> {
  return withTransaction(async () => {
    for (const [table, column] of CABINET_SCOPED) {
      await sqlite.runAsync(`DELETE FROM ${table} WHERE ${column} = ?`, [cabinet]);
      for (const queue of ["outbox", "sync_dead_letters"]) {
        await sqlite.runAsync(`DELETE FROM ${queue} WHERE table_name = ? AND json_extract(payload, '$.${column}') = ?`, [table, cabinet]);
      }
    }
    await sqlite.runAsync("DELETE FROM sync_state WHERE table_name LIKE ?", [`${FETCHED}${cabinet}%`]);
  });
}

/**
 * A household deleted a week ago goes from the device with its rows, which
 * stayed live under it and out of every read; Gital's `purgeDeletedLists`.
 * Never one whose tombstone is still to send or was set aside: the server
 * holds it live, and the device would forget it before saying so.
 */
async function purgeDeletedHouseholds(): Promise<void> {
  const sqlite = await getSqliteAsync();
  const gone = await sqlite.getAllAsync<{ id: string }>(
    `SELECT id FROM cabinets WHERE deleted_at IS NOT NULL AND deleted_at < ?
       AND NOT EXISTS (SELECT 1 FROM outbox WHERE table_name = 'cabinets' AND row_id = cabinets.id)
       AND NOT EXISTS (SELECT 1 FROM sync_dead_letters WHERE table_name = 'cabinets' AND row_id = cabinets.id)`,
    [new Date(Date.now() - PURGE_AFTER_MS).toISOString()],
  );
  for (const { id } of gone) await forgetCabinet(sqlite, id);
}

/** The doses whose answer the pull replaced, given the moves their answers want (`settleDoseMoves`). */
async function settlePulledDoses(userId: string): Promise<void> {
  const sqlite = await getSqliteAsync();
  const keys = await sqlite.getAllAsync<{ table_name: string }>("SELECT table_name FROM sync_state WHERE table_name LIKE ?", [`${SETTLE}%`]);
  if (keys.length === 0) return;
  const households = await readHouseholds();
  await settleDoseMoves(
    keys.map((key) => key.table_name.slice(SETTLE.length)),
    (cabinetId) => writes(households, userId, cabinetId),
  );
  await sqlite.runAsync("DELETE FROM sync_state WHERE table_name LIKE ?", [`${SETTLE}%`]);
}

export const { flushOutbox, scheduleSync, startSyncSession, stopSyncSession, syncNow } = scheduler({
  // A relaunch empties the marks of refused files; the row's notice (F7.10) rests on them.
  begin: rememberRefused,
  push: pushOutbox,
  pull: pullAll,
  async settle(supabase, userId, token) {
    await followMemberships(supabase, userId, token);
    assertActive(token);
    await settlePulledDoses(userId);
    await purgeDeletedHouseholds();
    await fetchMissingPhotos(supabase, token.signal);
    await sweepUnnamedPhotos(supabase, token.signal);
    await sendPendingDocuments(supabase, token.signal);
    await sweepUnnamedDocuments(supabase, token.signal);
  },
  // A file is sent after the push, never inside it.
  flushed: (supabase, _userId, token) => sendPendingDocuments(supabase, token.signal),
  started() {
    changeProbeUnavailable = false;
    membershipsSweptFor = null;
  },
  stopped: forgetOffers,
  asks: ASKS_THE_PERSON,
});
