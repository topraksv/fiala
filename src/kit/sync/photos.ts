/**
 * Photos beside the rows (`docs/ARCHITECTURE.md` "A photo is two shrunk
 * copies in a local table, mirrored to Storage"): each is two JPEGs in
 * the private `photos` bucket, `<photo id>/full.jpg` and `…/thumb.jpg`, which
 * whoever can read a row naming it may read. A photo is never edited — a new
 * one is a new id — so each is sent once and fetched once.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { getTableColumns } from "drizzle-orm";
import { getSqliteAsync } from "../db/client";
import { FILE_TABLES, SYNCED_TABLES, type SyncedTableName } from "../../parts/schema";
import { nowIso } from "../db/mutations";
import { isUuidShaped } from "./merge-policy";
import { SessionEpochCancelledError } from "./session-epoch";
import { getSupabase } from "./supabase";

const BUCKET = "photos";
const SIZES = [
  ["full", "data"],
  ["thumb", "thumb"],
] as const;

const columnsOf = (table: SyncedTableName) => new Set(Object.values(getTableColumns(SYNCED_TABLES[table])).map((column) => column.name));

/** The tables whose rows name a photo: those with a `photo_id`, read from the schema rather than listed again. */
export const PHOTO_TABLES: ReadonlySet<SyncedTableName> = new Set((Object.keys(SYNCED_TABLES) as SyncedTableName[]).filter((table) => columnsOf(table).has("photo_id")));

/** The photos a live row of those tables names. The empty first select keeps it valid SQL in an app with no such table. */
const NAMED = ["SELECT NULL AS photo_id WHERE 0", ...[...PHOTO_TABLES].map((table) => `SELECT photo_id FROM ${table} WHERE deleted_at IS NULL`)].join(" UNION ");

/** Photos Storage answered for with no file, not asked again until the next launch. */
const unavailable = new Set<string>();
/**
 * Photos and document files Storage refused for good, by id, while this
 * launch runs. The row's screen says so; "Bekleyen Kayıtlar" keeps
 * the clue across launches (`setAside`).
 */
const refused = new Set<string>();
const heard = new Set<() => void>();

export function refuse(id: string): void {
  refused.add(id);
  for (const listener of heard) listener();
}

function unrefuse(id: string): void {
  refused.delete(id);
  for (const listener of heard) listener();
}

/** The local tables holding a file's bytes (`FILE_TABLES`); a refused one's clue names its table. */
export type FileTable = (typeof FILE_TABLES)[number];

/**
 * A file Storage refused for good waits aside as a refused row does, under
 * "Bekleyen Kayıtlar": counted there and not as unsent, never offered again
 * until that screen retries it, and given up there. Its clue's `outbox_id` is
 * below zero, since no outbox event made it, and unique as the column asks.
 */
export const aside = (table: FileTable) => `SELECT row_id FROM sync_dead_letters WHERE table_name = '${table}'`;

export async function setAside(table: FileTable, id: string, subject: string | null): Promise<void> {
  refuse(id);
  const sqlite = await getSqliteAsync();
  await sqlite.runAsync(
    `INSERT INTO sync_dead_letters (outbox_id, table_name, row_id, payload, reason, quarantined_at)
     SELECT * FROM (SELECT MIN(0, COALESCE(MIN(outbox_id), 0)) - 1, ?, ?, ?, 'refused', ? FROM sync_dead_letters)
      WHERE NOT EXISTS (SELECT 1 FROM sync_dead_letters WHERE table_name = ? AND row_id = ?)`,
    [table, id, JSON.stringify(subject == null ? {} : { name: subject }), nowIso(), table, id],
  );
}

/**
 * A clue whose file no live row names, or that Storage holds after all, asks
 * the person about nothing, yet would keep sign-out waiting on it. `named` is
 * the ids a live row names.
 */
export async function forgetStaleClues(table: FileTable, named: string): Promise<void> {
  const sqlite = await getSqliteAsync();
  await sqlite.runAsync(
    `DELETE FROM sync_dead_letters WHERE table_name = ?
       AND row_id NOT IN (SELECT id FROM ${table} WHERE uploaded_at IS NULL AND id IN (${named}))`,
    [table],
  );
}

/** A relaunch empties `refused`; the clues still waiting say which rows to mark again. */
export async function rememberRefused(): Promise<void> {
  const sqlite = await getSqliteAsync();
  const letters = await sqlite.getAllAsync<{ row_id: string }>(
    `SELECT row_id FROM sync_dead_letters WHERE table_name IN (${FILE_TABLES.map((table) => `'${table}'`).join(", ")})`,
  );
  for (const { row_id } of letters) refuse(row_id);
}

/** Retried from "Bekleyen Kayıtlar": false when the device no longer holds it. The next sync offers it again. */
export async function offerAgain(table: FileTable, id: string): Promise<boolean> {
  const sqlite = await getSqliteAsync();
  if (!(await sqlite.getFirstAsync(`SELECT 1 FROM ${table} WHERE id = ?`, [id]))) return false;
  unrefuse(id);
  return true;
}

/** Given up from "Bekleyen Kayıtlar": kept on this device and never offered again, as a dismissed row is never resent. */
export async function giveUp(table: FileTable, id: string): Promise<void> {
  const sqlite = await getSqliteAsync();
  await sqlite.runAsync(`UPDATE ${table} SET uploaded_at = ? WHERE id = ? AND uploaded_at IS NULL`, [nowIso(), id]);
  unrefuse(id);
}

export const refusedFiles = {
  has: (id: string) => refused.has(id),
  subscribe(listener: () => void): () => void {
    heard.add(listener);
    return () => heard.delete(listener);
  },
};

/** A data URI's bytes, or bare base64's. */
export function bytesOf(dataUri: string): Uint8Array {
  const binary = atob(dataUri.slice(dataUri.indexOf(",") + 1));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** React Native's Blob has no `arrayBuffer`; its FileReader does the same work natively. */
export function base64OfBlob(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer().then((buffer) => base64Of(new Uint8Array(buffer)));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => (reader.error ? reject(reader.error) : resolve(String(reader.result).slice(String(reader.result).indexOf(",") + 1)));
    reader.readAsDataURL(blob);
  });
}

/**
 * A row's photo is drawn as an image source, and the file came from whoever
 * wrote the row: only a JPEG — FF D8 FF, `/9j/` in base64 — becomes one.
 * Both readers above give base64 alone, so the prefix is the whole check.
 */
function jpegDataUri(base64: string): string | null {
  return base64.startsWith("/9j/") ? `data:image/jpeg;base64,${base64}` : null;
}

export function checkActive(signal: AbortSignal): void {
  if (signal.aborted) throw new SessionEpochCancelledError();
}

/**
 * Storage answering that this photo is not this person's to place (403), or
 * is someone else's already (409): asking again changes nothing. An expired
 * token, a timeout or a rate limit does, and so does a network failure;
 * Storage has answered a bad token with 400 or 403, so its message decides.
 */
export function refusedForGood(error: { status?: number; message: string }): boolean {
  if (error.status == null || error.status < 400 || error.status >= 500 || [401, 408, 429].includes(error.status)) return false;
  return !/jwt|token|expired|unauthori[sz]ed|signature/i.test(error.message);
}

/** Both sizes of one photo; false when Storage refuses it for good. */
async function sendPhoto(supabase: SupabaseClient, photo: { id: string; data: string; thumb: string }, signal: AbortSignal): Promise<boolean> {
  for (const [size, column] of SIZES) {
    checkActive(signal);
    // `upsert`, so a send cut short between the two sizes is finished by the next.
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(`${photo.id}/${size}.jpg`, bytesOf(photo[column]), { contentType: "image/jpeg", upsert: true });
    if (error && refusedForGood(error)) return false;
    if (error) throw new Error(`photo upload: ${error.message}`);
  }
  return true;
}

/**
 * Send every photo a live row names and Storage does not have yet. One Storage
 * refuses for good is passed over, still unsent, so it cannot stop every other
 * change from syncing; a row naming it then goes up without it, which is what
 * the server would hold either way.
 */
export async function sendPendingPhotos(supabase: SupabaseClient, signal: AbortSignal): Promise<void> {
  // No row names a photo, so there is nothing to send, and the device may keep no photos table at all (Helix).
  if (PHOTO_TABLES.size === 0) return;
  const sqlite = await getSqliteAsync();
  await forgetStaleClues("photos", NAMED);
  const pending = await sqlite.getAllAsync<{ id: string; data: string; thumb: string }>(
    `SELECT id, data, thumb FROM photos WHERE uploaded_at IS NULL AND id IN (${NAMED}) AND id NOT IN (${aside("photos")})`,
  );
  // Every id here is the device's own, or one a fetch below checked.
  for (const photo of pending) {
    if (await sendPhoto(supabase, photo, signal)) await sqlite.runAsync("UPDATE photos SET uploaded_at = ? WHERE id = ?", [nowIso(), photo.id]);
    else {
      const named = SUBJECT ? await sqlite.getFirstAsync<{ name: string }>(SUBJECT, SUBJECT_TABLES.map(() => photo.id)) : null;
      await setAside("photos", photo.id, named?.name ?? null);
    }
  }
}

/** The name of a live row showing the photo, so the screen can say whose it is: from each photo table with a `name`. */
const SUBJECT_TABLES = [...PHOTO_TABLES].filter((table) => columnsOf(table).has("name"));
const SUBJECT = SUBJECT_TABLES.map((table) => `SELECT name FROM ${table} WHERE photo_id = ? AND deleted_at IS NULL`).join(" UNION ALL ");

/** Photos a live row names that Storage does not have, and none waits aside: this device holds the only copy. */
export async function unsentPhotoCount(): Promise<number> {
  // An app with no photo table has no photos table to count in either.
  if (PHOTO_TABLES.size === 0) return 0;
  const sqlite = await getSqliteAsync();
  return (await sqlite.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM photos WHERE uploaded_at IS NULL AND id IN (${NAMED}) AND id NOT IN (${aside("photos")})`,
  ))!.n;
}

async function download(supabase: SupabaseClient, path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error) {
    // A 4xx is Storage answering: not there, or not this person's to read. A
    // network failure carries the field too, left undefined.
    if ((error.status ?? 500) < 500) return null;
    throw new Error(`photo download: ${error.message}`);
  }
  return jpegDataUri(await base64OfBlob(data));
}

/** Fetch every photo a live row names that this device does not hold. */
export async function fetchMissingPhotos(supabase: SupabaseClient, signal: AbortSignal): Promise<void> {
  const sqlite = await getSqliteAsync();
  const missing = await sqlite.getAllAsync<{ id: string }>(
    `SELECT photo_id AS id FROM (${NAMED}) WHERE photo_id IS NOT NULL AND photo_id NOT IN (SELECT id FROM photos)`,
  );
  for (const { id } of missing) {
    if (!isUuidShaped(id) || unavailable.has(id)) continue;
    checkActive(signal);
    const [full, thumb] = await Promise.all(SIZES.map(([size]) => download(supabase, `${id}/${size}.jpg`)));
    if (!full || !thumb) {
      unavailable.add(id);
      continue;
    }
    checkActive(signal);
    const now = nowIso();
    await sqlite.runAsync("INSERT OR IGNORE INTO photos (id, data, thumb, created_at, uploaded_at) VALUES (?, ?, ?, ?, ?)", [id, full, thumb, now, now]);
  }
}

/** How long a photo no row names is kept: a device may hold the row naming it unsent. */
const UNNAMED_KEPT_MS = 30 * 86_400_000;
const swept = new WeakSet<AbortSignal>();

/** Removes paths a hundred to a call (Storage's cap); the first failure's message stops it. */
export async function removeStored(supabase: SupabaseClient, bucket: string, paths: string[], signal?: AbortSignal) {
  for (let at = 0; at < paths.length; at += 100) {
    if (signal) checkActive(signal);
    const { error } = await supabase.storage.from(bucket).remove(paths.slice(at, at + 100));
    if (error) return error.message;
  }
}

/**
 * Once a sync session, the photos no row names any more — replaced, undone, gone with
 * their row — leave this person's Storage, and the device's copies of every
 * such photo leave its own. Each half waits a month, so a row still on its way
 * finds its photo. A failure waits for the next session: nothing here is urgent.
 */
export async function sweepUnnamedPhotos(supabase: SupabaseClient, signal: AbortSignal): Promise<void> {
  if (swept.has(signal)) return;
  swept.add(signal);
  const { data, error } = await supabase.rpc("unnamed_photos");
  if (error) return;
  if (await removeStored(supabase, BUCKET, data as string[], signal)) return;
  checkActive(signal);
  const sqlite = await getSqliteAsync();
  const before = new Date(Date.now() - UNNAMED_KEPT_MS).toISOString();
  await sqlite.runAsync(`DELETE FROM photos WHERE created_at < ? AND id NOT IN (SELECT photo_id FROM (${NAMED}) WHERE photo_id IS NOT NULL)`, [before]);
}

/**
 * Remove every photo the account sent, before the account goes: Storage keeps
 * a file its owner no longer exists for, and nothing cascades to it. The
 * device's copies of those are marked unsent, so if the account then
 * survives, the next sync sends them again. Only those: a photo fetched from
 * another member is theirs to update, and a send of it would be refused at
 * every sync, before any row went.
 */
export async function purgeOwnPhotos(): Promise<void> {
  const supabase = getSupabase();
  // A member that keeps no photos (Helix) has no such function on its server, and every delete would fail on it.
  if (!supabase || PHOTO_TABLES.size === 0) return;
  // Untyped: such a member has no such function in its generated types either.
  const { data, error } = await (supabase as SupabaseClient).rpc("own_photo_objects");
  if (error) throw new Error(`photo purge: ${error.message}`);
  const paths = data as string[];
  const failed = await removeStored(supabase, BUCKET, paths);
  if (failed) throw new Error(`photo purge: ${failed}`);
  const sqlite = await getSqliteAsync();
  const removed = [...new Set(paths.map((path) => path.split("/")[0]))];
  await sqlite.runAsync("UPDATE photos SET uploaded_at = NULL WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(removed)]);
}
