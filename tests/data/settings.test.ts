/** The frozen gate's reading of the settings: it locks nothing until the device knows, and a failed read opens the app. */

import { expect, it, vi } from "vitest";

vi.mock("../../src/kit/db/client", () => ({ getDb: () => ({}) }));
vi.mock("../../src/kit/db/mutations", () => ({}));
vi.mock("../../src/kit/db/ids", () => ({}));

const { frozenFrom } = await import("../../src/kit/data/settings");

it("locks nothing until the device knows, and opens the app on a read that failed", () => {
  const frozen = [{ key: "account_frozen", value: "true" }];
  expect(frozenFrom({ data: [], status: "loading", updatedAt: undefined })).toBeNull();
  expect(frozenFrom({ data: frozen, status: "ready", updatedAt: new Date() })).toBe(true);
  expect(frozenFrom({ data: [{ key: "account_frozen", value: "false" }], status: "stale", updatedAt: new Date() })).toBe(false);
  expect(frozenFrom({ data: [], status: "error", updatedAt: undefined })).toBe(false);
});
