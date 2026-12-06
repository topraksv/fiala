/** What a save writes for its photo: nothing for one left out, `null` for one taken off, and only a JPEG the app made. */

import { describe, expect, it, vi } from "vitest";

const sqlite = vi.hoisted(() => ({ runAsync: vi.fn(async () => {}), getFirstAsync: vi.fn(async () => null) }));
vi.mock("../../src/kit/db/client", () => ({ getSqliteAsync: async () => sqlite }));
vi.mock("../../src/kit/db/mutations", () => ({ nowIso: () => "2026-12-06T00:00:00.000Z" }));

const { photoColumn } = await import("../../src/kit/data/photos");

describe("photoColumn", () => {
  it("writes no column for a photo left out, and stores nothing", async () => {
    await expect(photoColumn(undefined)).resolves.toEqual({});
    expect(sqlite.runAsync).not.toHaveBeenCalled();
  });

  it("clears the column for a photo taken off, and stores nothing", async () => {
    await expect(photoColumn(null)).resolves.toEqual({ photoId: null });
    expect(sqlite.runAsync).not.toHaveBeenCalled();
  });

  it("refuses what is not a JPEG the app encoded", async () => {
    await expect(photoColumn({ data: "https://example.invalid/a.jpg", thumb: "data:image/jpeg;base64,AA" })).rejects.toThrow("Not a photo the app took");
    expect(sqlite.runAsync).not.toHaveBeenCalled();
  });
});
