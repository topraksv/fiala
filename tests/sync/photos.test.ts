import { describe, expect, it, vi } from "vitest";

// The pure rules never reach the server; the database is a stub answering one read.
const sqlite = vi.hoisted(() => ({ getAllAsync: vi.fn(async (_sql: string): Promise<{ row_id: string }[]> => []) }));
vi.mock("../../src/kit/db/client", () => ({ getSqliteAsync: async () => sqlite }));
vi.mock("../../src/kit/sync/supabase", () => ({ getSupabase: () => null }));

const { FILE_TABLES } = await import("../../src/parts/schema");
const { refuse, refusedFiles, refusedForGood, rememberRefused } = await import("../../src/kit/sync/photos");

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
  it("is known by its id and told to whoever listens, until they stop", () => {
    const heard = vi.fn();
    const stop = refusedFiles.subscribe(heard);
    expect(refusedFiles.has("f1")).toBe(false);
    refuse("f1");
    expect([refusedFiles.has("f1"), refusedFiles.has("f2")]).toEqual([true, false]);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    refuse("f2");
    expect(heard).toHaveBeenCalledTimes(1);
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
