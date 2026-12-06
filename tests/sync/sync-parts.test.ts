/** What a pulled page leaves Fiala to settle: each dose answer it took, marked in its transaction. */

import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/kit/db/mutations", () => ({ nowIso: () => "2026-12-06T10:00:00.000Z" }));

const { CONTAINER, pulledRows, SETTLE } = await import("../../src/parts/sync-parts");
type Sqlite = Parameters<typeof pulledRows>[0];

function recorder() {
  const ran: { sql: string; params: unknown[] }[] = [];
  const sqlite = { runAsync: async (sql: string, params: unknown[]) => void ran.push({ sql, params }) } as unknown as Sqlite;
  return { sqlite, ran };
}

describe("pulledRows", () => {
  it("names cabinets as the container", () => {
    expect(CONTAINER).toEqual({ table: "cabinets", column: "cabinet_id" });
  });

  it("marks nothing for a page that is not dose answers", async () => {
    const { sqlite, ran } = recorder();
    await pulledRows(sqlite, "dose_plans", [{ id: "p" }]);
    expect(ran).toEqual([]);
  });

  it("marks each dose answer taken, once", async () => {
    const { sqlite, ran } = recorder();
    await pulledRows(sqlite, "dose_logs", [{ id: "a" }, { id: "b" }]);
    expect(ran).toEqual([
      { sql: "INSERT OR IGNORE INTO sync_state (table_name, last_pulled_at) VALUES (?, ?)", params: [`${SETTLE}a`, "2026-12-06T10:00:00.000Z"] },
      { sql: "INSERT OR IGNORE INTO sync_state (table_name, last_pulled_at) VALUES (?, ?)", params: [`${SETTLE}b`, "2026-12-06T10:00:00.000Z"] },
    ]);
  });
});
