/**
 * The engine's core under an app's own rules (`RULES` in `src/parts/sync-parts.ts`) and an owner column, over a
 * schema of its own: every member runs it alike, whatever its tables, so a rule no member of its own gives is
 * still pinned in each.
 */

import { DatabaseSync } from "node:sqlite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CloudCore, type Row } from "./cloud-core";

const harness = vi.hoisted(() => ({ db: null as DatabaseSync | null, client: null as unknown }));

vi.mock("../../src/kit/db/client", async () => (await import("../helpers")).sqliteClientMock(() => harness.db!));
vi.mock("../../src/kit/sync/supabase", () => ({ getSupabase: () => harness.client }));
vi.mock("../../src/kit/services/kv", () => ({ kv: { get: async () => null, set: async () => {}, remove: async () => {} } }));
vi.mock("expo-constants", () => ({ default: { expoConfig: null } }));
vi.mock("../../src/parts/schema", async () => {
  const { integer, sqliteTable, text } = await import("drizzle-orm/sqlite-core");
  // The member's own schema for the kit's tables (outbox, dead letters), but tables of the test's own to sync.
  const actual = await vi.importActual<object>("../../src/parts/schema");
  const synced = () => ({
    id: text("id").primaryKey(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    tombstoneVersion: integer("tombstone_version").notNull().default(0),
    userId: text("user_id").notNull(),
  });
  const parents = sqliteTable("parents", { ...synced(), kind: text("kind").notNull(), rate: text("rate"), doc: text("doc") });
  const children = sqliteTable("children", { ...synced(), parentId: text("parent_id").notNull() });
  return { ...actual, SYNCED_TABLES: { parents, children }, SERVER_KEYS: { parents: ["id"], children: ["id"] }, UNPULLED: "unpulled:", FILE_TABLES: ["photos"] };
});
vi.mock("../../src/parts/write-parts", () => ({
  shapeWrite: (_table: string, row: Record<string, unknown>) => row,
  asStored: (_table: string, row: Record<string, unknown>) => row,
  unmade: (_table: string, row: Record<string, unknown>) => row,
  SERVER_STAMPED: [],
  ASKS_THE_PERSON: "1",
  LOCAL_TABLES: ["photos"],
  OWNER_COLUMN: "user_id",
}));
vi.mock("../../src/parts/sync-parts", () => ({
  CONTAINER: { table: "containers", column: "container_id" },
  pulledRows: async () => {},
  RULES: {
    accepts: (_table: string, row: Record<string, unknown>, way: string) => row.kind !== `bad-${way}`,
    codecs: { parents: { rate: "decimal", doc: "json" } },
    order: (_table: string, a: Record<string, unknown>, b: Record<string, unknown>) => String(a.kind).localeCompare(String(b.kind)),
    behind: {
      sql: "SELECT row_id FROM sync_dead_letters WHERE reason = 'refused' AND table_name = 'parents'",
      holds: (table: string, row: Record<string, unknown>) => table === "parents" && row.kind === "cash",
    },
    madeAfresh: false,
  },
}));

const { FROM_START, prefetch, pullTable, pushTable, sessionEpoch } = await import("../../src/kit/sync/engine");
const { purgeOwnPhotos, sendPendingPhotos, unsentPhotoCount } = await import("../../src/kit/sync/photos");
const { dismissDeadLetter, retryDeadLetter } = await import("../../src/kit/sync/dead-letters");

/** This file's tables, which no member's `SyncedTableName` names. */
const PARENTS = "parents" as never;
const CHILDREN = "children" as never;

const SYNC = "id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, tombstone_version INTEGER NOT NULL DEFAULT 0, user_id TEXT NOT NULL";
const DDL = [
  "CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL, row_id TEXT NOT NULL, op TEXT NOT NULL DEFAULT 'upsert', payload TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)",
  "CREATE TABLE sync_state (table_name TEXT PRIMARY KEY, last_pulled_at TEXT NOT NULL)",
  "CREATE TABLE sync_dead_letters (id INTEGER PRIMARY KEY AUTOINCREMENT, outbox_id INTEGER NOT NULL UNIQUE, table_name TEXT NOT NULL, row_id TEXT NOT NULL, payload TEXT NOT NULL, reason TEXT NOT NULL, quarantined_at TEXT NOT NULL)",
  "CREATE TABLE photos (id TEXT PRIMARY KEY, data TEXT NOT NULL, thumb TEXT NOT NULL, created_at TEXT NOT NULL, uploaded_at TEXT)",
  `CREATE TABLE parents (${SYNC}, kind TEXT NOT NULL, rate TEXT, doc TEXT)`,
  `CREATE TABLE children (${SYNC}, parent_id TEXT NOT NULL)`,
];

class Cloud extends CloudCore {
  /** Ids the server refuses, as a policy would. */
  readonly refuse = new Set<string>();
  /** Whether a read sees another owner's rows, as a broken policy would. */
  seesAll = false;
  constructor() {
    super({ tables: ["parents", "children"] });
    this.user = "me";
  }
  protected override keyColumns(): string[] {
    return ["id"];
  }
  protected override refused(table: string, row: Row, next: Row, old: Row | undefined, uid: string): boolean {
    return this.refuse.has(String(next.id)) || super.refused(table, row, next, old, uid);
  }
  protected override violates(_table: string, next: Row): boolean {
    return next.kind === "bad-check";
  }
  protected override visible(table: string, row: Row, uid: string): boolean {
    return this.seesAll || super.visible(table, row, uid);
  }
  put(table: string, row: Row): void {
    this.tables.get(table)!.set(String(row.id), { created_at: AT, updated_at: "2030-01-01T00:00:00.000000+00:00", deleted_at: null, tombstone_version: 0, user_id: "me", ...row });
  }
}

const AT = "2026-01-01T00:00:00.000Z";
const id = (n: number) => `019f6bba-2c65-7ea8-a6c9-96d8911550${String(n).padStart(2, "0")}`;
const row = (n: number, fields: Record<string, unknown>) => ({ id: id(n), created_at: AT, updated_at: AT, deleted_at: null, tombstone_version: 0, user_id: "me", ...fields });

function queue(table: string, ...rows: Record<string, unknown>[]): number {
  for (const queued of rows) {
    harness.db!.prepare("INSERT INTO outbox (table_name, row_id, payload, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?)").run(table, String(queued.id), JSON.stringify(queued), `${Math.random()}`, AT);
  }
  return Number((harness.db!.prepare("SELECT MAX(id) AS id FROM outbox").get() as { id: number }).id);
}

const all = (sql: string) => harness.db!.prepare(sql).all().map((found) => ({ ...found }));

let cloud: Cloud;
let supabase: SupabaseClient;

beforeEach(() => {
  harness.db = new DatabaseSync(":memory:");
  for (const statement of DDL) harness.db.exec(statement);
  cloud = new Cloud();
  supabase = cloud.client() as unknown as SupabaseClient;
});

describe("the push under an app's rules", () => {
  it("keeps a delete the device never saw when the app makes no row afresh", async () => {
    cloud.put("parents", { id: id(9), kind: "x", deleted_at: AT, tombstone_version: 1 });
    const ceiling = queue("parents", row(9, { kind: "x", created_at: "2026-02-01T00:00:00.000Z" }));

    await pushTable(supabase, PARENTS, "me", ceiling, sessionEpoch.start("me"));

    expect(all("SELECT deleted_at, tombstone_version FROM parents")).toEqual([{ deleted_at: AT, tombstone_version: 1 }]);
    expect(all("SELECT id FROM outbox"), "not sent again").toEqual([]);
    expect(cloud.rows("parents").map((held) => held.deleted_at)).toEqual([AT]);
  });

  it("checks, converts and orders each row, and sets aside what it may not send", async () => {
    const ceiling = queue(
      "parents",
      row(1, { kind: "b", rate: "1.50", doc: '{"a":1}' }),
      row(2, { kind: "a", rate: null, doc: null }),
      row(3, { kind: "bad-push" }),
      row(4, { kind: "c", doc: "{" }),
      row(5, { kind: "d", user_id: "them" }),
      row(6, { kind: "e", rate: "abc" }),
      row(7, { kind: "f", rate: " " }),
      { ...row(8, {}), kind: undefined },
      row(9, { kind: "g", tombstone_version: -1 }),
    );
    const reasons = await pushTable(supabase, PARENTS, "me", ceiling, sessionEpoch.start("me"));
    expect([...reasons].sort()).toEqual(["invalid_row", "wrong_user"]);
    expect(cloud.rows("parents").map(({ id: sent, rate, doc }) => [sent, rate, doc]), "in the app's order, as the server holds them").toEqual([
      [id(2), null, null],
      [id(1), 1.5, { a: 1 }],
    ]);
    expect(all("SELECT row_id, reason FROM sync_dead_letters ORDER BY row_id")).toEqual([
      { row_id: id(3), reason: "invalid_row" },
      { row_id: id(4), reason: "invalid_row" },
      { row_id: id(5), reason: "wrong_user" },
      { row_id: id(6), reason: "invalid_row" },
      { row_id: id(7), reason: "invalid_row" },
      { row_id: id(8), reason: "invalid_row" },
      { row_id: id(9), reason: "invalid_row" },
    ]);
    expect(all("SELECT id, rate, doc FROM parents ORDER BY id"), "the answer stored as text").toEqual([
      { id: id(1), rate: "1.5", doc: '{"a":1}' },
      { id: id(2), rate: null, doc: null },
    ]);
    expect(all("SELECT id FROM outbox")).toEqual([]);
  });

  it("keeps a row of a refused kind, and every row naming it, queued while one of the kind waits aside", async () => {
    harness.db!.prepare("INSERT INTO sync_dead_letters (outbox_id, table_name, row_id, payload, reason, quarantined_at) VALUES (99, 'parents', ?, '{}', 'refused', ?)").run(id(9), AT);
    queue("parents", row(1, { kind: "cash" }), row(2, { kind: "n" }));
    const ceiling = queue("children", row(3, { parent_id: id(1) }), row(4, { parent_id: id(2) }));
    const held = new Set<string>();
    await pushTable(supabase, PARENTS, "me", ceiling, sessionEpoch.start("me"), held);
    await pushTable(supabase, CHILDREN, "me", ceiling, sessionEpoch.capture("me")!, held);
    expect([...held]).toEqual([id(1), id(3)]);
    expect([...cloud.rows("parents"), ...cloud.rows("children")].map(({ id: sent }) => sent)).toEqual([id(2), id(4)]);
    expect(all("SELECT row_id FROM outbox ORDER BY id"), "still to send").toEqual([{ row_id: id(1) }, { row_id: id(3) }]);
  });

  it("holds the rest of a refused batch's kind once one of it is refused", async () => {
    cloud.refuse.add(id(1));
    const ceiling = queue("parents", row(3, { kind: "n" }), row(1, { kind: "cash" }), row(2, { kind: "cash" }));
    const held = new Set<string>();
    await pushTable(supabase, PARENTS, "me", ceiling, sessionEpoch.start("me"), held);
    expect(cloud.requests).toEqual(["upsert parents", "upsert parents", "upsert parents"]);
    expect(cloud.rows("parents").map(({ id: sent }) => sent)).toEqual([id(3)]);
    expect([...held]).toEqual([id(2)]);
    expect(all("SELECT row_id, reason FROM sync_dead_letters")).toEqual([{ row_id: id(1), reason: "refused" }]);
    expect(all("SELECT row_id FROM outbox")).toEqual([{ row_id: id(2) }]);
  });

  it("asks the server once for a batch generations ahead, and sends each row again at its own generation", async () => {
    cloud.put("parents", { id: id(1), kind: "a", tombstone_version: 1 });
    cloud.put("parents", { id: id(2), kind: "b" });
    cloud.put("parents", { id: id(3), kind: "c", tombstone_version: 1, deleted_at: "2030-01-01T00:00:00.000000+00:00" });
    const ceiling = queue(
      "parents",
      row(1, { kind: "a", tombstone_version: 3 }),
      row(2, { kind: "b", tombstone_version: 2 }),
      row(3, { kind: "c", tombstone_version: 1 }),
    );
    await pushTable(supabase, PARENTS, "me", ceiling, sessionEpoch.start("me"));
    expect(cloud.requests).toEqual(["upsert parents", "select parents", "upsert parents"]);
    expect(all("SELECT id, tombstone_version, deleted_at FROM parents ORDER BY id"), "a restore at the server's generation lands").toEqual([
      { id: id(1), tombstone_version: 1, deleted_at: null },
      { id: id(2), tombstone_version: 0, deleted_at: null },
      { id: id(3), tombstone_version: 1, deleted_at: null },
    ]);
  });

  it("sends a batch refused for a check row by row, asking its generation only where the server refuses that way", async () => {
    const ceiling = queue("parents", row(1, { kind: "a" }), row(2, { kind: "bad-check" }));
    await pushTable(supabase, PARENTS, "me", ceiling, sessionEpoch.start("me"));
    expect(cloud.requests).toEqual(["upsert parents", "select parents", "upsert parents", "upsert parents", "select parents"]);
    expect(all("SELECT row_id, reason FROM sync_dead_letters")).toEqual([{ row_id: id(2), reason: "refused" }]);
  });
});

it("retries a set-aside row for its owner, mended, only where the push would take it", async () => {
  const kinds: [number, string, string][] = [[1, "a", "me"], [2, "a", "them"], [3, "bad-push", "me"], [4, "mend", "me"], [5, "bad-push", "them"]];
  for (const [n, kind, owner] of kinds) {
    harness.db!.prepare("INSERT INTO parents (id, created_at, updated_at, user_id, kind) VALUES (?, ?, ?, ?, ?)").run(id(n), AT, AT, owner, kind);
    harness.db!.prepare("INSERT INTO sync_dead_letters (outbox_id, table_name, row_id, payload, reason, quarantined_at) VALUES (?, 'parents', ?, '{}', 'refused', ?)").run(n, id(n), AT);
  }
  const repair = async (_table: string, found: Record<string, unknown>) => (found.kind === "mend" ? { ...found, kind: "mended" } : found);
  const outcomes = [];
  for (const [n] of kinds.slice(0, 4)) outcomes.push(await retryDeadLetter(n, { owner: "me", repair }));
  // Named by no owner, a retry checks neither whose the row is nor what the push would take.
  outcomes.push(await retryDeadLetter(5));
  expect(outcomes).toEqual(["requeued", "missing", "unrepairable", "requeued", "requeued"]);
  expect(all("SELECT row_id FROM outbox ORDER BY id")).toEqual([{ row_id: id(1) }, { row_id: id(4) }, { row_id: id(5) }]);
  expect(all("SELECT kind FROM parents WHERE id = '" + id(4) + "'")).toEqual([{ kind: "mended" }]);
  expect(all("SELECT row_id FROM sync_dead_letters ORDER BY id")).toEqual([{ row_id: id(2) }, { row_id: id(3) }]);
  expect([await dismissDeadLetter(2), await dismissDeadLetter(2)], "a letter forgotten once is gone").toEqual([true, false]);
});

it("sends, counts and purges no photo, and reads no photos table, where no row names one", async () => {
  harness.db!.exec("DROP TABLE photos");
  harness.client = supabase;
  await sendPendingPhotos(supabase, new AbortController().signal);
  expect(await unsentPhotoCount()).toBe(0);
  await purgeOwnPhotos();
  harness.client = null;
  expect(cloud.requests).toEqual([]);
});

describe("the pull under an app's rules", () => {
  const pull = (token = sessionEpoch.start("me")) =>
    pullTable(supabase, PARENTS, FROM_START, "me", token, prefetch([PARENTS], () => FROM_START, supabase, token).get(PARENTS)!);

  it("stores the server's numbers and documents as text, and counts what replaced a row the device showed", async () => {
    harness.db!.prepare("INSERT INTO parents (id, created_at, updated_at, user_id, kind) VALUES (?, ?, ?, 'me', 'a')").run(id(1), AT, AT);
    cloud.put("parents", { id: id(1), kind: "a", rate: 2.5, doc: { b: 2 } });
    cloud.put("parents", { id: id(2), kind: "b", doc: '{"c":3}' });
    expect(await pull()).toBe(1);
    expect(all("SELECT id, rate, doc FROM parents ORDER BY id")).toEqual([
      { id: id(1), rate: "2.5", doc: '{"b":2}' },
      { id: id(2), rate: null, doc: '{"c":3}' },
    ]);
  });

  it("stops at another owner's row, a row the app refuses, or one landing on another owner's row here", async () => {
    cloud.seesAll = true;
    cloud.put("parents", { id: id(1), kind: "a", user_id: "them" });
    await expect(pull()).rejects.toThrow("pull parents: another owner's row");
    cloud.put("parents", { id: id(1), kind: "bad-pull" });
    await expect(pull()).rejects.toThrow("pull parents: invalid server data");
    cloud.put("parents", { id: id(1), kind: "a", deleted_at: 5 });
    await expect(pull(), "a timestamp that is not text").rejects.toThrow("pull parents: invalid server timestamp");
    cloud.put("parents", { id: id(1), kind: "a" });
    harness.db!.prepare("INSERT INTO parents (id, created_at, updated_at, user_id, kind) VALUES (?, ?, ?, 'them', 'a')").run(id(1), AT, AT);
    await expect(pull()).rejects.toThrow("pull parents: local ownership conflict");
  });
});
