import { describe, expect, it, vi } from "vitest";

// The pure rules never reach the server; the database is a stub answering what each test gives it.
const sqlite = vi.hoisted(() => ({
  getAllAsync: vi.fn(async (_sql: string): Promise<unknown[]> => []),
  getFirstAsync: vi.fn(async (_sql: string, _params?: unknown[]): Promise<unknown> => null),
  runAsync: vi.fn(async (_sql: string, _params?: unknown[]) => {}),
}));
vi.mock("../../src/kit/db/client", () => ({ getSqliteAsync: async () => sqlite }));
vi.mock("../../src/kit/sync/supabase", () => ({ getSupabase: () => null }));

const { FILE_TABLES } = await import("../../src/parts/schema");
const { offerAgain, refuse, refusedFiles, refusedForGood, rememberRefused } = await import("../../src/kit/sync/photos");

describe("refusedForGood", () => {
  it("tells a photo refused for good from a token Storage would take once renewed", () => {
    expect(refusedForGood({ status: 403, message: "new row violates row-level security policy" })).toBe(true);
    expect(refusedForGood({ status: 409, message: "The resource already exists" })).toBe(true);
    expect(refusedForGood({ status: 400, message: "jwt expired" })).toBe(false);
    expect(refusedForGood({ status: 403, message: "invalid signature" })).toBe(false);
    for (const status of [401, 408, 429, 500]) expect(refusedForGood({ status, message: "x" })).toBe(false);
    expect(refusedForGood({ message: "Failed to fetch" })).toBe(false);
    expect(refusedForGood({ status: 400, message: "Invalid key" }), "the lowest status Storage refuses with").toBe(true);
    expect(refusedForGood({ status: 399, message: "x" })).toBe(false);
    expect(refusedForGood({ status: 499, message: "x" })).toBe(true);
    for (const message of ["Unauthorized", "unauthorised", "Token invalid", "signature mismatch", "JWT expired"]) {
      expect(refusedForGood({ status: 403, message }), message).toBe(false);
    }
  });
});

describe("a file refused for good", () => {
  it("is known by its id and told to whoever listens, until they stop", async () => {
    const heard = vi.fn();
    const stop = refusedFiles.subscribe(heard);
    expect(refusedFiles.has("f1")).toBe(false);
    refuse("f1");
    expect([refusedFiles.has("f1"), refusedFiles.has("f2")]).toEqual([true, false]);
    expect(heard).toHaveBeenCalledTimes(1);
    sqlite.getFirstAsync.mockResolvedValueOnce({ 1: 1 });
    expect(await offerAgain(FILE_TABLES[0], "f1"), "offered again while the device holds it").toBe(true);
    expect([refusedFiles.has("f1"), heard.mock.calls.length]).toEqual([false, 2]);
    expect(await offerAgain(FILE_TABLES[0], "f2"), "not once the device has dropped it").toBe(false);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    refuse("f2");
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe("a relaunch", () => {
  it("marks again every file a clue still holds, reading the clues of the file tables alone", async () => {
    sqlite.getAllAsync.mockResolvedValueOnce([{ row_id: "kept-1" }, { row_id: "kept-2" }]);
    await rememberRefused();
    expect([refusedFiles.has("kept-1"), refusedFiles.has("kept-2")]).toEqual([true, true]);
    const [sql] = sqlite.getAllAsync.mock.calls.at(-1)!;
    expect(sql).toContain(`table_name IN (${FILE_TABLES.map((table) => `'${table}'`).join(", ")})`);
  });
});

describe("a photo Storage refuses for good where no photo table names a row", () => {
  it("is set aside naming nobody, and a send after the session ended is never made", async () => {
    vi.resetModules();
    vi.doMock("../../src/parts/schema", async () => {
      const [actual, { sqliteTable, text }] = await Promise.all([vi.importActual<object>("../../src/parts/schema"), import("drizzle-orm/sqlite-core")]);
      return { ...actual, SYNCED_TABLES: { shelf: sqliteTable("shelf", { id: text("id").primaryKey(), photoId: text("photo_id") }) } };
    });
    const { SessionEpochCancelledError } = await import("../../src/kit/sync/session-epoch");
    const { refusedFiles: heard, sendPendingPhotos } = await import("../../src/kit/sync/photos");
    const upload = vi.fn(async (_path: string, _bytes: Uint8Array, _options: unknown) => ({ error: { status: 403, message: "new row violates row-level security policy" } }));
    const supabase = { storage: { from: () => ({ upload }) } } as never;
    const waiting = { id: "p1", data: "data:image/jpeg;base64,/9j/AA==", thumb: "data:image/jpeg;base64,/9j/AA==" };
    sqlite.getAllAsync.mockResolvedValue([waiting]);
    sqlite.runAsync.mockClear();

    await sendPendingPhotos(supabase, new AbortController().signal);
    expect(sqlite.getFirstAsync, "no table names its rows, so none is asked").not.toHaveBeenCalled();
    expect(heard.has("p1")).toBe(true);
    const clue = sqlite.runAsync.mock.calls.filter(([sql]) => sql.includes("INSERT INTO sync_dead_letters")).at(-1)![1]!;
    expect(clue.slice(0, 3)).toEqual(["photos", "p1", "{}"]);

    upload.mockClear();
    await expect(sendPendingPhotos(supabase, AbortSignal.abort())).rejects.toBeInstanceOf(SessionEpochCancelledError);
    expect(upload).not.toHaveBeenCalled();
    vi.doUnmock("../../src/parts/schema");
    vi.resetModules();
  });
});
