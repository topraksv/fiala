/**
 * The engine's shared core over a stand-in PostgREST: a batch is taken whole,
 * or sent row by row once refused, and an answer that does not match what was
 * sent stops the push; what waited aside is sent once per version; a local
 * write starts a sync while a session is open.
 */

import type { DatabaseSync } from "node:sqlite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ db: null as DatabaseSync | null, version: undefined as string | undefined, client: null as unknown, wrote: () => {} }));

vi.mock("../../src/kit/db/client", async () => {
  const { sqliteClientMock } = await import("../helpers");
  return sqliteClientMock(() => harness.db!);
});
vi.mock("../../src/kit/sync/supabase", () => ({ getSupabase: () => harness.client }));
vi.mock("../../src/kit/db/mutations", async (original) => ({
  ...(await original<typeof import("../../src/kit/db/mutations")>()),
  onLocalWrite: (listener: () => void) => {
    harness.wrote = listener;
  },
}));
vi.mock("../../src/kit/services/kv", () => ({ kv: { get: async () => null, set: async () => {}, remove: async () => {} } }));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return harness.version === undefined ? null : { version: harness.version };
    },
  },
}));

const { asideBeforeUpdate, retryAside, sendRows, sessionEpoch } = await import("../../src/kit/sync/engine");
const { migratedDatabase } = await import("../helpers");

const ID = "019f6bba-2c65-7ea8-a6c9-96d891155e01";
const OTHER = "019f6bba-2c65-7ea8-a6c9-96d891155e02";
const event = (id: number, row: string) => ({ id, row_id: row, payload: "{}", row: { id: row } });
type Answer = { data: unknown; error: { code?: string; message: string } | null };

/** Answers each upsert in turn, and records what each was sent. */
function server(...answers: Answer[]) {
  const sent: unknown[][] = [];
  const client = {
    from: () => ({
      upsert: (batch: unknown[]) => ({
        select: () => ({
          abortSignal: () => {
            sent.push(batch);
            return Promise.resolve(answers.shift() ?? { data: null, error: { message: "no answer left" } });
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { client, sent };
}

const REFUSED = { code: "23502", message: "null value" };

describe("sendRows", () => {
  const token = () => sessionEpoch.start("me");

  it("sends nothing for no rows", async () => {
    const { client, sent } = server();
    expect(await sendRows(client, "settings", [], [], token())).toEqual({ acknowledged: [], refused: [] });
    expect(sent).toEqual([]);
  });

  it("takes a batch whole, each answer matched to its row", async () => {
    const { client } = server({ data: [{ id: OTHER }, { id: ID }], error: null });
    const result = await sendRows(client, "settings", [event(1, ID), event(2, OTHER)], [{ id: ID }, { id: OTHER }], token());
    expect(result.acknowledged.map(({ event: sent, answer }) => [sent.id, answer.id])).toEqual([[2, OTHER], [1, ID]]);
  });

  it("stops on an answer that is short, or names a row it was not sent", async () => {
    await expect(sendRows(server({ data: null, error: null }).client, "settings", [event(1, ID)], [{ id: ID }], token())).rejects.toThrow("incomplete acknowledgement");
    await expect(sendRows(server({ data: [{ id: OTHER }], error: null }).client, "settings", [event(1, ID)], [{ id: ID }], token())).rejects.toThrow("unknown acknowledgement");
  });

  it("sends a refused batch row by row, setting aside only the row refused again", async () => {
    const { client, sent } = server({ data: null, error: REFUSED }, { data: [{ id: ID }], error: null }, { data: null, error: REFUSED });
    const result = await sendRows(client, "settings", [event(1, ID), event(2, OTHER)], [{ id: ID }, { id: OTHER }], token());
    expect(sent).toEqual([[{ id: ID }, { id: OTHER }], [{ id: ID }], [{ id: OTHER }]]);
    expect(result.acknowledged.map(({ answer }) => answer.id)).toEqual([ID]);
    expect(result.refused).toEqual([{ ...event(2, OTHER), reason: "refused" }]);
  });

  it("stops when a row sent alone fails for a reason that is not a refusal", async () => {
    const { client } = server({ data: null, error: REFUSED }, { data: null, error: { code: "08006", message: "connection lost" } });
    await expect(sendRows(client, "settings", [event(1, ID), event(2, OTHER)], [{ id: ID }, { id: OTHER }], token())).rejects.toThrow("push settings: connection lost");
  });
});

describe("what waited aside", () => {
  beforeEach(() => {
    harness.db = migratedDatabase();
  });

  it("is sent once per version, and once for a build that names none", async () => {
    harness.version = undefined;
    expect(await asideBeforeUpdate()).toEqual([]);
    await retryAside([]);
    expect(harness.db!.prepare("SELECT table_name FROM sync_state").all()).toEqual([{ table_name: "retried:" }]);
    expect(await asideBeforeUpdate(), "had its look").toBeNull();
    harness.version = "2.0.0";
    expect(await asideBeforeUpdate(), "a new version looks again").toEqual([]);
    await retryAside([]);
    expect(harness.db!.prepare("SELECT table_name FROM sync_state").all(), "the old mark goes").toEqual([{ table_name: "retried:2.0.0" }]);
  });
});

describe("the scheduler", () => {
  it("syncs 1.5 s after a local write, and only while a session is open", async () => {
    harness.db = migratedDatabase();
    sessionEpoch.stop();
    harness.client = { auth: { getSession: async () => ({ data: { session: { user: { id: "me" } } }, error: null }) } };
    const { scheduler } = await import("../../src/kit/sync/scheduler");
    const push = vi.fn(async () => {});
    const { startSyncSession, stopSyncSession } = scheduler({ push, pull: async () => {}, settle: async () => {} });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      harness.wrote();
      await vi.advanceTimersByTimeAsync(1500);
      expect(push, "no session").not.toHaveBeenCalled();
      startSyncSession("me");
      harness.wrote();
      await vi.advanceTimersByTimeAsync(1499);
      expect(push).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(push).toHaveBeenCalledOnce());
    } finally {
      await stopSyncSession();
      vi.useRealTimers();
      harness.client = null;
    }
  });
});
