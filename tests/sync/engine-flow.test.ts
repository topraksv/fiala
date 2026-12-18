/**
 * The engine's flows end to end, whatever a member's own tables: two devices of one person, each a real SQLite
 * database under the real write layer, through the kit's push, pull, photos and scheduler, against `CloudCore`'s
 * server. Only the network is a stand-in. Every member runs it alike, so a flow the core owns is pinned once, not
 * once per app; what an app adds on top (its table order, its probe, its memberships) is pinned in its own tests.
 *
 * The rule the outbox keeps: a row leaves it only when the server has said it has it, under the session that sent it.
 */

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { DatabaseSync as Database } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CloudCore, PHOTOS, type Row } from "./cloud-core";

const harness = vi.hoisted(() => ({ db: null as DatabaseSync | null, client: null as unknown, version: "1.4.1", update: "SELECT 1" }));

vi.mock("../../src/kit/db/client", async () => {
  const { drizzle } = await import("drizzle-orm/sqlite-proxy");
  const client = (await import("../helpers")).sqliteClientMock(() => harness.db!);
  // The dead letters are read through Drizzle; a member's helper that has no `getDb` is given this one.
  const getDb = () =>
    drizzle(async (sql, params) => {
      const statement = harness.db!.prepare(sql);
      statement.setReturnArrays(true);
      return { rows: statement.all(...(params as never[])) as unknown[] };
    });
  return Object.assign({ getDb }, client);
});
vi.mock("../../src/kit/sync/supabase", () => ({ getSupabase: () => harness.client }));
vi.mock("../../src/kit/services/kv", () => ({ kv: { get: async () => null, set: async () => {}, remove: async () => {} } }));
// The update's own migration is the test's; what `migrateDb` does after any is the code's.
vi.mock("../../src/db/migrations/migrations", () => ({ default: { journal: { entries: [{ idx: 0, when: 1, tag: "update" }] }, migrations: { get m0000() { return harness.update; } } } }));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { version: harness.version };
    },
  },
}));
vi.mock("../../src/parts/schema", async () => {
  const { integer, sqliteTable, text } = await import("drizzle-orm/sqlite-core");
  // The member's own schema for the kit's tables (outbox, dead letters), but tables of the test's own to sync: a
  // personal one, kept by its person, and one kept by the container it belongs to; both may name a photo.
  const actual = await vi.importActual<object>("../../src/parts/schema");
  const synced = () => ({
    id: text("id").primaryKey(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    tombstoneVersion: integer("tombstone_version").notNull().default(0),
  });
  const parents = sqliteTable("parents", { ...synced(), name: text("name").notNull(), photoId: text("photo_id"), starred: integer("starred", { mode: "boolean" }).notNull().default(false) });
  const children = sqliteTable("children", { ...synced(), parentId: text("parent_id").notNull(), name: text("name").notNull(), photoId: text("photo_id") });
  return { ...actual, SYNCED_TABLES: { parents, children }, SERVER_KEYS: { parents: ["user_id", "id"], children: ["parent_id", "id"] }, UNPULLED: "unpulled:", FILE_TABLES: ["photos"] };
});
vi.mock("../../src/parts/write-parts", () => ({
  shapeWrite: (_table: string, row: Record<string, unknown>) => row,
  asStored: (_table: string, row: Record<string, unknown>) => row,
  unmade: (_table: string, row: Record<string, unknown>) => row,
  SERVER_STAMPED: [],
  ASKS_THE_PERSON: "1",
  LOCAL_TABLES: ["photos"],
  OWNER_COLUMN: null,
}));
// An app with no rules of its own, as gital and fiala are.
vi.mock("../../src/parts/sync-parts", () => ({ CONTAINER: { table: "parents", column: "parent_id" }, pulledRows: async () => {}, RULES: {} }));

const { dismissDeadLetter, readDeadLetters, retryDeadLetter } = await import("../../src/kit/sync/dead-letters");
const { FROM_START, prefetch, pullTable, pushTable, releaseUnpulled, sessionEpoch } = await import("../../src/kit/sync/engine");
const { fetchMissingPhotos, purgeOwnPhotos, refusedFiles, sweepUnnamedPhotos, unsentPhotoCount } = await import("../../src/kit/sync/photos");
const { scheduler } = await import("../../src/kit/sync/scheduler");
const { pulledOnce, useSyncStatus } = await import("../../src/kit/sync/status");
const { parsePullCursor } = await import("../../src/kit/sync/merge-policy");
const { deleteRows, editRow, findRow, pendingOutboxCount, undoRows, writeRows } = await import("../../src/kit/db/mutations");
const { getSqliteAsync } = await import("../../src/kit/db/client");
const { migrateDb } = await import("../../src/kit/db/migrate");
const { tr } = await import("../../src/i18n/tr");

/** This file's tables, which no member's `SyncedTableName` names. */
const PARENTS = "parents" as never;
const CHILDREN = "children" as never;
const TABLES = [PARENTS, CHILDREN];

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const SYNC = "id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, tombstone_version INTEGER NOT NULL DEFAULT 0";
const DDL = [
  "CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL, row_id TEXT NOT NULL, op TEXT NOT NULL DEFAULT 'upsert', payload TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)",
  "CREATE TABLE sync_state (table_name TEXT PRIMARY KEY, last_pulled_at TEXT NOT NULL)",
  "CREATE TABLE sync_dead_letters (id INTEGER PRIMARY KEY AUTOINCREMENT, outbox_id INTEGER NOT NULL UNIQUE, table_name TEXT NOT NULL, row_id TEXT NOT NULL, payload TEXT NOT NULL, reason TEXT NOT NULL, quarantined_at TEXT NOT NULL)",
  "CREATE TABLE photos (id TEXT PRIMARY KEY, data TEXT NOT NULL, thumb TEXT NOT NULL, created_at TEXT NOT NULL, uploaded_at TEXT)",
  `CREATE TABLE parents (${SYNC}, name TEXT NOT NULL, photo_id TEXT, starred INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE children (${SYNC}, parent_id TEXT NOT NULL, name TEXT NOT NULL, photo_id TEXT)`,
];

class Cloud extends CloudCore {
  constructor() {
    super({ tables: ["parents", "children"], container: "parent_id", buckets: { photos: { ...PHOTOS, tables: ["parents", "children"] } } });
    this.user = ME;
  }
  /** Moves the server's clock past a pull's overlap, so only a cursor moved back reads what came before. */
  later(ms: number): void {
    this.clock += ms * 1000;
  }
  // A parent is its person's; a child is whoever reaches its parent's.
  protected override keyColumns(table: string): string[] {
    return table === "children" ? ["parent_id", "id"] : ["user_id", "id"];
  }
  protected override refused(table: string, _row: Row, next: Row, _old: Row | undefined, uid: string): boolean {
    return table === "parents" && next.user_id !== uid;
  }
  /** A name of more than 200 characters: the server's check constraint. */
  protected override violates(_table: string, next: Row): boolean {
    return String(next.name ?? "").length > 200;
  }
  protected override visible(table: string, row: Row, uid: string): boolean {
    return table === "children" || row.user_id === uid;
  }
  protected override writable(table: string, row: Row, uid: string): boolean {
    return table === "children" || row.user_id === uid;
  }
}

/** The kit's scheduler over the kit's push and pull, in the order of these two tables. */
const flow = scheduler({
  push: async (supabase, userId, token, ceiling) => {
    for (const table of TABLES) await pushTable(supabase, table, userId, ceiling, token);
  },
  pull: async (supabase, userId, token) => {
    const sqlite = await getSqliteAsync();
    const stored = await sqlite.getAllAsync<{ table_name: string; last_pulled_at: string }>("SELECT table_name, last_pulled_at FROM sync_state");
    const cursors = new Map(stored.map((row) => [row.table_name, parsePullCursor(row.last_pulled_at)]));
    const cursorFor = (table: string) => cursors.get(table) ?? FROM_START;
    const pages = prefetch(TABLES, cursorFor, supabase, token);
    for (const table of TABLES) await pullTable(supabase, table, cursorFor(table), userId, token, pages.get(table)!);
    await releaseUnpulled();
  },
  settle: async (supabase, _userId, token) => {
    await fetchMissingPhotos(supabase, token.signal);
    await sweepUnnamedPhotos(supabase, token.signal);
  },
});

let cloud: Cloud;
let devices: { A: DatabaseSync; B: DatabaseSync };

beforeEach(() => {
  cloud = new Cloud();
  harness.client = cloud.client();
  harness.version = "1.4.1";
  harness.update = "SELECT 1";
  devices = { A: new Database(":memory:"), B: new Database(":memory:") };
  for (const device of Object.values(devices)) for (const statement of DDL) device.exec(statement);
  useSyncStatus.getState().set({ state: "idle", error: null, lastSyncAt: null });
});

/** Work on one device, its sync session open for the length of it, as the app holds one while signed in. A and B are one person's. */
async function on<T>(device: keyof typeof devices, work: () => Promise<T>): Promise<T> {
  harness.db = devices[device];
  cloud.user = ME;
  flow.startSyncSession(ME);
  try {
    return await work();
  } finally {
    await flow.stopSyncSession();
  }
}

const sync = () => flow.syncNow(ME);
const id = (n: number) => `019f6bba-2c65-7ea8-a6c9-${String(n).padStart(12, "0")}`;
const BIG = "x".repeat(201);
/** A JPEG as far as its first bytes go, which is as far as anything here reads. */
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64")}`;
const DAY = 86_400_000;

const all = (sql: string, ...args: (string | number | null)[]) => harness.db!.prepare(sql).all(...args).map((found) => ({ ...found }));
const names = () => all("SELECT name FROM parents WHERE deleted_at IS NULL ORDER BY name").map((found) => found.name);
const serverRow = (n: number, table = "parents") => cloud.rows(table).find((found) => found.id === id(n));
const put = (n: number, fields: Record<string, unknown> = {}, table = PARENTS) => writeRows([{ table, row: { id: id(n), name: "Market", ...fields } }]);
const edit = async (n: number, patch: Record<string, unknown>, table = PARENTS) => writeRows(editRow(table, (await findRow(table, id(n)))!, patch));
const deleteAndRestore = async (n: number) => undoRows((await deleteRows(PARENTS, [id(n)]))!);
/** A row naming a photo, and the photo's two copies, made on the device in hand; the photo's id. */
async function scan(n: number, name: string): Promise<string> {
  // Fresh ids: the engine remembers, for the launch, the photos Storage had none of.
  const photo = randomUUID();
  harness.db!.prepare("INSERT INTO photos (id, data, thumb, created_at) VALUES (?, ?, ?, ?)").run(photo, JPEG, JPEG, new Date().toISOString());
  await put(n, { name, photoId: photo });
  return photo;
}
const asked = (before: number, kind: string) => cloud.requests.slice(before).filter((request) => request.startsWith(kind));
const uploaded = (photo: string) => all("SELECT uploaded_at FROM photos WHERE id = ?", photo)[0]!.uploaded_at;
const photosHeld = () => all("SELECT id, data, thumb FROM photos");
const letter = (outboxId: number, table: string, row: string, reason = "refused") =>
  harness.db!.prepare("INSERT INTO sync_dead_letters (outbox_id, table_name, row_id, payload, reason, quarantined_at) VALUES (?, ?, ?, '{}', ?, '2026-09-30T14:27:31.000Z')").run(outboxId, table, row, reason);

describe("two devices of one person", () => {
  it("settles two edits on the server's clock: the later write wins on both", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
    });
    await on("B", sync);
    await on("A", async () => {
      await edit(1, { name: "Pazar" });
      await sync();
    });
    await on("B", async () => {
      await edit(1, { name: "Bakkal" });
      await sync();
      expect(names()).toEqual(["Bakkal"]);
    });
    await on("A", async () => {
      await sync();
      expect(names()).toEqual(["Bakkal"]);
    });
  });

  it("keeps a delete over an edit from a device that never saw it", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
    });
    await on("B", sync);
    await on("A", async () => {
      await deleteRows(PARENTS, [id(1)]);
      await sync();
    });
    await on("B", async () => {
      await edit(1, { starred: true });
      await sync();
      expect(names(), "the stale edit did not bring it back").toEqual([]);
      expect(await pendingOutboxCount()).toBe(0);
    });
    expect(serverRow(1)).toMatchObject({ tombstone_version: 1 });
    expect(serverRow(1)?.deleted_at).not.toBeNull();
  });

  it("pulls a row that committed late, at its table's next change", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
    });
    await on("B", sync);
    cloud.insertLate("parents", { user_id: ME, id: id(99), name: "Geç", photo_id: null, starred: false }, 400);
    await on("A", async () => {
      await edit(1, { name: "Pazar" });
      await sync();
    });
    await on("B", async () => {
      await sync();
      expect(names()).toEqual(["Geç", "Pazar"]);
    });
  });

  it("pulls one container and what is in it, moving no cursor", async () => {
    await on("A", async () => {
      await put(1, { name: "Market" });
      await put(2, { name: "Pazar" });
      await put(3, { name: "içinde", parentId: id(1) }, CHILDREN);
      await put(4, { name: "dışında", parentId: id(2) }, CHILDREN);
      await sync();
    });
    await on("B", async () => {
      const token = sessionEpoch.capture(ME)!;
      const supabase = harness.client as never;
      const pages = prefetch(TABLES, () => FROM_START, supabase, token, id(1));
      await pullTable(supabase, PARENTS, FROM_START, ME, token, pages.get(PARENTS)!, id(1));
      await pullTable(supabase, CHILDREN, FROM_START, ME, token, pages.get(CHILDREN)!, id(1));
      expect(names(), "the container itself, not its sibling").toEqual(["Market"]);
      expect(all("SELECT name FROM children"), "its child, not another container's").toEqual([{ name: "içinde" }]);
      expect(all("SELECT table_name FROM sync_state"), "a joined container is not this table's whole pull").toEqual([]);
    });
  });

  it("pulls a table longer than one page", async () => {
    const rows = Array.from({ length: 1001 }, (_, at) => ({ table: PARENTS, row: { id: id(at + 1), name: `ürün ${at}`, starred: true } }));
    await on("A", async () => {
      await writeRows(rows);
      expect(await sync()).toBe(true);
    });
    await on("B", async () => {
      expect(await sync()).toBe(true);
      expect(all("SELECT COUNT(*) AS n, MIN(starred) AS starred FROM parents")).toEqual([{ n: 1001, starred: 1 }]);
    });
  });

  // One statement stamps every row it writes with one now(); a cursor cut to the millisecond matched them all again.
  it("pulls past a full page of rows one statement stamped", async () => {
    const at = "2030-01-01T00:00:00.123456+00:00";
    for (let n = 0; n < 1001; n++) {
      const row = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      cloud.tables.get("parents")!.set(`${ME}|${row}`, { user_id: ME, id: row, name: `ürün ${n}`, starred: false, photo_id: null, created_at: at, updated_at: at, deleted_at: null, tombstone_version: 0 });
    }
    const outcome = await on("A", () => Promise.race([sync(), new Promise((resolve) => setTimeout(() => resolve("still pulling"), 3000))]));
    expect(outcome).toBe(true);
    expect(cloud.requests.filter((request) => request === "select parents")).toHaveLength(2);
    expect(all("SELECT COUNT(*) AS n FROM parents")).toEqual([{ n: 1001 }]);
  });

  it("says a device signed in again has nothing only once its first pull has answered", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
    });
    useSyncStatus.getState().set({ state: "idle", error: null, lastSyncAt: null });
    await on("B", async () => {
      expect(names()).toEqual([]);
      expect(pulledOnce(useSyncStatus.getState()), "an empty copy before the pull is not an empty account").toBe(false);
      await sync();
      expect(pulledOnce(useSyncStatus.getState())).toBe(true);
      expect(names()).toEqual(["Market"]);
      expect(useSyncStatus.getState()).toMatchObject({ state: "idle", error: null });
      expect(useSyncStatus.getState().lastSyncAt).not.toBeNull();
    });
    useSyncStatus.getState().set({ state: "error", error: "offline", lastSyncAt: null });
    expect(pulledOnce(useSyncStatus.getState()), "a pull that failed says what the device holds").toBe(true);
  });
});

describe("what the server will not take", () => {
  it("sets a refused row aside and sends the rest of its batch", async () => {
    await on("A", async () => {
      await put(1);
      await put(2, { name: BIG });
      expect(await sync()).toBe(true);
      expect(cloud.rows("parents").map((found) => found.name)).toEqual(["Market"]);
      expect(await pendingOutboxCount(), "set aside, it is still nowhere but here").toBe(1);
      expect(await readDeadLetters(), "named as the person wrote it").toMatchObject([{ tableName: "parents", reason: "refused", subject: BIG }]);
      expect(useSyncStatus.getState()).toMatchObject({ state: "attention", error: null });
    });
  });

  it("sends a delete taken back, or made twice, before either reached the server", async () => {
    await on("A", async () => {
      await put(1, { name: "süt" });
      await put(2, { name: "elma" });
      await sync();
      // Only the newest event of a row is sent, so the server never sees the generation these moved through.
      await deleteAndRestore(1);
      await deleteAndRestore(2);
      await deleteRows(PARENTS, [id(2)]);
      expect(await sync()).toBe(true);
      expect(await readDeadLetters()).toEqual([]);
      expect(serverRow(1)).toMatchObject({ deleted_at: null, tombstone_version: 0 });
      expect(serverRow(2)).toMatchObject({ tombstone_version: 1 });
      expect(serverRow(2)?.deleted_at).not.toBeNull();
      expect(names()).toEqual(["süt"]);

      // The device is back at the server's generation, so its next write is taken at once.
      const before = cloud.requests.length;
      await edit(1, { name: "yoğurt" });
      await sync();
      expect(asked(before, "upsert parents"), "no refusal to work around").toHaveLength(1);
      expect(serverRow(1)?.name).toBe("yoğurt");
    });
  });

  it("does not bring back, by stepping down, a row another device deleted", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
    });
    await on("B", async () => {
      await sync();
      await deleteRows(PARENTS, [id(1)]);
      await sync();
    });
    await on("A", async () => {
      // Offline, A never saw B's delete, and took back its own twice.
      await deleteAndRestore(1);
      await deleteAndRestore(1);
      await sync();
      expect(serverRow(1)?.deleted_at, "B's delete stands").not.toBeNull();
      expect(names()).toEqual([]);
    });
  });

  it("sends again, at the server's generation, a row this device made afresh over a delete it never saw", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
      await deleteRows(PARENTS, [id(1)]);
      await sync();
    });
    await on("B", async () => {
      await put(1, { name: "Yeni" });
      expect(await sync()).toBe(true);
      expect(serverRow(1), "B's add is not lost to A's older delete").toMatchObject({ name: "Yeni", deleted_at: null, tombstone_version: 1 });
      expect(names()).toEqual(["Yeni"]);
      expect(await pendingOutboxCount()).toBe(0);
    });
    await on("A", async () => {
      await sync();
      expect(names()).toEqual(["Yeni"]);
    });
  });

  it("keeps the row queued when the server cannot be asked which generation it holds", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
      await deleteAndRestore(1);
      const release = cloud.hold("upsert parents");
      const running = sync();
      await vi.waitFor(() => expect(cloud.requests.at(-1)).toBe("upsert parents"));
      // The held upsert has met no failure; the question after its refusal does.
      cloud.failures.push({ message: "Failed to fetch" });
      release();
      expect(await running, "the network, not a refusal").toBe(false);
      expect(cloud.requests.at(-1)).toBe("select parents");
      expect(await readDeadLetters()).toEqual([]);
      expect(await pendingOutboxCount()).not.toBe(0);
    });
  });

  it("asks again, row by row, when the server's answer about its generation is empty", async () => {
    await on("A", async () => {
      await put(1);
      await put(2);
      await sync();
      await deleteAndRestore(1);
      await deleteAndRestore(2);
      const release = cloud.hold("select parents");
      const before = cloud.requests.length;
      const running = sync();
      await vi.waitFor(() => expect(cloud.requests.at(-1)).toBe("select parents"));
      // Neither an error nor a row: a reply with nothing in it says nothing of any row's generation.
      cloud.garble = () => null;
      release();
      expect(await running).toBe(true);
      expect(cloud.requests.slice(before, before + 8), "the batch, its empty answer, then each row asked for alone").toEqual([
        ...["upsert parents", "select parents"],
        ...["upsert parents", "select parents", "upsert parents"],
        ...["upsert parents", "select parents", "upsert parents"],
      ]);
      expect([serverRow(1), serverRow(2)]).toMatchObject([{ deleted_at: null, tombstone_version: 0 }, { deleted_at: null, tombstone_version: 0 }]);
      expect(await readDeadLetters()).toEqual([]);
      expect(await pendingOutboxCount()).toBe(0);
    });
  });

  it("takes the server's answer for a write whose outbox line is gone, as nothing newer is queued", async () => {
    await on("A", async () => {
      await put(1);
      const release = cloud.hold("upsert parents");
      const running = sync();
      await vi.waitFor(() => expect(cloud.requests.at(-1)).toBe("upsert parents"));
      harness.db!.exec("DELETE FROM outbox");
      release();
      expect(await running).toBe(true);
      expect(Date.parse(all("SELECT updated_at FROM parents")[0]!.updated_at as string), "stamped by the server's clock").toBe(Date.parse(serverRow(1)!.updated_at as string));
      expect(Date.parse(serverRow(1)!.updated_at as string)).toBeGreaterThan(Date.parse("2029-12-31T00:00:00Z"));
    });
  });

  it("sets aside an event it cannot read, and still sends the others", async () => {
    await on("A", async () => {
      await put(1);
      harness.db!.prepare("INSERT INTO outbox (table_name, row_id, op, payload, idempotency_key, created_at) VALUES ('parents', 'x', 'upsert', '{', 'broken', '2026-09-27')").run();
      await sync();
      expect(cloud.rows("parents")).toHaveLength(1);
      const letters = await readDeadLetters();
      expect(letters).toMatchObject([{ rowId: "x", reason: "malformed_payload", subject: null }]);
      expect(await retryDeadLetter(letters[0]!.id), "no row on the device to send").toBe("missing");
    });
  });

  it("fails the sync and keeps the outbox when the server fails for another reason", async () => {
    await on("A", async () => {
      await put(1);
      await put(2);
      // Two rows in the batch: sent one by one, the second would get through.
      cloud.failures.push({ message: "upstream connect error", code: "XX000" });
      expect(await sync()).toBe(false);
      expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errGeneric });
      expect(cloud.rows("parents")).toEqual([]);

      await put(3, { name: BIG });
      // The batch is refused, and the first row then sent alone meets the network.
      cloud.failures.push({ message: "refused", code: "23502" }, { message: "Failed to fetch" });
      expect(await sync(), "a row sent alone that meets the network, not a refusal").toBe(false);
      expect(await readDeadLetters()).toEqual([]);
      expect(await pendingOutboxCount()).toBe(3);
    });
  });

  it("sends a set-aside row again on a retry, forgets it once a newer version lands, and forgets the clue on a dismiss", async () => {
    await on("A", async () => {
      await put(1, { name: BIG });
      await sync();
      const [first] = await readDeadLetters();
      expect(await retryDeadLetter(first!.id)).toBe("requeued");
      expect(await pendingOutboxCount()).toBe(1);
      await sync();
      expect(await readDeadLetters(), "refused again, set aside again").toMatchObject([{ rowId: id(1), reason: "refused" }]);

      await put(1, { name: "Market" });
      await sync();
      expect(serverRow(1)?.name).toBe("Market");
      expect(await readDeadLetters(), "the version it named is history").toEqual([]);
      expect(useSyncStatus.getState().state).toBe("idle");

      await put(1, { name: "y".repeat(201) });
      await sync();
      const [again] = await readDeadLetters();
      expect(await dismissDeadLetter(again!.id)).toBe(true);
      expect(await readDeadLetters()).toEqual([]);
      expect(all("SELECT id FROM parents WHERE id = ?", id(1)), "the row itself stays").toEqual([{ id: id(1) }]);
      expect(await retryDeadLetter(again!.id)).toBe("missing");
    });
  });

  it("sends what an older version set aside once more after an update, and a refusal of its own only once", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
      // A delete taken back, refused for its generation, set aside with nothing left to send.
      await deleteAndRestore(1);
      harness.db!.prepare("DELETE FROM outbox").run();
      letter(1, "parents", id(1));
      await sync();
      expect(await readDeadLetters(), "this version has had its look").toHaveLength(1);

      harness.version = "1.4.2";
      expect(await sync()).toBe(true);
      expect(await readDeadLetters()).toEqual([]);
      expect(serverRow(1)).toMatchObject({ deleted_at: null, tombstone_version: 0 });
      expect(useSyncStatus.getState().state).toBe("idle");

      await put(2, { name: BIG });
      await sync();
      const before = cloud.requests.length;
      await sync();
      expect(asked(before, "upsert parents"), "not sent on every sync").toEqual([]);
      expect(await readDeadLetters()).toMatchObject([{ reason: "refused" }]);
    });
  });

  it("does not let that retry overwrite what another device wrote since the row was set aside", async () => {
    await on("A", async () => {
      await put(1);
      await sync();
    });
    await on("B", async () => {
      await sync();
      await edit(1, { name: "Bakkal" });
      await sync();
    });
    await on("A", async () => {
      letter(1, "parents", id(1));
      harness.version = "1.4.3";
      await sync();
      expect(await readDeadLetters()).toEqual([]);
      expect(serverRow(1), "pulled before it was requeued").toMatchObject({ name: "Bakkal" });
      expect(names()).toEqual(["Bakkal"]);
    });
  });
});

describe("the session", () => {
  it("sends nothing under another account's session", async () => {
    await on("A", async () => {
      await put(1);
      cloud.user = OTHER;
      expect(await sync()).toBe(false);
      cloud.user = null;
      expect(await sync(), "nor under none").toBe(false);
      expect(asked(0, "upsert")).toEqual([]);
      expect(await pendingOutboxCount()).toBe(1);
      expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errReauth });
    });
  });

  it("keeps everything and says so when the session cannot be read", async () => {
    await on("A", async () => {
      await put(1);
      cloud.sessionFailure = { message: "Failed to fetch" };
      expect(await sync()).toBe(false);
      expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errNetwork });
      expect(await pendingOutboxCount()).toBe(1);
    });
  });

  it("renews an expired token and carries on without asking", async () => {
    await on("A", async () => {
      await put(1);
      cloud.failures.push({ message: "JWT expired", code: "PGRST301" });
      await sync();
      await vi.waitFor(async () => expect(await pendingOutboxCount()).toBe(0));
      expect(useSyncStatus.getState().state).toBe("idle");
    });
  });

  it("renews once, and asks for a sign-in when the renewed token is refused too", async () => {
    await on("A", async () => {
      await put(1);
      cloud.failures.push({ message: "JWT expired", code: "PGRST301" }, { message: "JWT expired", code: "PGRST301" });
      await sync();
      await vi.waitFor(() => expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errReauth }));
      expect(await pendingOutboxCount()).toBe(1);
    });
  });

  it("waits and tries again, asking nothing, when the renewal cannot reach Auth", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await on("A", async () => {
        await put(1);
        cloud.failures.push({ message: "JWT expired", code: "PGRST301" });
        cloud.refreshFailures.push({ message: "Failed to fetch", code: "AuthRetryableFetchError" });
        expect(await sync()).toBe(false);
        expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errNetwork });
        await vi.advanceTimersByTimeAsync(5000);
        await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe("idle"));
        expect(await pendingOutboxCount()).toBe(0);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for a sign-in once the session cannot be renewed, and keeps what is unsent", async () => {
    await on("A", async () => {
      await put(1);
      cloud.failures.push({ message: "JWT expired", code: "PGRST301" });
      cloud.refreshFailures.push({ message: "Invalid Refresh Token: Already Used" });
      await sync();
      expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errReauth });
      expect(await pendingOutboxCount()).toBe(1);
    });
  });

  it("keeps the outbox when the session ends while the server is answering", async () => {
    harness.db = devices.A;
    flow.startSyncSession(ME);
    await put(1);
    const release = cloud.hold("upsert parents");
    const running = sync();
    await vi.waitFor(() => expect(cloud.requests).toContain("upsert parents"));
    const stopping = flow.stopSyncSession();
    release();
    await stopping;
    expect(await running).toBe(false);
    expect(cloud.rows("parents"), "the server took it").toHaveLength(1);
    expect(await pendingOutboxCount(), "but this session never heard so").toBe(1);
  });

  it("says nothing of a refused renewal that came after the session had ended", async () => {
    harness.db = devices.A;
    flow.startSyncSession(ME);
    await put(1);
    cloud.failures.push({ message: "JWT expired", code: "PGRST301" });
    cloud.refreshFailures.push({ message: "Invalid Refresh Token: Already Used" });
    const client = harness.client as { auth: { refreshSession: () => Promise<unknown> } };
    const renew = client.auth.refreshSession;
    let asking!: () => void;
    let answer!: () => void;
    const asked = new Promise<void>((resolve) => (asking = resolve));
    const answered = new Promise<void>((resolve) => (answer = resolve));
    client.auth.refreshSession = async () => {
      asking();
      await answered;
      return renew();
    };
    const running = sync();
    await asked;
    const stopping = flow.stopSyncSession();
    answer();
    await stopping;
    expect(await running).toBe(false);
    expect(useSyncStatus.getState().error, "a sign-in is asked of no one whose session was over").not.toBe(tr.sync.errReauth);
  });

  it("goes no further, to a pull or a report, once the session ended while a photo was being sent", async () => {
    harness.db = devices.A;
    flow.startSyncSession(ME);
    const photo = await scan(1, "Süt");
    cloud.failOn.set("upload", { message: "new row violates row-level security policy", status: 403 });
    await sync();
    const [waiting] = await readDeadLetters();
    expect(await retryDeadLetter(waiting!.id)).toBe("requeued");
    // No row waits on the photo now, so it is the run's last send, after the push.
    const release = cloud.hold(`upload ${photo}/full.jpg`);
    const before = cloud.requests.length;
    const running = sync();
    await vi.waitFor(() => expect(cloud.requests.at(-1)).toBe(`upload ${photo}/full.jpg`));
    const stopping = flow.stopSyncSession();
    release();
    await stopping;
    expect(await running).toBe(false);
    expect(asked(before, "select"), "no pull for an ended session").toEqual([]);
    expect(uploaded(photo), "its second size never went").toBeNull();
    expect(useSyncStatus.getState().error).toBeNull();
  });

  it("keeps an edit made while its row's push was in flight, even when sending it fails", async () => {
    await on("A", async () => {
      await put(1);
      const release = cloud.hold("upsert parents");
      const running = sync();
      await vi.waitFor(() => expect(cloud.requests).toContain("upsert parents"));
      await edit(1, { name: "Pazar" });
      cloud.failures.push({ message: "Failed to fetch" });
      release();
      expect(await running).toBe(false);
      expect(names(), "the answer for the older name did not put it back").toEqual(["Pazar"]);
      expect(await pendingOutboxCount()).toBe(1);
    });
  });

  it("does not let a pull put back a row whose newer edit is still to be sent", async () => {
    await on("A", async () => {
      await put(1);
      await put(2, { parentId: id(1), name: "süt" }, CHILDREN);
      // Held in the second table, so the first has been sent when the edit is made.
      const release = cloud.hold("upsert children");
      const running = sync();
      await vi.waitFor(() => expect(cloud.requests).toContain("upsert children"));
      await edit(1, { name: "Pazar" });
      release();
      await running;
      expect(names()).toEqual(["Pazar"]);
      await sync();
      expect(serverRow(1)?.name).toBe("Pazar");
    });
  });

  it("does nothing for an account whose session is not open, nor on a build with no server", async () => {
    harness.db = devices.A;
    await put(1);
    expect(await sync()).toBe(false);
    flow.scheduleSync(ME);
    await flow.flushOutbox(ME);
    expect(cloud.requests).toEqual([]);

    harness.client = null;
    await on("A", async () => {
      expect(await sync()).toBe(true);
      expect(useSyncStatus.getState().state).toBe("unconfigured");
      await flow.flushOutbox(ME);
      await purgeOwnPhotos();
    });
    expect(await pendingOutboxCount()).toBe(1);
  });

  it("waits for a quiet 1.5 s after the last request, not the first", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await on("A", async () => {
        await put(1);
        await vi.advanceTimersByTimeAsync(1000);
        flow.scheduleSync(ME);
        await vi.advanceTimersByTimeAsync(1000);
        expect(cloud.rows("parents"), "the first request's time has passed, the second's has not").toEqual([]);
        await vi.advanceTimersByTimeAsync(600);
        await vi.waitFor(() => expect(cloud.rows("parents")).toHaveLength(1));
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs one more pass for a write made while a sync was running", async () => {
    await on("A", async () => {
      await put(1);
      // Held while pulling, so its push has already emptied the outbox.
      const release = cloud.hold("select parents");
      const running = sync();
      await vi.waitFor(() => expect(cloud.requests).toContain("select parents"));
      await put(2, { name: "Pazar" });
      const joined = sync();
      release();
      expect(await joined, "the second call waits on the run under way").toBe(await running);
      expect(cloud.rows("parents")).toHaveLength(1);
      await vi.waitFor(() => expect(cloud.rows("parents"), "sooner than the write's own 1.5 s").toHaveLength(2), { timeout: 1000 });
    });
  });
});

describe("photos", () => {
  it("sends a photo before the row naming it, and the other device fetches it", async () => {
    const photo = await on("A", async () => {
      const made = await scan(1, "süt");
      await sync();
      return made;
    });
    const sent = cloud.requests.indexOf(`upload ${photo}/full.jpg`);
    expect(sent, "sent at all").toBeGreaterThanOrEqual(0);
    expect(sent).toBeLessThan(cloud.requests.indexOf("upsert parents"));
    expect([...cloud.objects.keys()].sort()).toEqual([`${photo}/full.jpg`, `${photo}/thumb.jpg`]);

    await on("B", async () => {
      await sync();
      expect(all("SELECT photo_id FROM parents")).toEqual([{ photo_id: photo }]);
      expect(photosHeld()).toEqual([{ id: photo, data: JPEG, thumb: JPEG }]);
    });
  });

  it("removes, a month on, the photos no row names any more, from Storage and from the device", async () => {
    const photo = await on("A", async () => {
      const made = await scan(1, "süt");
      await sync();
      return made;
    });
    const kept = await on("A", async () => {
      await deleteRows(PARENTS, [id(1)]);
      const other = await scan(2, "elma");
      await sync();
      return other;
    });
    expect(all("SELECT id FROM photos WHERE id = ?", photo), "within the month, the device keeps it").toHaveLength(1);
    for (const object of cloud.objects.values()) object.at -= 31 * DAY;
    harness.db!.prepare("UPDATE photos SET created_at = ?").run(new Date(Date.now() - 31 * DAY).toISOString());
    await on("A", () => sync());
    expect([...cloud.objects.keys()].sort(), "an object its row named a month ago goes; a named one stays").toEqual([`${kept}/full.jpg`, `${kept}/thumb.jpg`]);
    expect(all("SELECT id FROM photos"), "and the device's copy").toEqual([{ id: kept }]);
  });

  it("asks again for a photo that the network, not Storage, kept from arriving", async () => {
    await on("A", async () => {
      await scan(1, "süt");
      await sync();
    });
    await on("B", async () => {
      cloud.downloadFailure = { message: "Failed to fetch" };
      expect(await sync(), "an unreachable Storage fails the sync").toBe(false);
      cloud.downloadFailure = null;
      expect(await sync()).toBe(true);
      expect(photosHeld()).toHaveLength(1);
    });
  });

  it("tells a photo Storage does not have from a Storage that did not answer", async () => {
    await on("A", async () => {
      await scan(1, "süt");
      await sync();
    });
    await on("B", async () => {
      cloud.downloadFailure = { message: "Internal error", status: 503 };
      expect(await sync(), "a server error is not an answer").toBe(false);
      cloud.downloadFailure = { message: "Object not found", status: 404 };
      expect(await sync(), "not there is an answer: the rows sync without it").toBe(true);
      cloud.downloadFailure = null;
      const before = cloud.requests.length;
      await sync();
      expect(asked(before, "download"), "not asked again this session").toEqual([]);
      expect(photosHeld()).toEqual([]);
      expect(names()).toEqual(["süt"]);
    });
  });

  it("passes over a photo Storage refuses for good, and sends again one it only failed", async () => {
    await on("A", async () => {
      const photo = await scan(1, "Süt");

      cloud.failOn.set("upload", { message: "Internal error", status: 503 });
      expect(await sync(), "a failed send fails the sync").toBe(false);
      expect(uploaded(photo)).toBeNull();
      expect(cloud.rows("parents"), "and holds back the row naming it").toEqual([]);

      cloud.failOn.set("upload", { message: "new row violates row-level security policy", status: 403 });
      expect(await sync(), "a refusal for good does not hold the rest").toBe(true);
      expect(uploaded(photo), "still unsent").toBeNull();
      expect(cloud.rows("parents")).toHaveLength(1);

      const before = cloud.requests.length;
      await sync();
      expect(asked(before, "upload"), "not offered again").toEqual([]);
      const [waiting] = await readDeadLetters();
      expect(waiting, "waits aside, named by its row").toMatchObject({ tableName: "photos", rowId: photo, reason: "refused", subject: "Süt" });
      expect(await unsentPhotoCount(), "counted once, as the clue").toBe(0);

      expect(await retryDeadLetter(waiting!.id)).toBe("requeued");
      cloud.failOn.set("upload", { message: "Internal error", status: 503 });
      expect(await sync(), "no row waits on a retried photo, so Storage being down does not stop the sync").toBe(true);
      expect(uploaded(photo)).toBeNull();
      cloud.failOn.delete("upload");
      await sync();
      expect(uploaded(photo), "sent once retried").not.toBeNull();
      expect(await readDeadLetters()).toEqual([]);

      // A clue whose photo the device no longer holds is kept, the only trace left.
      letter(99, "photos", randomUUID());
      const [gone] = await readDeadLetters();
      expect(await retryDeadLetter(gone!.id)).toBe("missing");
      expect(await readDeadLetters()).toHaveLength(1);
      await dismissDeadLetter(gone!.id);

      // A clue of a table this version does not sync is not retried.
      letter(98, "retired", randomUUID());
      const [retired] = await readDeadLetters();
      expect(await retryDeadLetter(retired!.id)).toBe("unsupported");
      expect(await readDeadLetters(), "its clue stays").toHaveLength(1);
      await dismissDeadLetter(retired!.id);

      // Dismissed, a refused photo is given up: kept on the device, marked sent, never offered again.
      const given = await scan(2, "Çay");
      cloud.failOn.set("upload", { message: "new row violates row-level security policy", status: 403 });
      await sync();
      const [clue] = await readDeadLetters();
      expect(await dismissDeadLetter(clue!.id)).toBe(true);
      expect(uploaded(given)).not.toBeNull();
      expect(refusedFiles.has(given), "its row says no more").toBe(false);
      expect(photosHeld().some((held) => held.id === given), "kept on the device").toBe(true);
      cloud.failOn.delete("upload");
      const after = cloud.requests.length;
      await sync();
      expect(asked(after, "upload")).toEqual([]);

      // A relaunch knows a refusal by its clue alone: the run marks the row again for its screen.
      const relaunched = await scan(3, "Un");
      letter(97, "photos", relaunched);
      await sync();
      expect(refusedFiles.has(relaunched)).toBe(true);
    });
  });

  it("finishes a photo whose send was cut short between its two sizes", async () => {
    await on("A", async () => {
      const photo = await scan(1, "süt");
      cloud.objects.set(`${photo}/full.jpg`, { owner: ME, bytes: new Uint8Array([0xff, 0xd8, 0xff]), at: Date.now() });
      expect(await sync()).toBe(true);
      expect([...cloud.objects.keys()].sort()).toEqual([`${photo}/full.jpg`, `${photo}/thumb.jpg`]);
      expect(uploaded(photo)).not.toBeNull();
    });
  });

  it("removes photos from Storage a hundred at a time", async () => {
    const stored = (when: number) => {
      for (let n = 0; n < 100; n++) {
        const photo = `019f6bba-2c65-7ea8-a6c9-${String(n).padStart(12, "0")}`;
        for (const size of ["full", "thumb"]) cloud.objects.set(`${photo}/${size}.jpg`, { owner: ME, bytes: new Uint8Array([0xff]), at: when });
      }
    };
    stored(Date.now() - 31 * DAY);
    await on("A", async () => {
      const before = cloud.requests.length;
      cloud.failOn.set("rpc unnamed_photos", { message: "boom", code: "XX000" });
      expect(await sync(), "a sweep that cannot ask waits for the next session").toBe(true);
      expect(cloud.objects.size).toBe(200);
      expect(asked(before, "remove")).toEqual([]);
    });
    await on("A", async () => {
      const before = cloud.requests.length;
      await sync();
      expect(cloud.objects.size).toBe(0);
      expect(asked(before, "remove")).toEqual(["remove 100", "remove 100"]);
    });
    stored(Date.now());
    await on("A", async () => {
      const before = cloud.requests.length;
      await purgeOwnPhotos();
      expect(cloud.objects.size).toBe(0);
      expect(asked(before, "remove")).toEqual(["remove 100", "remove 100"]);
    });
  });

  it("keeps the device's copy of a photo Storage still holds when Storage cannot remove it, and removes both the session after", async () => {
    const photo = randomUUID();
    const old = Date.now() - 31 * DAY;
    for (const size of ["full", "thumb"]) cloud.objects.set(`${photo}/${size}.jpg`, { owner: ME, bytes: new Uint8Array([0xff]), at: old });
    await on("A", async () => {
      harness.db!.prepare("INSERT INTO photos (id, data, thumb, created_at, uploaded_at) VALUES (?, ?, ?, ?, ?)").run(photo, JPEG, JPEG, new Date(old).toISOString(), new Date(old).toISOString());
      cloud.failOn.set("remove", { message: "boom", status: 500 });
      expect(await sync(), "a sweep that cannot finish waits for the next session").toBe(true);
      expect([cloud.objects.size, photosHeld()]).toEqual([2, [{ id: photo, data: JPEG, thumb: JPEG }]]);
    });
    await on("A", async () => {
      await sync();
      expect([cloud.objects.size, photosHeld()]).toEqual([0, []]);
    });
  });

  it("keeps the row naming a photo back while the photo cannot be sent", async () => {
    await on("A", async () => {
      await scan(1, "süt");
      cloud.failures.push({ message: "Failed to fetch" });
      expect(await sync()).toBe(false);
      expect(cloud.rows("parents")).toEqual([]);
      expect(await sync()).toBe(true);
      expect(cloud.rows("parents")).toHaveLength(1);
    });
  });

  it("reads a fetched photo through FileReader where the Blob cannot give its bytes, as on a phone", async () => {
    await on("A", async () => {
      await scan(1, "süt");
      await sync();
    });
    const bytes = Blob.prototype.arrayBuffer;
    const failing = new Set(["first"]);
    vi.stubGlobal(
      "FileReader",
      class {
        result: string | null = null;
        error: Error | null = null;
        onloadend: () => void = () => {};
        readAsDataURL(blob: Blob) {
          void bytes.call(blob).then((buffer) => {
            if (failing.delete("first")) this.error = new Error("read failed");
            else this.result = `data:application/octet-stream;base64,${Buffer.from(buffer).toString("base64")}`;
            this.onloadend();
          });
        }
      },
    );
    Object.defineProperty(Blob.prototype, "arrayBuffer", { value: undefined, configurable: true });
    try {
      await on("B", async () => {
        expect(await sync(), "a read that fails fails the sync").toBe(false);
        expect(await sync()).toBe(true);
        expect(photosHeld().map((held) => held.data)).toEqual([JPEG]);
      });
    } finally {
      Object.defineProperty(Blob.prototype, "arrayBuffer", { value: bytes, configurable: true });
      vi.unstubAllGlobals();
    }
  });

  it("asks Storage once a launch for a photo it does not have, and never for a path a row made up", async () => {
    await on("A", async () => {
      await scan(1, "süt");
      // What another build could send: the server takes any text here.
      await put(2, { name: "ekmek", photoId: "../../avatars/someone" });
      await sync();
    });
    cloud.objects.clear();
    await on("B", async () => {
      expect(await sync()).toBe(true);
      expect(await sync()).toBe(true);
      expect(cloud.requests.filter((request) => request.startsWith("download")), "one ask per size, and only for a photo's own path").toHaveLength(2);
      expect(photosHeld()).toEqual([]);
    });
  });

  it("takes a file that is not a JPEG for no photo at all", async () => {
    await on("A", async () => {
      await scan(1, "süt");
      await sync();
    });
    for (const object of cloud.objects.values()) object.bytes = new TextEncoder().encode("<script>");
    await on("B", async () => {
      expect(await sync()).toBe(true);
      expect(photosHeld()).toEqual([]);
    });
  });

  it("removes every photo the account sent, and marks them to send again", async () => {
    await on("A", async () => {
      await scan(1, "süt");
      await sync();
      cloud.failures.push({ message: "Failed to fetch" });
      await expect(purgeOwnPhotos(), "a list it could not get").rejects.toThrow("photo purge");
      const release = cloud.hold("rpc own_photo_objects");
      const purging = purgeOwnPhotos();
      await vi.waitFor(() => expect(cloud.requests.at(-1)).toBe("rpc own_photo_objects"));
      cloud.failures.push({ message: "Failed to fetch" });
      release();
      await expect(purging, "a removal that failed").rejects.toThrow("photo purge");
      expect(all("SELECT uploaded_at FROM photos"), "still marked sent").not.toEqual([{ uploaded_at: null }]);

      await purgeOwnPhotos();
      expect(cloud.objects.size).toBe(0);
      expect(all("SELECT uploaded_at FROM photos")).toEqual([{ uploaded_at: null }]);
    });
  });
});

describe("what one copy must not do to another's", () => {
  /** A build before the photo column existed: it pulled the row without it, and the update adds it empty. */
  async function downgrade() {
    devices.B.exec("ALTER TABLE parents DROP COLUMN photo_id");
    harness.update = "ALTER TABLE parents ADD COLUMN photo_id TEXT";
    await migrateDb();
  }
  const withPhoto = () =>
    on("A", async () => {
      const photo = await scan(1, "süt");
      await sync();
      return photo;
    });

  it("keeps a column a device pulled before its build knew it", async () => {
    const photo = await withPhoto();
    cloud.later(10_000);
    await on("A", async () => {
      await put(2);
      await sync();
    });
    await on("B", async () => {
      await sync();
      await downgrade();
      await sync();
      expect(all("SELECT photo_id FROM parents WHERE id = ?", id(1)), "pulled again from the start").toEqual([{ photo_id: photo }]);
      await edit(1, { name: "Pazar" });
      await sync();
    });
    expect(serverRow(1)).toMatchObject({ name: "Pazar", photo_id: photo });
  });

  it("keeps that column when the edit comes before the re-pull, as on an offline launch", async () => {
    const photo = await withPhoto();
    await on("B", async () => {
      await sync();
      await downgrade();
      await edit(1, { name: "Pazar" });
      await sync();
      expect(all("SELECT table_name FROM sync_state WHERE table_name LIKE 'unpulled:%'"), "the pull after it finished").toEqual([]);
      expect(all("SELECT name, photo_id FROM parents"), "the server's answer, taken").toEqual([{ name: "Pazar", photo_id: photo }]);
    });
    expect(serverRow(1)).toMatchObject({ name: "Pazar", photo_id: photo });
  });

  it("keeps that column unpulled while a refused edit of it waits to be retried", async () => {
    await withPhoto();
    await on("B", async () => {
      await sync();
      await downgrade();
      letter(1, "parents", id(1));
      await sync();
      const marks = () => all("SELECT table_name FROM sync_state WHERE table_name LIKE 'unpulled:%'");
      expect(marks(), "a retry would send the empty column").toEqual([{ table_name: "unpulled:parents" }]);
      await dismissDeadLetter((await readDeadLetters())[0]!.id);
      await sync();
      expect(marks()).toEqual([]);
    });
  });

  it("runs an update once, marks the columns of two updates with no pull between, and none on a table it creates", async () => {
    harness.db = devices.B;
    // What the update before left to pull: its column, still unpulled.
    devices.B.exec(`INSERT INTO sync_state (table_name, last_pulled_at) VALUES ('unpulled:parents', '["starred"]')`);
    devices.B.exec("ALTER TABLE parents DROP COLUMN photo_id");
    devices.B.exec("DROP TABLE children");
    harness.update = `ALTER TABLE parents ADD COLUMN photo_id TEXT;--> statement-breakpoint\nCREATE TABLE children (${SYNC}, parent_id TEXT NOT NULL, name TEXT NOT NULL, photo_id TEXT)`;
    await migrateDb();
    // The next launch: the same ALTER again would throw.
    await migrateDb();
    expect(all("SELECT table_name, last_pulled_at FROM sync_state")).toEqual([{ table_name: "unpulled:parents", last_pulled_at: '["starred","photo_id"]' }]);
  });

  it("stops at a migration the build does not carry", async () => {
    harness.db = devices.B;
    harness.update = undefined as unknown as string;
    await expect(migrateDb()).rejects.toThrow("Missing migration: update");
    // Recorded, a later build would skip it.
    expect(all("SELECT created_at FROM __drizzle_migrations")).toEqual([]);
  });

  it("keeps a column an event queued before the update does not carry", async () => {
    const photo = await withPhoto();
    await on("B", async () => {
      await sync();
      await edit(1, { starred: true });
      // What a build before the column queued: the same edit without it.
      harness.db!.prepare("UPDATE outbox SET payload = json_remove(payload, '$.photo_id') WHERE table_name = 'parents'").run();
      // A later event of the full shape, queued after the cut, must not give the first one its null.
      await put(2);
      expect(await sync()).toBe(true);
    });
    expect(serverRow(1)).toMatchObject({ photo_id: photo, starred: true });
  });
});
