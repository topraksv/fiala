/**
 * A row at the server boundary, both ways, checked against the columns
 * Drizzle declares rather than a second list of them: what the device sends
 * must be what its schema could have written, and what it takes must be what
 * its schema can hold. Postgres bounds every value here; an app that checks
 * more, or stores a server's number or document as text, says so in `RULES`.
 */

import { getTableColumns } from "drizzle-orm";
import { SERVER_KEYS, SYNCED_TABLES, type SyncedTableName } from "../../parts/schema";
import { RULES } from "../../parts/sync-parts";
import { OWNER_COLUMN } from "../../parts/write-parts";
import { isUuidShaped } from "./merge-policy";

/** A personal row is keyed by its person as well, carries no `user_id` on the device, which holds one account's rows, and gets it here. */
const isPersonal = (table: SyncedTableName) => SERVER_KEYS[table].includes("user_id");

/** The columns a row's server key is made of: the schema's `SERVER_KEYS`. */
export function keyColumns(table: SyncedTableName): readonly string[] {
  return SERVER_KEYS[table];
}

interface Column {
  kind: "text" | "integer" | "boolean";
  notNull: boolean;
  /** What an insert naming the column not, or a migration adding it, gives a row. */
  empty: unknown;
}

const COLUMNS = new Map<SyncedTableName, Map<string, Column>>(
  (Object.keys(SYNCED_TABLES) as SyncedTableName[]).map((table) => [
    table,
    new Map(
      Object.values(getTableColumns(SYNCED_TABLES[table])).map((column) => [
        column.name,
        {
          kind: column.columnType === "SQLiteBoolean" ? "boolean" : column.columnType === "SQLiteInteger" ? "integer" : "text",
          notNull: column.notNull,
          empty: column.default ?? null,
        },
      ]),
    ),
  ]),
);

function fits(column: Column, value: unknown): boolean {
  if (value == null) return !column.notNull;
  if (column.kind === "text") return typeof value === "string";
  if (column.kind === "integer") return Number.isSafeInteger(value);
  return value === true || value === false || value === 0 || value === 1;
}

/** SQLite stores a boolean as 0 or 1; PostgREST takes it as one. */
function asSent(column: Column, value: unknown): unknown {
  return column.kind === "boolean" && value != null ? Boolean(value) : value;
}

/**
 * An outbox payload as PostgREST takes it, or `null` for one the schema could
 * not have written. A column an event queued before it existed does not carry
 * is left out, never sent as its default: the server keeps what it holds,
 * which may be what another device wrote since (a photo, a receipt), and a new
 * row takes the server's default. Every column the server has no default for
 * was there from the table's first migration, so every event carries it.
 *
 * `unpulled` names the columns a migration added before the pull after it
 * finished: a row holding such a column's empty value may hold it only
 * because the device has not pulled the row since, so it is left out too.
 */
export function toServerRow(
  table: SyncedTableName,
  payload: Record<string, unknown>,
  owner: string,
  unpulled: ReadonlySet<string> = new Set(),
): Record<string, unknown> | null {
  const columns = COLUMNS.get(table)!;
  if (Object.keys(payload).some((key) => !columns.has(key)) || !isUuidShaped(payload.id)) return null;
  const out: Record<string, unknown> = {};
  for (const [name, column] of columns) {
    if (!(name in payload)) {
      if (column.notNull && column.empty == null) return null;
      continue;
    }
    const value = payload[name];
    if (!fits(column, value)) return null;
    const sent = asSent(column, value);
    if (unpulled.has(name) && (sent ?? null) === column.empty) continue;
    out[name] = sent;
  }
  if (Number(out.tombstone_version) < 0) return null;
  if (isPersonal(table)) out.user_id = owner;
  return byRules(table, payload, out);
}

/** A number the server takes; anything else throws, as `JSON.parse` does, since JSON would send NaN as null and "" as 0. */
function decimal(value: unknown): number {
  const number = Number(value);
  if (String(value).trim() === "" || !Number.isFinite(number)) throw new Error("not a number");
  return number;
}

/** `RULES` on a row on its way out: null for one the app refuses, or a document that will not parse. */
function byRules(table: SyncedTableName, payload: Record<string, unknown>, out: Record<string, unknown>): Record<string, unknown> | null {
  if (RULES.accepts?.(table, payload, "push") === false) return null;
  for (const [name, codec] of Object.entries(codecsOf(table))) {
    if (out[name] == null) continue;
    try {
      out[name] = codec === "decimal" ? decimal(out[name]) : JSON.parse(String(out[name]));
    } catch {
      return null;
    }
  }
  return out;
}

/** Postgres answers `…00.123456+00:00`; the device writes and compares `…00.123Z`. */
function canonicalTimestamp(table: SyncedTableName, value: unknown): unknown {
  if (value == null) return value;
  const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(parsed)) throw new Error(`pull ${table}: invalid server timestamp`);
  return new Date(parsed).toISOString();
}

const codecsOf = (table: SyncedTableName): Readonly<Record<string, "decimal" | "json">> => RULES.codecs?.[table] ?? {};

/** Whose a server row says it is; `owner` for a table whose rows name nobody. */
function holderOf(table: SyncedTableName, raw: Record<string, unknown>, owner: string): unknown {
  if (isPersonal(table)) return raw.user_id;
  return OWNER_COLUMN ? raw[OWNER_COLUMN] : owner;
}

/** A server number or document as the device stores it: text. */
function stored(codec: "decimal" | "json" | undefined, value: unknown): unknown {
  if (value == null || !codec) return value;
  return codec === "decimal" ? String(value) : typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * A pulled or acknowledged row in the shape SQLite stores, or a throw that
 * keeps the whole page from landing. A column the device does not have — the
 * person's id, one a newer server added — is dropped; the
 * id becomes the pull's keyset cursor, so its shape is checked.
 */
export function toLocalRow(table: SyncedTableName, raw: Record<string, unknown>, owner: string): Record<string, unknown> {
  if (holderOf(table, raw, owner) !== owner) throw new Error(`pull ${table}: another owner's row`);
  if (!isUuidShaped(raw.id) || typeof raw.updated_at !== "string") throw new Error(`pull ${table}: invalid server row`);
  const codecs = codecsOf(table);
  const out: Record<string, unknown> = {};
  for (const [name, column] of COLUMNS.get(table)!) {
    if (!(name in raw)) continue;
    // Every `_at` column is a timestamptz on the server.
    const value = name.endsWith("_at") ? canonicalTimestamp(table, raw[name]) : stored(codecs[name], raw[name]);
    if (!fits(column, value) || (column.kind === "boolean" && typeof value === "number")) throw new Error(`pull ${table}: invalid ${name}`);
    out[name] = typeof value === "boolean" ? Number(value) : value;
  }
  if (Number(out.tombstone_version) < 0) throw new Error(`pull ${table}: invalid tombstone_version`);
  if (RULES.accepts?.(table, out, "pull") === false) throw new Error(`pull ${table}: invalid server data`);
  return out;
}
