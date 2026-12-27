/**
 * Documents' files beside their rows (migration 14): each is one file in the
 * private `documents` bucket, `<file id>/file.pdf` or `…/file.jpg`, read by
 * its sender and by whoever can read a live row naming it. Unlike a photo,
 * a file is sent after the push and never inside it, so ten megabytes on a
 * weak line hold up no other change; and it is fetched only when its
 * document is opened, not after every pull.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { getSqliteAsync } from "../kit/db/client";
import { nowIso } from "../kit/db/mutations";
import type { DocumentFileType } from "../parts/schema";
import { fileTypeOf } from "../data/documents";
import { isUuidShaped } from "../kit/sync/merge-policy";
import { aside, base64OfBlob, bytesOf, checkActive, forgetStaleClues, refusedForGood, removeStored, setAside } from "../kit/sync/photos";
import { getSupabase } from "../kit/sync/supabase";

const BUCKET = "documents";
const FILE = { pdf: ["pdf", "application/pdf"], jpeg: ["jpg", "image/jpeg"] } as const satisfies Record<DocumentFileType, readonly [string, string]>;

export const documentPath = (fileId: string, type: DocumentFileType) => `${fileId}/file.${FILE[type][0]}`;

/** The files a live row names. */
const NAMED = "SELECT file_id FROM documents WHERE deleted_at IS NULL AND file_id IS NOT NULL";

/**
 * Send every file a live row names that Storage does not have yet. One
 * refused for good is passed over; any other failure waits for the next
 * sync, and none fails this one.
 */
export async function sendPendingDocuments(supabase: SupabaseClient, signal: AbortSignal): Promise<void> {
  const sqlite = await getSqliteAsync();
  await forgetStaleClues("document_files", NAMED);
  const pending = await sqlite.getAllAsync<{ id: string; data: string; type: DocumentFileType; title: string }>(
    `SELECT f.id, f.data, MIN(d.file_type) AS type, MIN(d.title) AS title FROM document_files f JOIN documents d ON d.file_id = f.id AND d.deleted_at IS NULL
      WHERE f.uploaded_at IS NULL AND f.id NOT IN (${aside("document_files")}) GROUP BY f.id`,
  );
  for (const file of pending) {
    checkActive(signal);
    // `upsert`, so a send cut short is finished by the next.
    const { error } = await supabase.storage.from(BUCKET).upload(documentPath(file.id, file.type), bytesOf(file.data), { contentType: FILE[file.type][1], upsert: true });
    if (error && refusedForGood(error)) await setAside("document_files", file.id, file.title);
    else if (error) return;
    else await sqlite.runAsync("UPDATE document_files SET uploaded_at = ? WHERE id = ?", [nowIso(), file.id]);
  }
}

/** Files a live row names that Storage does not have: this device holds the only copy. */
export async function unsentDocumentCount(): Promise<number> {
  const sqlite = await getSqliteAsync();
  return (await sqlite.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM document_files WHERE uploaded_at IS NULL AND id IN (${NAMED}) AND id NOT IN (${aside("document_files")})`,
  ))!.n;
}

/**
 * A document's file, from the device or else from Storage, kept here once
 * fetched; `null` when neither has it for this person, or it is not the type
 * its row says. A network failure throws, for the screen to say so.
 */
export async function fetchDocumentFile(fileId: string, type: DocumentFileType, keep = true): Promise<string | null> {
  const sqlite = await getSqliteAsync();
  const held = await sqlite.getFirstAsync<{ data: string }>("SELECT data FROM document_files WHERE id = ?", [fileId]);
  if (held) return fileTypeOf(held.data) === type ? held.data : null;
  const supabase = getSupabase();
  if (!supabase || !isUuidShaped(fileId)) return null;
  const { data, error } = await supabase.storage.from(BUCKET).download(documentPath(fileId, type));
  if (error) {
    // A 4xx is Storage answering: not there yet, or not this person's to read.
    if ((error.status ?? 500) < 500) return null;
    throw new Error(`document download: ${error.message}`);
  }
  const base64 = await base64OfBlob(data);
  if (fileTypeOf(base64) !== type) return null;
  // A backup reads every file once; kept, each would stay on the device for good.
  if (!keep) return base64;
  const now = nowIso();
  await sqlite.runAsync("INSERT OR IGNORE INTO document_files (id, data, created_at, uploaded_at) VALUES (?, ?, ?, ?)", [fileId, base64, now, now]);
  return base64;
}

const swept = new WeakSet<AbortSignal>();

/**
 * On the device, every sync, a file no live row names goes at once when
 * Storage has it — a household left, a document deleted, moved away or no
 * longer shown to this person (migration 25) — and one never sent waits the
 * month. One whose document was deleted within the minute stays, so an undo finds it. Once a sync session, the files no live row
 * names leave this person's Storage a month on, as photos do.
 */
export async function sweepUnnamedDocuments(supabase: SupabaseClient, signal: AbortSignal): Promise<void> {
  const sqlite = await getSqliteAsync();
  // A month, as a photo's: a device may hold the row naming a file unsent. Inside the function, not a module constant, so its mutant is mapped to the test that kills it.
  const before = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const undoable = new Date(Date.now() - 60_000).toISOString();
  await sqlite.runAsync(
    `DELETE FROM document_files WHERE id NOT IN (${NAMED}) AND (uploaded_at IS NOT NULL OR created_at < ?)
      AND id NOT IN (SELECT file_id FROM documents WHERE deleted_at > ? AND file_id IS NOT NULL)`,
    [before, undoable],
  );
  if (swept.has(signal)) return;
  swept.add(signal);
  const { data, error } = await supabase.rpc("unnamed_documents");
  if (error) return;
  await removeStored(supabase, BUCKET, data as string[], signal);
}

/**
 * Remove every file the account sent, before the account goes, as its
 * photos: the files of documents it added to a household go with it (KVKK's
 * erasure), and their rows stay there without them. The device's copies are
 * marked unsent, so an account that survives sends them again.
 */
export async function purgeOwnDocuments(supabase: SupabaseClient): Promise<void> {
  const { data, error } = await supabase.rpc("own_document_objects");
  if (error) throw new Error(`document purge: ${error.message}`);
  const paths = data as string[];
  const failed = await removeStored(supabase, BUCKET, paths);
  if (failed) throw new Error(`document purge: ${failed}`);
  const sqlite = await getSqliteAsync();
  const removed = [...new Set(paths.map((path) => path.split("/")[0]))];
  await sqlite.runAsync("UPDATE document_files SET uploaded_at = NULL WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(removed)]);
}
