/** The previous sign-in and this install's id. */

import { describe, expect, it } from "vitest";

import { deviceId, loadPreviousLogin, recordSuccessfulLogin, startLoginHistory, type LoginHistoryStorage } from "../../src/kit/auth/login-history";
import { APP } from "../../src/parts/identity";

function memoryStorage(values = new Map<string, string>()): LoginHistoryStorage {
  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => void values.set(key, value),
    remove: async (key) => void values.delete(key),
  };
}

describe("the previous sign-in", () => {
  it("is the one before this session, across two sign-ins", async () => {
    const storage = memoryStorage();
    expect(await recordSuccessfulLogin(storage, "u1", "2026-09-26T08:00:00.000Z")).toBeNull();
    expect(await recordSuccessfulLogin(storage, "u1", "2026-09-26T10:30:00.000Z")).toBe("2026-09-26T08:00:00.000Z");
    expect(await loadPreviousLogin(storage, "u1")).toBe("2026-09-26T08:00:00.000Z");
  });

  it("starts empty for a new account and is seeded only once for a session already open", async () => {
    const fresh = memoryStorage();
    await startLoginHistory(fresh, "u1", "2026-09-26T08:00:00.000Z");
    expect(await loadPreviousLogin(fresh, "u1")).toBeNull();
    expect(await recordSuccessfulLogin(fresh, "u1", "2026-09-27T09:00:00.000Z")).toBe("2026-09-26T08:00:00.000Z");
  });

  it("writes only the current sign-in on a first one, and keeps this install's id under the app's name", async () => {
    const values = new Map<string, string>();
    await recordSuccessfulLogin(memoryStorage(values), "u1", "2026-09-26T08:00:00.000Z");
    const id = await deviceId(memoryStorage(values));
    expect(await deviceId(memoryStorage(values))).toBe(id);
    expect([...values]).toEqual([[`${APP}.login.current.u1`, "2026-09-26T08:00:00.000Z"], [`${APP}.device.id`, id]]);
  });
});
