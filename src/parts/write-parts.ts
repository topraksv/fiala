/**
 * Fiala's part of the kit's write layer (`mutations.ts`): what a tombstone
 * keeps, the columns the server stamps, and the local tables beside the
 * synced ones.
 */

import type { ExistingRow } from "../kit/db/mutations";
import type { SyncedTableName } from "./schema";

/**
 * What a tombstone keeps of its row's content: nothing a person typed or
 * chose (KVKK m. 7, `docs/TASKS.md` F7.11). Ids, the parent each names, its
 * stamps and what a check needs stay, for sync and for the reads that follow
 * a deleted plan to its product and person. Migration 20's
 * `tombstone_scrub` blanks the same columns on the server, so the answer to
 * a push is the row written and an undo still matches it; the undo brings the
 * content back from its snapshot. Moves, settings, households and links are
 * left whole: they hold no words, or a revive reads them back. A photo's or a
 * file's id stays too: the server lets a row name a file only while another
 * row it can read names it, so an undo of a household member's delete would
 * otherwise lose a file someone else sent. Only live rows authorise a file
 * and keep it from the sweep, so the id grants nothing.
 */
const TOMBSTONE_BLANKS: Partial<Record<SyncedTableName, Record<string, unknown>>> = {
  people: { name: "", color: null, warnDays: null, allergies: null, conditions: null },
  products: { name: "", brand: null, activeSubstance: null, strength: null, form: null, pack: null, manufacturer: null, gtin: null, note: null, starred: false, wanted: false },
  tags: { name: "" },
  locations: { name: "" },
  packages: {
    personId: null, locationId: null, expiresOn: null, openedOn: null, useWithinDays: null, lowMilli: null, serial: null, lot: null, nickname: null,
    acquiredOn: null, acquiredFrom: null, note: null, disposition: null, warnDays: null, checkOf: null, checkAskedAt: null,
  },
  package_changes: { changes: "{}" },
  documents: { title: "", personId: null, issuedOn: null, note: null, reference: null },
  dose_plans: { instructions: null },
};

/** A row as its tombstone keeps it, and a live row as it is: what a write stores, and what an undo checks is unchanged since. */
export function asStored(table: SyncedTableName, row: Record<string, unknown>): Record<string, unknown> {
  return row.deletedAt == null ? row : { ...row, ...TOMBSTONE_BLANKS[table] };
}

/** A row as `writeRows` stores it. */
export const shapeWrite = (table: SyncedTableName, row: Record<string, unknown>, _existing: ExistingRow | null) => asStored(table, row);

/** The server names the writer (`created_by`, migrations 11, 14 and 15, and a dose's `answered_by`). */
export const SERVER_STAMPED = ["createdBy", "answeredBy"] as const;

/** A row an undone write made, as its tombstone: a document goes without its file, as `moveDocument` leaves one, or a reader left out since could revive it and read the file. */
export function unmade(table: SyncedTableName, row: Record<string, unknown>): Record<string, unknown> {
  return table === "documents" ? { ...row, fileId: null, fileType: null, byteSize: null } : row;
}

/** The writes set aside that ask for the person: one a deleted household refused waits for its undo, or goes with it a week on, and asks nothing. */
export const ASKS_THE_PERSON = "NOT EXISTS (SELECT 1 FROM cabinets WHERE id = json_extract(payload, '$.cabinet_id') AND deleted_at IS NOT NULL)";

/** Tables the device keeps beside the synced ones, emptied with them. */
export const LOCAL_TABLES = ["photos", "document_files"] as const;

/** The column naming whose row it is, for a write to refuse another's: none, as a device holds one account's rows. */
export const OWNER_COLUMN: string | null = null;
