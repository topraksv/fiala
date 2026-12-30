/**
 * Sync end to end: two devices of one person, each a real SQLite database
 * under the real migrations and write layer, through the shipped engine,
 * against `fake-cloud.ts` — which keeps the server's clock, its delete
 * generations and its row rules. Only the network is a stand-in. The rows are
 * mostly settings: the engine treats every table alike, and the cabinet's
 * tests prove what differs, their key.
 *
 * The rule the outbox keeps: a row leaves it only when the server
 * has said it has it, under the session that sent it.
 */

import type { DatabaseSync } from "node:sqlite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeCloud } from "./fake-cloud";

const harness = vi.hoisted(() => ({ db: null as DatabaseSync | null, cloud: null as unknown as { client(): unknown }, version: "1.4.1", kv: new Map<string, string>() }));

vi.mock("../../src/kit/db/client", async () => {
  const { sqliteClientMock } = await import("../helpers");
  return sqliteClientMock(() => harness.db!);
});
vi.mock("expo-crypto", async () => (await import("../helpers")).expoCryptoMock);
vi.mock("../../src/kit/sync/supabase", () => ({ getSupabase: () => harness.cloud.client() }));
vi.mock("../../src/kit/services/kv", () => ({
  kv: {
    get: async (key: string) => harness.kv.get(key) ?? null,
    set: async (key: string, value: string) => void harness.kv.set(key, value),
    remove: async (key: string) => void harness.kv.delete(key),
  },
}));
// Only the document parts of session-parts run here.
vi.mock("../../src/services/guide", () => ({ forgetGuide: async () => {} }));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { version: harness.version };
    },
  },
}));

const { chooseProfile, isFrozen, memberNameOf, readSettings, setAccountFrozen, setMemberName, writeSetting } = await import("../../src/data/settings");
const { deleteRows, pendingOutboxCount, undoRows, writeRows } = await import("../../src/kit/db/mutations");
const { flushOutbox, startSyncSession, stopSyncSession, syncNow } = await import("../../src/sync/engine");
const { dismissDeadLetter, readDeadLetters, retryDeadLetter } = await import("../../src/kit/sync/dead-letters");
const { useSyncStatus } = await import("../../src/kit/sync/status");
const { tr } = await import("../../src/i18n/tr");
const { migratedDatabase } = await import("../helpers");
const { settingId } = await import("../../src/kit/data/settings");
const { addNamed, addPackage, openHousehold, readCabinet, remainingMilli, removeMember, setPhoto, takeFrom } = await import("../../src/data/cabinet");
const { fetchMissingPhotos, purgeOwnPhotos, refusedFiles, sendPendingPhotos, sweepUnnamedPhotos, unsentPhotoCount } = await import("../../src/kit/sync/photos");
const { SessionEpochCancelledError } = await import("../../src/kit/sync/session-epoch");
const { addDocument, moveDocument, readDocuments } = await import("../../src/data/documents");
const { fetchDocumentFile, sendPendingDocuments, sweepUnnamedDocuments } = await import("../../src/sync/documents");
const { SESSION_PARTS } = await import("../../src/parts/session-parts");
const unsentDocumentCount = () => SESSION_PARTS.unsent[0]!("");
const nowIsoOf = () => new Date().toISOString();
const { addDosePlan, answerDose, readDoseAnswers, readDosePlans } = await import("../../src/data/doses");
const { acceptInvite, answerOffer, cancelInvites, createInvite, offerCabinet, peekInvite, useOffers } = await import("../../src/sync/sharing");

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

let cloud: FakeCloud;
let devices: { A: DatabaseSync; B: DatabaseSync; C: DatabaseSync };
/** A and B are one person's two devices; C is another person's. */
const OWNER_OF = { A: USER, B: USER, C: OTHER } as const;
const dbA = (sql: string) => devices.A.prepare(sql);
const asked = (before: number, kind: string) => cloud.requests.slice(before).filter((request) => request.startsWith(kind));
/** Another person's household, with A's person in it as an editor. */
function inHousehold(house: string): void {
  cloud.insertAsServer("cabinets", { id: house, owner_id: OTHER, name: "Ev" });
  for (const [n, user_id, role, name] of [[1, OTHER, "owner", "Can"], [2, USER, "editor", "Ece"]]) cloud.insertAsServer("cabinet_members", { id: house.slice(0, -1) + n, cabinet_id: house, user_id, role, name, seen_at: null });
}

/** Work on one device, its sync session open for the length of it, as the app holds one while signed in. */
async function on<T>(device: keyof typeof devices, work: () => Promise<T>): Promise<T> {
  harness.db = devices[device];
  cloud.user = signedIn = OWNER_OF[device];
  startSyncSession(signedIn);
  try {
    return await work();
  } finally {
    await stopSyncSession();
  }
}

let signedIn = USER;
const sync = () => syncNow(signedIn);
const put = (key: string, value: unknown) => writeSetting(key, value);
const valueOf = async (key: string) => {
  const found = (await readSettings()).find((setting) => setting.key === key);
  return found ? (JSON.parse(found.value) as unknown) : undefined;
};
const serverRow = (id: string) => cloud.rows("settings").find((row) => row.id === id);
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64")}`;
/** A box with a photo of it, on the device in hand; its id and the photo's. */
async function boxWithPhoto(name = "Parol"): Promise<{ box: string; photoId: string }> {
  const box = await addPackage(signedIn, { name }, { unit: "tablet" }, 1000);
  await setPhoto("packages", box, { data: JPEG, thumb: JPEG });
  return { box, photoId: String((harness.db!.prepare("SELECT photo_id FROM packages WHERE id = ?").get(box) as { photo_id: string }).photo_id) };
}
/** The server as the engine is handed it, for a call made to one function alone. */
const client = () => cloud.client() as unknown as SupabaseClient;
/** The signal of a session that has ended. */
const ended = () => {
  const controller = new AbortController();
  controller.abort();
  return controller.signal;
};
/** The server, which ends the session just after answering the call named. */
function endingAfter(call: "download" | "remove", controller: AbortController): SupabaseClient {
  const real = cloud.client() as { rpc: unknown; storage: { from(bucket: string): Record<string, (...args: unknown[]) => Promise<unknown>> } };
  return {
    rpc: real.rpc,
    storage: {
      from: (bucket: string) => {
        const held = real.storage.from(bucket);
        return {
          ...held,
          [call]: async (...args: unknown[]) => {
            const reply = await held[call]!(...args);
            controller.abort();
            return reply;
          },
        };
      },
    },
  } as unknown as SupabaseClient;
}

beforeEach(() => {
  cloud = new FakeCloud();
  cloud.user = USER;
  harness.cloud = cloud;
  harness.version = "1.4.1";
  devices = { A: migratedDatabase(), B: migratedDatabase(), C: migratedDatabase() };
  useSyncStatus.getState().set({ state: "idle", error: null, lastSyncAt: null });
});

describe("two devices of one person", () => {
  it("brings a setting from one to the other", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      expect(await sync()).toBe(true);
      expect(await pendingOutboxCount(), "what the server acknowledged has left the outbox").toBe(0);
    });
    expect(cloud.rows("settings").map((row) => row.user_id), "a row is keyed by its person").toEqual([USER]);

    await on("B", async () => {
      expect(await sync()).toBe(true);
      expect(await valueOf("greeting")).toBe("merhaba");
      expect(useSyncStatus.getState()).toMatchObject({ state: "idle", error: null });
      expect(useSyncStatus.getState().lastSyncAt).not.toBeNull();
    });
  });

  it("does not show one person's setting to another", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      await sync();
    });
    await on("C", async () => {
      expect(await sync()).toBe(true);
      expect(await readSettings()).toEqual([]);
    });
  });

  it("brings a box to the other device under its cabinet, counts a use made on each offline, and shows it to no one else", async () => {
    const box = await on("A", async () => {
      const made = await addPackage(USER, { name: "Parol", gtin: "8699546090112" }, { unit: "tablet", expiresOn: "2027-03-31" }, 20_000);
      expect(await sync()).toBe(true);
      return made;
    });
    expect(cloud.rows("packages")).toEqual([expect.objectContaining({ cabinet_id: USER, id: box, expires_on: "2027-03-31" })]);
    expect(cloud.rows("packages")[0], "a cabinet's row names no person").not.toHaveProperty("user_id");

    await on("B", async () => {
      await sync();
      await takeFrom(box, 1000);
    });
    await on("A", () => takeFrom(box, 2000));
    for (const device of ["B", "A", "B"] as const) await on(device, sync);
    expect(await on("A", () => remainingMilli(box))).toBe(17_000);
    expect(await on("B", () => remainingMilli(box))).toBe(17_000);

    await on("C", async () => {
      expect(await sync()).toBe(true);
      expect(await remainingMilli(box)).toBe(0);
      expect(devices.C.prepare("SELECT COUNT(*) AS n FROM packages").get()).toEqual({ n: 0 });
    });
  });

  it("carries a frozen account to the person's other device, and its reopening back", async () => {
    await on("A", async () => {
      await setAccountFrozen(true);
      await sync();
    });
    await on("B", async () => {
      await sync();
      expect(isFrozen(await readSettings())).toBe(true);
      await setAccountFrozen(false);
      await sync();
    });
    await on("A", async () => {
      await sync();
      expect(isFrozen(await readSettings())).toBe(false);
    });
  });

  it("puts a row made afresh, on a device that never saw it deleted, back", async () => {
    const id = await settingId("greeting");
    await on("A", async () => {
      await put("greeting", "merhaba");
      await sync();
      await deleteRows("settings", [id]);
      await sync();
    });
    // `created_at` is what tells a row made afresh from an edit, to the
    // millisecond: made in A's millisecond, B's row would be an edit.
    await new Promise((resolve) => setTimeout(resolve, 2));
    await on("B", async () => {
      await put("greeting", "yeniden");
      await sync();
      expect(await valueOf("greeting"), "B's add is not lost to A's older delete").toBe("yeniden");
      expect(await pendingOutboxCount()).toBe(0);
    });
    await on("A", async () => {
      await sync();
      expect(await valueOf("greeting")).toBe("yeniden");
    });
    expect(serverRow(id)?.deleted_at).toBeNull();
  });

  it("asks only whether anything moved when nothing did", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      await sync();
      cloud.requests.length = 0;
      await sync();
    });
    expect(cloud.requests).toEqual(["rpc sync_cursors"]);
  });
});

describe("what the server will not take", () => {
  it("sets aside a row the schema could not have written", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      const id = await settingId("odd");
      dbA(
        "INSERT INTO outbox (table_name, row_id, op, payload, idempotency_key, created_at) VALUES ('settings', ?, 'upsert', ?, 'odd', '2026-09-27')",
      ).run(id, JSON.stringify({ id, key: "odd", value: "1", bogus: true }));
      expect(await sync()).toBe(true);
      expect(cloud.rows("settings").map((row) => row.key)).toEqual(["greeting"]);
      expect(await readDeadLetters()).toMatchObject([{ rowId: id, reason: "invalid_row", subject: "odd" }]);
    });
  });

  it("keeps a refused batch queued when one of its rows then meets the network", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      await put("farewell", "hoşça kal");
      cloud.failures.push({ message: "refused", code: "23502" }, { message: "Failed to fetch" });
      expect(await sync()).toBe(false);
      expect(await readDeadLetters()).toEqual([]);
      expect(await pendingOutboxCount()).toBe(2);
    });
  });

  it("sets a row aside that the server's policy refuses, whatever else its batch holds", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      cloud.failures.push({ message: 'new row violates row-level security policy for table "settings"', code: "42501" });
      expect(await sync()).toBe(true);
      expect(await readDeadLetters(), "refused alone, so set aside alone").toMatchObject([{ reason: "refused" }]);
      expect(await pendingOutboxCount(), "and still counted: it is nowhere but here").toBe(1);
    });
  });

  it("does not treat a missing permission as a bad row", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      cloud.failures.push({ message: "permission denied for table settings", code: "42501" });
      expect(await sync(), "a request with no signed-in role is a new session's to fix").toBe(false);
      expect(await readDeadLetters()).toEqual([]);
      expect(await pendingOutboxCount()).toBe(1);
    });
  });

  it("pulls every table when the server cannot say what moved, and keeps its place when a pull fails", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      await sync();
      cloud.requests.length = 0;
      cloud.failures.push({ message: "Could not find the function public.sync_cursors", code: "PGRST202" });
      expect(await sync()).toBe(true);
      expect(await sync()).toBe(true);
      expect(cloud.requests.filter((request) => request === "rpc sync_cursors"), "asked once this session").toHaveLength(1);
    });
    await on("A", async () => {
      cloud.failures.push({ message: "canceling statement due to statement timeout", code: "57014" });
      expect(await sync(), "a probe that fails otherwise fails the sync").toBe(false);
    });
    await on("B", async () => {
      cloud.failures.push({ message: "canceling statement due to statement timeout", code: "57014" });
      expect(await sync()).toBe(false);
      expect(await readSettings()).toEqual([]);
      expect(await sync()).toBe(true);
      expect(await valueOf("greeting")).toBe("merhaba");
    });
    // An answer with no rows at all names no head, so no table is skipped.
    const real = cloud.client();
    harness.cloud = { client: () => ({ ...real, rpc: (name: string, args?: Record<string, unknown>) => (name === "sync_cursors" ? { abortSignal: async () => ({ data: null, error: null }) } : real.rpc(name, args)) }) };
    await on("B", async () => {
      cloud.requests.length = 0;
      expect(await sync()).toBe(true);
      expect(cloud.requests).toContain("select settings");
    });
  });

  it("fails the sync, and keeps its place, when a table's pull fails", async () => {
    await on("A", async () => {
      await put("greeting", "merhaba");
      cloud.failOn.set("select settings", { message: "connection reset", code: "08006" });
      expect(await sync()).toBe(false);
      expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errGeneric });
      expect(await sync()).toBe(true);
    });
    await on("A", async () => {
      // The pull skips what has not moved, so this session's one request for memberships is the sweep's.
      cloud.failOn.set("select cabinet_members", { message: "Failed to fetch" });
      expect(await sync(), "a membership sweep that fails fails the sync").toBe(false);
      expect(useSyncStatus.getState(), "with the server's own words, not a read of its empty answer").toMatchObject({ state: "error", error: tr.sync.errNetwork });
      expect(await sync()).toBe(true);
    });
  });

  it("names a set-aside row by its key, and has nothing to send for a table this build does not know", async () => {
    await on("A", async () => {
      const insert = dbA(
        "INSERT INTO sync_dead_letters (outbox_id, table_name, row_id, payload, reason, quarantined_at) VALUES (?, ?, ?, ?, ?, '2026-09-27T00:00:00.000Z')",
      );
      insert.run(1, "settings", "019f6bba-2c65-7ea8-a6c9-96d891155e04", '{"key":"greeting"}', "refused");
      insert.run(2, "baskets", "019f6bba-2c65-7ea8-a6c9-96d891155e05", '{"name":5}', "invalid_row");
      const letters = await readDeadLetters();
      expect(letters.map((letter) => letter.subject)).toEqual(["greeting", null]);
      expect(await retryDeadLetter(letters[1]!.id)).toBe("unsupported");
    });
  });

});

describe("the session", () => {
  it("tries again after 5 s, then after 10 s, while the server cannot be reached", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // vi.waitFor moves fake clocks on its own; this lets a run finish with the clock held.
    const settle = async () => {
      for (let turn = 0; turn < 200; turn++) await vi.advanceTimersByTimeAsync(0);
    };
    try {
      await on("A", async () => {
        await put("greeting", "merhaba");
        const upserts = () => cloud.requests.filter((request) => request === "upsert settings").length;
        cloud.failures.push({ message: "Failed to fetch" }, { message: "Failed to fetch" });
        // The write's own sync, 1.5 s after it, is the first try.
        await vi.advanceTimersByTimeAsync(1500);
        await settle();
        expect(upserts()).toBe(1);
        expect(useSyncStatus.getState()).toMatchObject({ state: "error", error: tr.sync.errNetwork });
        await vi.advanceTimersByTimeAsync(4999);
        expect(upserts(), "not before 5 s").toBe(1);
        await vi.advanceTimersByTimeAsync(1);
        await settle();
        expect(upserts()).toBe(2);
        await vi.advanceTimersByTimeAsync(9999);
        expect(upserts(), "twice as long the second time").toBe(2);
        await vi.advanceTimersByTimeAsync(1);
        await settle();
        expect(upserts()).toBe(3);
        expect(useSyncStatus.getState().state).toBe("idle");
        expect(await pendingOutboxCount()).toBe(0);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing of a failure that reaches a session which has ended", async () => {
    harness.db = devices.A;
    startSyncSession(USER);
    await put("greeting", "merhaba");
    const release = cloud.hold("upsert settings");
    const running = sync();
    await vi.waitFor(() => expect(cloud.requests).toContain("upsert settings"));
    const stopping = stopSyncSession();
    cloud.failures.push({ message: "Failed to fetch" });
    useSyncStatus.getState().set({ state: "idle", error: null });
    release();
    await stopping;
    expect(await running).toBe(false);
    expect(useSyncStatus.getState(), "the next session starts from its own state").toMatchObject({ error: null });
  });

  it("reads an app with no version as one that has had no look yet", async () => {
    harness.version = undefined as unknown as string;
    await on("A", async () => {
      await put("greeting", "merhaba");
      expect(await sync()).toBe(true);
    });
  });

  it("flushes the outbox without pulling, for a sign-out, and sends a photo and a file their rows went up without", async () => {
    await on("A", async () => {
      await boxWithPhoto();
      await addDocument(
        signedIn,
        { kind: "prescription", title: "Reçete", personId: null, issuedOn: null, note: null, reference: null },
        { base64: Buffer.from("%PDF-1.7 reçete").toString("base64"), type: "pdf" },
      );
      await sync();
      // As a purge that removed them leaves each: named by a row the server holds, and unsent.
      devices.A.exec("UPDATE photos SET uploaded_at = NULL; UPDATE document_files SET uploaded_at = NULL");
      cloud.objects.clear();
      cloud.documentObjects.clear();
      cloud.requests.length = 0;
      await put("greeting", "merhaba");
      expect([await unsentPhotoCount(), await unsentDocumentCount()]).toEqual([1, 1]);
      await flushOutbox(USER);
      expect([await pendingOutboxCount(), await unsentPhotoCount(), await unsentDocumentCount()]).toEqual([0, 0, 0]);
      expect([cloud.objects.size, cloud.documentObjects.size]).toEqual([2, 1]);
      expect(cloud.requests.filter((request) => request.startsWith("select") || request.startsWith("rpc"))).toEqual([]);
    });
  });
});

describe("photos", () => {
  it("sends a product's, a person's and a household's photo before their rows", async () => {
    const ids = await on("A", async () => {
      await addPackage(USER, { name: "Parol" }, { unit: "tablet" }, 1000);
      const product = String((dbA("SELECT id FROM products").get() as { id: string }).id);
      await setPhoto("products", product, { data: JPEG, thumb: JPEG });
      await writeRows([{ table: "people", row: { id: "019f6bba-2c65-7ea8-a6c9-000000000001", cabinetId: USER, name: "Zeynep" } }]);
      await setPhoto("people", "019f6bba-2c65-7ea8-a6c9-000000000001", { data: JPEG, thumb: JPEG });
      await setPhoto("cabinets", await openHousehold(USER, "Ev"), { data: JPEG, thumb: JPEG });
      await sync();
      return dbA("SELECT photo_id FROM products UNION ALL SELECT photo_id FROM people UNION ALL SELECT photo_id FROM cabinets WHERE photo_id IS NOT NULL")
        .all()
        .map((row) => String((row as { photo_id: string }).photo_id));
    });
    for (const [table, photoId] of [["products", ids[0]], ["people", ids[1]], ["cabinets", ids[2]]] as const) {
      const sent = cloud.requests.indexOf(`upload ${photoId}/full.jpg`);
      expect(sent, `${table}: sent at all`).toBeGreaterThanOrEqual(0);
      expect(sent, table).toBeLessThan(cloud.requests.indexOf(`upsert ${table}`));
    }
  });

  it("is never another cabinet's to fetch", async () => {
    const { photoId } = await on("A", async () => {
      const made = await boxWithPhoto();
      await sync();
      return made;
    });
    await on("C", async () => {
      expect((await cloud.client().storage.from("photos").download(`${photoId}/full.jpg`)).error).toMatchObject({ status: 404 });
    });
  });
});

describe("a shared cabinet", () => {
  const HOUSE = "0190a000-0000-7000-8000-00000000a0a0";
  const count = (device: DatabaseSync, sql: string) => (device.prepare(sql).get() as { n: number }).n;

  /** C's household with a box in it, then A's own box synced, so every cursor on A is past the household's rows; then A is let in. */
  async function joined(role: "editor" | "viewer" = "editor"): Promise<{ box: string; mine: string }> {
    cloud.insertAsServer("cabinets", { id: HOUSE, owner_id: OTHER, name: "Ev" });
    const box = await on("C", async () => {
      const made = await addPackage(HOUSE, { name: "Ventolin" }, { unit: "doz" }, 200_000);
      await sync();
      return made;
    });
    const mine = await on("A", async () => {
      const made = await addPackage(USER, { name: "Parol", gtin: "8699546090112" }, { unit: "tablet" }, 20_000);
      await sync();
      return made;
    });
    cloud.insertAsServer("cabinet_members", { id: "0190a000-0000-7000-8000-00000000b0b1", cabinet_id: HOUSE, user_id: OTHER, role: "owner", name: "Can", seen_at: null });
    cloud.insertAsServer("cabinet_members", { id: "0190a000-0000-7000-8000-00000000b0b2", cabinet_id: HOUSE, user_id: USER, role, name: "Ece", seen_at: null });
    return { box, mine };
  }

  it("sends a leave made while a sync runs before it lets the cabinet go", async () => {
    await joined();
    await on("A", async () => {
      await sync();
      const release = cloud.hold("rpc sync_cursors");
      const run = sync();
      await vi.waitFor(() => expect(cloud.requests.at(-1)).toBe("rpc sync_cursors"));
      await removeMember("0190a000-0000-7000-8000-00000000b0b2");
      release();
      await run;
      await sync();
    });
    expect(cloud.rows("cabinet_members").find((row) => row.user_id === USER)?.deleted_at, "the owner hears it").not.toBeNull();
    expect(count(devices.A, `SELECT COUNT(*) AS n FROM cabinets WHERE id = '${HOUSE}'`)).toBe(0);
  });

  it("carries the name a person gives themselves to every household and to their own person, and brings a later membership to it", async () => {
    const seen = (house: string) => cloud.rows("cabinet_members").filter((row) => row.cabinet_id === house).map((row) => [row.user_id, row.name]);
    const LATER = HOUSE.replace(/^./, "1");
    await joined();
    await on("A", async () => {
      await sync();
      const person = await addNamed("people", USER, "Ben");
      const other = await addNamed("people", USER, "Deniz");
      await chooseProfile("me", USER, person);
      expect(memberNameOf(await readSettings())).toBeNull();
      await setMemberName(USER, "  Ece   Su ");
      expect(memberNameOf(await readSettings())).toBe("Ece Su");
      expect(dbA("SELECT id, name FROM people ORDER BY name").all()).toEqual([{ id: other, name: "Deniz" }, { id: person, name: "Ece Su" }]);
      await sync();
      expect(seen(HOUSE)).toEqual([[OTHER, "Can"], [USER, "Ece Su"]]);
      await expect(setMemberName(USER, "  ")).rejects.toThrow("A member needs a name");
      inHousehold(LATER);
      await sync();
      await sync();
      cloud.requests.length = 0;
      await sync();
      expect(cloud.requests.filter((request) => request.startsWith("upsert")), "nothing more to say").toEqual([]);
    });
    expect(seen(LATER)).toEqual([[OTHER, "Can"], [USER, "Ece Su"]]);
  });

  it("fetches a cabinet whole the first time its membership arrives, older than every cursor", async () => {
    const { box, mine } = await joined();
    // Someone's copy of A's own product id, in the household: it must not move A's.
    const product = String(cloud.rows("products").find((row) => row.cabinet_id === USER)!.id);
    cloud.insertAsServer("products", { cabinet_id: HOUSE, id: product, name: "Başka" });
    await on("A", async () => {
      expect(await sync(), String(useSyncStatus.getState().error)).toBe(true);
      expect(await remainingMilli(box)).toBe(200_000);
      expect(await remainingMilli(mine)).toBe(20_000);
    });
    expect(dbA("SELECT cabinet_id, name FROM products WHERE id = ?").get(product), "the device's own row stays its own").toEqual({ cabinet_id: USER, name: "Parol" });
    expect(count(devices.A, `SELECT COUNT(*) AS n FROM cabinets WHERE id = '${HOUSE}'`)).toBe(1);
    expect(count(devices.A, `SELECT COUNT(*) AS n FROM cabinet_members WHERE cabinet_id = '${HOUSE}'`)).toBe(2);
    cloud.requests.length = 0;
    await on("A", sync);
    expect(cloud.requests.filter((request) => request === "select packages"), "once a device").toEqual([]);

    // A's use in the household reaches its owner.
    await on("A", () => takeFrom(box, 1000));
    await on("A", sync);
    expect(await on("C", async () => (await sync(), remainingMilli(box)))).toBe(199_000);
  });

  it("drops the cabinet, and what was still to send for it, once the person is removed", async () => {
    const { box, mine } = await joined();
    await on("A", sync);
    await on("A", () => takeFrom(box, 1000));
    const member = cloud.tables.get("cabinet_members")!.get("0190a000-0000-7000-8000-00000000b0b2")!;
    cloud.tables.get("cabinet_members")!.set(String(member.id), { ...member, deleted_at: "2030-01-02T00:00:00.000000+00:00", tombstone_version: 1, updated_at: "2031-01-01T00:00:00.000000+00:00" });
    await on("A", async () => {
      await sync();
      expect(await remainingMilli(box)).toBe(0);
      expect(await remainingMilli(mine), "A's own cabinet stays").toBe(20_000);
    });
    for (const table of ["cabinets", "packages", "package_moves", "products"]) {
      const column = table === "cabinets" ? "id" : "cabinet_id";
      expect(count(devices.A, `SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = '${HOUSE}'`), table).toBe(0);
    }
    expect(count(devices.A, "SELECT COUNT(*) AS n FROM outbox") + count(devices.A, "SELECT COUNT(*) AS n FROM sync_dead_letters"), "nothing waits for a cabinet the server will not take it into").toBe(0);
    expect(count(devices.A, "SELECT COUNT(*) AS n FROM sync_state WHERE table_name LIKE 'cabinet:%'"), "nor any mark of having fetched it").toBe(0);
  });

  it("fetches the cabinet whole again for a person removed and let back in between two syncs", async () => {
    const { box } = await joined();
    await on("A", sync);
    await on("C", async () => {
      await takeFrom(box, 5000);
      await sync();
    });
    // While A was out, a pull passed C's use unseen; A's own removal it never saw.
    dbA("UPDATE sync_state SET last_pulled_at = '2099-01-01T00:00:00.000000+00:00|ffffffff-ffff-4fff-bfff-ffffffffffff' WHERE table_name = 'package_moves'").run();
    const member = cloud.tables.get("cabinet_members")!.get("0190a000-0000-7000-8000-00000000b0b2")!;
    cloud.tables.get("cabinet_members")!.set(String(member.id), { ...member, deleted_at: null, tombstone_version: 1, updated_at: "2031-01-01T00:00:00.000000+00:00" });
    await on("A", async () => {
      await sync();
      expect(await remainingMilli(box)).toBe(195_000);
    });
    expect(dbA("SELECT table_name FROM sync_state WHERE table_name LIKE 'cabinet:%'").all(), "one mark a cabinet").toEqual([{ table_name: `cabinet:${HOUSE}@1` }]);
  });

  it("lets a viewer read the household and sends none of its writes", async () => {
    const { box } = await joined("viewer");
    await on("A", async () => {
      await sync();
      await takeFrom(box, 1000);
      await sync();
    });
    expect(count(devices.A, "SELECT COUNT(*) AS n FROM sync_dead_letters"), "set aside, as any refused row").toBe(1);
    expect(await on("C", async () => (await sync(), remainingMilli(box)))).toBe(200_000);
  });

  it("drops a household whose owner deleted the account, which no pull would have said, and only the membership of another member who did", async () => {
    const { box } = await joined();
    const third = "33333333-3333-4333-8333-333333333333";
    cloud.insertAsServer("cabinet_members", { id: "0190a000-0000-7000-8000-00000000b0b3", cabinet_id: HOUSE, user_id: third, role: "editor", name: "Deniz", seen_at: null });
    await on("A", sync);
    cloud.deleteAccount(third);
    await on("A", async () => {
      await sync();
      expect(await remainingMilli(box)).toBe(200_000);
    });
    expect(dbA("SELECT user_id FROM cabinet_members ORDER BY user_id").all(), "its membership goes, the others stay").toEqual([{ user_id: USER }, { user_id: OTHER }]);
    cloud.deleteAccount(OTHER);
    // A full page proves nothing gone; rows older than the cursor reach no pull.
    const page = cloud.tables.get("cabinet_members")!;
    const full = Array.from({ length: (await import("../../src/kit/sync/engine")).SWEEP_LIMIT }, (_, n) => `full-${n}`);
    for (const id of full) page.set(id, { id, user_id: USER, updated_at: "2000-01-01T00:00:00Z" });
    await on("A", async () => {
      await sync();
      expect(await remainingMilli(box), "a full page drops nothing").toBe(200_000);
    });
    for (const id of full) page.delete(id);
    await on("A", async () => {
      await sync();
      expect(await remainingMilli(box)).toBe(0);
    });
    expect(count(devices.A, `SELECT COUNT(*) AS n FROM cabinet_members`)).toBe(0);
  });

  it("hides a household its owner deleted from every read at once, and forgets it with its rows a week on", async () => {
    const { mine } = await joined();
    await on("A", sync);
    await on("C", async () => {
      await sync();
      await deleteRows("cabinets", [HOUSE]);
      await sync();
    });
    await on("A", async () => {
      await sync();
      expect((await readCabinet()).map((product) => product.boxes[0]!.id), "only A's own").toEqual([mine]);
    });
    expect(count(devices.A, `SELECT COUNT(*) AS n FROM packages WHERE cabinet_id = '${HOUSE}'`), "kept within the week").toBe(1);
    dbA("UPDATE cabinets SET deleted_at = ? WHERE id = ?").run(new Date(Date.now() - 8 * 86_400_000).toISOString(), HOUSE);
    await on("A", sync);
    for (const table of ["cabinets", "cabinet_members", "packages", "products"]) {
      const column = table === "cabinets" ? "id" : "cabinet_id";
      expect(count(devices.A, `SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = '${HOUSE}'`), table).toBe(0);
    }
    expect(await on("A", () => remainingMilli(mine)), "A's own cabinet stays").toBe(20_000);
  });

  it("keeps a deleted household's rows from a device that first fetches it then, and brings them with the undo", async () => {
    const { box } = await joined();
    const deleted = await on("C", async () => (await sync(), await deleteRows("cabinets", [HOUSE]))!);
    await on("C", sync);
    await on("A", sync);
    expect(count(devices.A, `SELECT COUNT(*) AS n FROM packages WHERE cabinet_id = '${HOUSE}'`), "the server hid them").toBe(0);
    expect(count(devices.A, `SELECT COUNT(*) AS n FROM cabinets WHERE id = '${HOUSE}' AND deleted_at IS NOT NULL`), "but said the delete").toBe(1);
    await on("C", async () => {
      await undoRows(deleted);
      await sync();
    });
    await on("A", async () => {
      await sync();
      expect(await remainingMilli(box)).toBe(200_000);
    });
    expect(dbA("SELECT table_name FROM sync_state WHERE table_name LIKE 'cabinet:%' ORDER BY table_name").all()).toEqual([
      { table_name: `cabinet:${HOUSE}@0` },
      { table_name: `cabinet:${HOUSE}~1` },
    ]);
    cloud.requests.length = 0;
    await on("A", sync);
    expect(cloud.requests.filter((request) => request === "select packages"), "once a delete").toEqual([]);
  });

  it("sends again, once the household is back, what the server refused while it was deleted", async () => {
    const { box } = await joined();
    await on("A", sync);
    const deleted = await on("C", async () => (await sync(), await deleteRows("cabinets", [HOUSE]))!);
    await on("C", sync);
    await on("A", async () => {
      await takeFrom(box, 1000);
      await sync();
    });
    expect(count(devices.A, "SELECT COUNT(*) AS n FROM sync_dead_letters"), "refused into a deleted household").toBe(1);
    expect(useSyncStatus.getState().state, "kept for the undo, it asks nothing of A").toBe("idle");
    expect(await on("A", pendingOutboxCount), "nor of a sign-out, which would warn of a row no screen shows").toBe(0);
    await on("C", async () => {
      await undoRows(deleted);
      await sync();
    });
    await on("A", sync);
    expect(count(devices.A, "SELECT COUNT(*) AS n FROM sync_dead_letters")).toBe(0);
    await on("A", sync);
    expect(await on("C", async () => (await sync(), remainingMilli(box)))).toBe(199_000);
    expect(await on("A", () => remainingMilli(box)), "A kept its use through the fetch").toBe(199_000);
  });
});

describe("an invitation into a household (F2.2)", () => {
  const HOUSE = "0190a000-0000-7000-8000-00000000c0c0";
  const SECOND = "0190a000-0000-7000-8000-00000000c0c1";
  const MINE = "0190a000-0000-7000-8000-00000000c0c2";
  const received = () => useOffers.getState().received;
  const household = (id: string, name: string) => writeRows([{ table: "cabinets", row: { id, ownerId: OTHER, name } }]);

  /** C's household with a box in it, made a moment ago and not yet sent, and A let in by C's link. */
  async function invited(): Promise<string> {
    const { token, box } = await on("C", async () => {
      await household(HOUSE, "Ev");
      const made = await addPackage(HOUSE, { name: "Ventolin" }, { unit: "doz" }, 200_000);
      const sent = vi.fn(sync);
      const link = await createInvite(HOUSE, "editor", "Can", sent);
      expect(sent, "the household goes to the server first").toHaveBeenCalledTimes(1);
      return { token: (link as { token: string }).token, box: made };
    });
    await on("A", async () => {
      expect(await peekInvite(token)).toEqual({ name: "Ev", inviter: "Can", role: "editor" });
      expect(await acceptInvite(token, "Ece")).toEqual({ cabinetId: HOUSE });
      expect(await acceptInvite(token, "Ece"), "a link works once").toEqual({ refused: tr.sharing.errInvite });
    });
    return box;
  }

  it("lets the person in, and the household arrives with their next sync", async () => {
    const box = await invited();
    await on("A", async () => {
      expect(await remainingMilli(box)).toBe(0);
      await sync();
      expect(await remainingMilli(box)).toBe(200_000);
    });
    expect(dbA("SELECT user_id, role, name FROM cabinet_members ORDER BY role").all()).toEqual([
      { user_id: USER, role: "editor", name: "Ece" },
      { user_id: OTHER, role: "owner", name: "Can" },
    ]);
  });

  it("says why an invitation could not be made, used or taken back", async () => {
    await invited();
    await on("C", async () => {
      const sent = vi.fn(sync);
      expect(await createInvite(OTHER, "editor", "Can", sent)).toEqual({ refused: tr.sharing.errPersonal });
      expect(sent, "only a household the server lacks is sent and asked again").not.toHaveBeenCalled();
      const link = (await createInvite(HOUSE, "viewer", "Can", sync)) as { token: string };
      expect(await cancelInvites(HOUSE)).toEqual({ cancelled: 1 });
      expect(await peekInvite(link.token), "taken back, it leads nowhere").toBeNull();
      cloud.failures.push({ message: "boom", code: "XX000" });
      expect(await peekInvite(link.token), "a refusal is said, not read as a link that leads nowhere").toEqual({ refused: tr.sharing.errGeneric });
      cloud.failures.push({ message: "TypeError: Failed to fetch" }, { message: "boom", code: "XX000" });
      expect(await cancelInvites(HOUSE)).toEqual({ refused: tr.sync.errNetwork });
      expect(await cancelInvites(HOUSE)).toEqual({ refused: tr.sharing.errGeneric });
    });
    await on("A", async () => {
      const sent = vi.fn(sync);
      expect(await createInvite(HOUSE, "editor", "Ece", sent), "only the owner invites").toEqual({ refused: tr.sharing.errNotOwner });
      expect(sent, "sent, then asked once more").toHaveBeenCalledTimes(1);
    });
    harness.cloud = { client: () => null };
    expect(await acceptInvite("a".repeat(64), "Ece")).toEqual({ refused: tr.auth.errNotConfigured });
  });

  it("reaches someone already in a household as an offer with their next sync, and lets them in once they accept", async () => {
    await invited();
    // A offers one of their own first, which waits on C, never on A.
    await on("A", async () => {
      await writeRows([{ table: "cabinets", row: { id: MINE, ownerId: USER, name: "Yazlık" } }]);
      expect(await offerCabinet(MINE, OTHER, "editor", "Ece", sync)).toEqual({ offered: true });
    });
    await on("C", async () => {
      await household(SECOND, "Annemler");
      expect(await offerCabinet(SECOND, USER, "viewer", "Can", sync)).toEqual({ offered: true });
      expect(await offerCabinet(HOUSE, USER, "editor", "Can", sync), "told who is in, not that a link expired").toEqual({ refused: tr.sharing.errAlreadyIn });
    });
    await on("A", async () => {
      expect(received()).toEqual([]);
      await sync();
      expect(received()).toEqual([{ cabinetId: SECOND, cabinetName: "Annemler", role: "viewer", fromName: "Can", to: USER }]);
      cloud.requests.length = 0;
      await sync();
      expect(cloud.requests.filter((request) => request === "rpc cabinet_offers"), "asked again only when they change").toEqual([]);
      expect(await answerOffer(SECOND, true, "Ece")).toEqual({ cabinetId: SECOND });
      expect(received(), "gone at once, not at the next sync").toEqual([]);
      await sync();
      expect(received()).toEqual([]);
    });
    expect(dbA(`SELECT role FROM cabinet_members WHERE cabinet_id = '${SECOND}' AND user_id = '${USER}'`).get()).toEqual({ role: "viewer" });
  });

  it("forgets the offers with the session, follows a withdrawal, and tries again when they do not arrive", async () => {
    await invited();
    await on("C", async () => {
      await household(SECOND, "Annemler");
      await household(MINE, "Yazlık");
      await offerCabinet(SECOND, USER, "editor", "Can", sync);
      const sent = vi.fn(sync);
      expect(await offerCabinet(MINE, USER, "editor", "Can", sent)).toEqual({ offered: true });
      expect(sent, "a household the server holds is not sent again").not.toHaveBeenCalled();
    });
    await on("A", async () => {
      cloud.failOn.set("rpc cabinet_offers", { message: "TypeError: fetch failed" });
      expect(await sync(), "the sync owes nothing to the offers").toBe(true);
      expect(received()).toEqual([]);
      await sync();
      expect(received()).toHaveLength(2);
      expect(await answerOffer(MINE, false, "Ece")).toEqual({ cabinetId: null });
      expect(received().map((offer) => offer.cabinetId), "declining one leaves the other").toEqual([SECOND]);
    });
    await on("A", async () => expect(received(), "a new session starts empty").toEqual([]));
    await on("C", async () => {
      await sync();
      expect(received(), "the one who offered has nothing waiting").toEqual([]);
      expect(await offerCabinet(SECOND, USER, null, "Can", sync)).toEqual({ offered: true });
    });
    await on("A", async () => {
      await sync();
      expect(received(), "withdrawn").toEqual([]);
      expect(await answerOffer(SECOND, true, "Ece"), "a withdrawn offer cannot be accepted").toEqual({ refused: tr.sharing.errInvite });
    });
  });
});

describe("documents", () => {
  const HOUSE = "0190a000-0000-7000-8000-00000000c0c0";
  const PDF = Buffer.from("%PDF-1.7 reçete").toString("base64");
  const FIELDS = { kind: "prescription", title: "Reçete", personId: null, issuedOn: null, note: null, reference: null } as const;

  /** C's household with A in it, and C's prescription there, sent. */
  async function shared(): Promise<{ id: string; fileId: string }> {
    inHousehold(HOUSE);
    const id = await on("C", async () => {
      const made = await addDocument(HOUSE, FIELDS, { base64: PDF, type: "pdf" });
      expect(await sync()).toBe(true);
      return made;
    });
    return { id, fileId: String(cloud.rows("documents").find((row) => row.id === id)!.file_id) };
  }

  it("sends a file after its row, and a member fetches it only when opening it", async () => {
    const { fileId } = await shared();
    expect(cloud.requests.indexOf(`upload ${fileId}/file.pdf`)).toBeGreaterThan(cloud.requests.indexOf("upsert documents"));
    await on("A", async () => {
      expect(await sync()).toBe(true);
      expect(await readDocuments()).toEqual([expect.objectContaining({ title: "Reçete", fileType: "pdf" })]);
      expect(dbA("SELECT COUNT(*) AS n FROM document_files").get(), "not after a pull").toEqual({ n: 0 });
      expect(await fetchDocumentFile(fileId, "pdf")).toBe(PDF);
      expect(dbA("SELECT COUNT(*) AS n FROM document_files WHERE id = ?").get(fileId), "kept once fetched").toEqual({ n: 1 });
      expect(await fetchDocumentFile(fileId, "jpeg"), "never as a type its bytes are not").toBeNull();
    });
  });

  it("finishes a send cut short, Storage holding the file already", async () => {
    const { fileId } = await shared();
    await on("C", async () => {
      devices.C.prepare("UPDATE document_files SET uploaded_at = NULL").run();
      expect(await sync()).toBe(true);
      expect(devices.C.prepare("SELECT uploaded_at IS NOT NULL AS sent FROM document_files WHERE id = ?").get(fileId)).toEqual({ sent: 1 });
    });
  });

  it("holds no sync for a file that could not go, and sends it with the next", async () => {
    cloud.failOn.set("upload ", { message: "Failed to fetch" });
    const { fileId } = await shared();
    expect(cloud.documentObjects.size).toBe(0);
    await on("C", async () => {
      expect(await fetchDocumentFile(fileId, "pdf"), "read from the device, unsent").toBe(PDF);
      expect(cloud.requests.filter((request) => request.startsWith("download"))).toEqual([]);
      expect(await sync()).toBe(true);
    });
    expect([...cloud.documentObjects.keys()]).toEqual([`${fileId}/file.pdf`]);
  });

  it("leaves the household it is moved out of, file and all, and is still its sender's", async () => {
    const { id, fileId } = await shared();
    await on("A", async () => {
      await sync();
      await fetchDocumentFile(fileId, "pdf");
    });
    await on("C", async () => {
      await moveDocument(id, OTHER);
      expect(await sync()).toBe(true);
      expect(await readDocuments()).toEqual([expect.objectContaining({ cabinetId: OTHER, title: "Reçete" })]);
      expect(await fetchDocumentFile(fileId, "pdf")).toBe(PDF);
    });
    await on("A", async () => {
      expect(await sync()).toBe(true);
      expect(await readDocuments()).toEqual([]);
      expect(dbA("SELECT COUNT(*) AS n FROM document_files").get(), "nor kept on the device").toEqual({ n: 0 });
      expect((await cloud.client().storage.from("documents").download(`${fileId}/file.pdf`)).error).toMatchObject({ status: 404 });
    });
    expect(cloud.rows("documents").find((row) => row.id === id), "nothing an editor bringing it back would read").toMatchObject({ title: "", note: null, file_id: null });
  });

  it("undoes a move after it was sent, the server's naming of its writer notwithstanding", async () => {
    const { id, fileId } = await shared();
    await on("C", async () => {
      const moved = (await moveDocument(id, OTHER))!;
      expect(await sync()).toBe(true);
      expect(cloud.rows("documents").find((row) => row.id === moved.id)).toMatchObject({ created_by: OTHER });
      await undoRows(moved.written);
      expect(await sync()).toBe(true);
    });
    expect(cloud.rows("documents").find((row) => row.id === id)).toMatchObject({ cabinet_id: HOUSE, title: "Reçete", file_id: fileId, deleted_at: null });
  });

  it("tells a file Storage does not have from a Storage or a network that did not answer", async () => {
    const { fileId } = await shared();
    await on("A", async () => {
      await sync();
      cloud.downloadFailure = { message: "Internal error", status: 500 };
      await expect(fetchDocumentFile(fileId, "pdf")).rejects.toThrow("document download");
      cloud.downloadFailure = { message: "Failed to fetch" };
      await expect(fetchDocumentFile(fileId, "pdf")).rejects.toThrow("document download");
      cloud.downloadFailure = { message: "Object not found", status: 404 };
      expect(await fetchDocumentFile(fileId, "pdf"), "not there is an answer").toBeNull();
      cloud.downloadFailure = null;
      expect(await fetchDocumentFile("../" + fileId, "pdf"), "a name that is not a file's").toBeNull();
      expect(cloud.requests.filter((request) => request.startsWith("download ../")), "nor asked of Storage").toEqual([]);
      cloud.documentObjects.set(`${fileId}/file.jpg`, cloud.documentObjects.get(`${fileId}/file.pdf`)!);
      expect(await fetchDocumentFile(fileId, "jpeg"), "never as a type its bytes are not").toBeNull();
      expect(await fetchDocumentFile(fileId, "pdf")).toBe(PDF);
    });
  });

  it("passes over a file Storage refuses for good, and asks no more until it is retried", async () => {
    cloud.failOn.set("upload ", { message: "Payload too large", status: 413 });
    const { id, fileId } = await shared();
    await on("C", async () => {
      const before = cloud.requests.length;
      expect(await sync()).toBe(true);
      expect(asked(before, "upload")).toEqual([]);
      const [letter] = await readDeadLetters();
      expect(letter, "waits under Bekleyen Kayıtlar, named by its document").toMatchObject({ tableName: "document_files", rowId: fileId, reason: "refused", subject: FIELDS.title });
      await dismissDeadLetter(letter!.id);
      expect((await pendingOutboxCount()) + (await unsentDocumentCount()), "given up, nothing waits, so a freeze may go").toBe(0);
      expect(devices.C.prepare("SELECT 1 AS kept FROM document_files WHERE id = ?").get(fileId), "kept on the device").toEqual({ kept: 1 });
      // Deleted and taken back, with a sync in between: the one copy is still here.
      const written = await deleteRows("documents", [id]);
      expect(await sync()).toBe(true);
      await undoRows(written!);
      expect(await fetchDocumentFile(fileId, "pdf"), "found again by an undo").toBe(PDF);
    });
    expect(cloud.documentObjects.has(`${fileId}/file.pdf`)).toBe(false);
  });

  it("forgets the clue of a refused file no live document names any more", async () => {
    cloud.failOn.set("upload ", { message: "Payload too large", status: 413 });
    const { id } = await shared();
    await on("C", async () => {
      await sync();
      expect(await readDeadLetters()).toHaveLength(1);
      await deleteRows("documents", [id]);
      await sync();
      expect(await readDeadLetters(), "nothing left to ask the person about").toEqual([]);
      expect(await pendingOutboxCount(), "so sign-out does not wait on it").toBe(0);
    });
  });

  it("removes, a month on, the files no live row names, and keeps a named one", async () => {
    const { id, fileId } = await shared();
    const kept = await on("C", async () => {
      const other = await addDocument(HOUSE, { ...FIELDS, title: "Tahlil" }, { base64: PDF, type: "pdf" });
      await deleteRows("documents", [id]);
      expect(await sync()).toBe(true);
      return String(cloud.rows("documents").find((row) => row.id === other)!.file_id);
    });
    expect(cloud.documentObjects.size, "within the month, Storage keeps it").toBe(2);
    const unnamed = cloud.documentObjects.get(`${fileId}/file.pdf`)!;
    for (let at = 1; at < 200; at += 1) cloud.documentObjects.set(`0190d000-0000-7000-8000-${String(at).padStart(12, "0")}/file.pdf`, { ...unnamed });
    for (const object of cloud.documentObjects.values()) object.at -= 31 * 86_400_000;
    devices.C.prepare("INSERT INTO document_files (id, data, created_at) VALUES ('unsent', ?, ?)").run(PDF, new Date(Date.now() - 29 * 86_400_000).toISOString());
    // Past the minute an undo may still ask for its file.
    devices.C.prepare("UPDATE documents SET deleted_at = ? WHERE id = ?").run(new Date(Date.now() - 61_000).toISOString(), id);
    const before = cloud.requests.length;
    await on("C", () => sync());
    expect(asked(before, "remove"), "a hundred at a time").toEqual(["remove 100", "remove 100"]);
    expect([...cloud.documentObjects.keys()]).toEqual([`${kept}/file.pdf`]);
    expect(devices.C.prepare("SELECT id FROM document_files ORDER BY id").all(), "the device's goes once Storage had it; one never sent waits the month").toEqual([{ id: kept }, { id: "unsent" }]);
    devices.C.prepare("UPDATE document_files SET created_at = ? WHERE id = 'unsent'").run(new Date(Date.now() - 31 * 86_400_000).toISOString());
    await on("C", () => sync());
    expect(devices.C.prepare("SELECT id FROM document_files").all()).toEqual([{ id: kept }]);
    expect(fileId).not.toBe(kept);
  });

  it("drops a file the device no longer may read at every sync, and asks Storage once a session", async () => {
    await on("C", async () => {
      devices.C.prepare("INSERT INTO document_files (id, data, created_at, uploaded_at) VALUES ('fetched', ?, ?, ?)").run(PDF, nowIsoOf(), nowIsoOf());
      const rpc = vi.fn(async () => ({ data: [], error: null }));
      const signal = new AbortController().signal;
      const client = { rpc } as unknown as Parameters<typeof sweepUnnamedDocuments>[0];
      await sweepUnnamedDocuments(client, signal);
      expect(devices.C.prepare("SELECT COUNT(*) AS n FROM document_files").get()).toEqual({ n: 0 });
      devices.C.prepare("INSERT INTO document_files (id, data, created_at, uploaded_at) VALUES ('revoked', ?, ?, ?)").run(PDF, nowIsoOf(), nowIsoOf());
      await sweepUnnamedDocuments(client, signal);
      expect(devices.C.prepare("SELECT COUNT(*) AS n FROM document_files").get(), "a reader left out drops it at the next sync").toEqual({ n: 0 });
      expect(rpc).toHaveBeenCalledTimes(1);
    });
  });

  it("fails no sync when the sweep cannot list or remove, and sweeps with a later one", async () => {
    const { id } = await shared();
    await on("C", async () => {
      await deleteRows("documents", [id]);
      expect(await sync()).toBe(true);
    });
    for (const object of cloud.documentObjects.values()) object.at -= 31 * 86_400_000;
    for (const failing of ["rpc unnamed_documents", "remove "]) {
      cloud.failOn.set(failing, { message: "Failed to fetch" });
      await on("C", async () => expect(await sync()).toBe(true));
      expect(cloud.documentObjects.size, failing).toBe(1);
    }
    await on("C", () => sync());
    expect(cloud.documentObjects.size).toBe(0);
  });

  it("goes with the account that sent it", async () => {
    const { fileId } = await shared();
    const sent = cloud.documentObjects.get(`${fileId}/file.pdf`)!;
    for (let at = 1; at < 200; at += 1) cloud.documentObjects.set(`0190d000-0000-7000-8000-${String(at).padStart(12, "0")}/file.pdf`, { ...sent });
    const purge = () => SESSION_PARTS.purge[0]!(cloud.client() as unknown as Parameters<(typeof SESSION_PARTS.purge)[number]>[0], "");
    for (const failing of ["rpc own_document_objects", "remove "]) {
      cloud.failOn.set(failing, { message: "Failed to fetch" });
      await expect(on("C", purge), failing).rejects.toThrow("document purge");
    }
    expect(cloud.documentObjects.size, "kept while the purge failed").toBe(200);
    const before = cloud.requests.length;
    await on("C", purge);
    expect(asked(before, "remove"), "a hundred at a time").toEqual(["remove 100", "remove 100"]);
    expect(cloud.documentObjects.size).toBe(0);
    expect(devices.C.prepare("SELECT uploaded_at FROM document_files WHERE id = ?").get(fileId), "marked unsent, should the account survive").toEqual({ uploaded_at: null });
  });

  it("counts no refused file as unsent while its clue waits", async () => {
    cloud.failOn.set("upload ", { message: "Payload too large", status: 413 });
    await shared();
    await on("C", async () => {
      await sync();
      expect(await readDeadLetters()).toHaveLength(1);
      expect(await unsentDocumentCount(), "the clue says so; a freeze does not wait on it twice").toBe(0);
    });
  });

  it("stops sending and sweeping files once the session has ended", async () => {
    const { id } = await shared();
    await on("C", async () => {
      await addDocument(HOUSE, { ...FIELDS, title: "Tahlil" }, { base64: PDF, type: "pdf" });
      const before = cloud.requests.length;
      await expect(sendPendingDocuments(client(), ended())).rejects.toBeInstanceOf(SessionEpochCancelledError);
      expect(asked(before, "upload")).toEqual([]);
      await deleteRows("documents", [id]);
      expect(await sync()).toBe(true);
    });
    for (const object of cloud.documentObjects.values()) object.at -= 31 * 86_400_000;
    await on("C", async () => {
      const before = cloud.requests.length;
      await expect(sweepUnnamedDocuments(client(), ended())).rejects.toBeInstanceOf(SessionEpochCancelledError);
      expect(asked(before, "remove")).toEqual([]);
    });
    expect(cloud.documentObjects.size, "left for a session that is still there").toBe(2);
  });
});

describe("doses", () => {
  const HOUSE = "0190a000-0000-7000-8000-00000000d0d0";
  const DOSE = { dueOn: "2026-10-20", dueTime: "08:00" };

  it("brings a household's plan to a member, who answers it from the household's box, and the last answer is the one both read", async () => {
    inHousehold(HOUSE);
    const { box, plan } = await on("C", async () => {
      const made = await addPackage(HOUSE, { name: "Coraspin" }, { unit: "tablet" }, 30_000);
      const productId = String((devices.C.prepare("SELECT product_id FROM packages").get() as { product_id: string }).product_id);
      const planned = await addDosePlan({ productId, packageId: made, personId: null, amountMilli: 1000, times: ["08:00"], weekdays: 127, startsOn: "2026-10-19", endsOn: null, instructions: null });
      expect(await sync()).toBe(true);
      return { box: made, plan: planned };
    });
    expect(cloud.rows("dose_plans")).toEqual([expect.objectContaining({ id: plan, cabinet_id: HOUSE, created_by: OTHER })]);

    const taken = await on("A", async () => {
      await sync();
      expect((await readDosePlans()).map((each) => [each.id, each.createdBy, each.unit])).toEqual([[plan, OTHER, "tablet"]]);
      await undoRows(await answerDose(plan, DOSE, "taken"));
      expect(await sync()).toBe(true);
      expect(await readDoseAnswers("2026-10-20", "2026-10-20"), "an undo after the sync takes back the row the server stamped").toEqual([]);
      const written = await answerDose(plan, DOSE, "taken");
      expect(await sync()).toBe(true);
      return written;
    });
    expect(cloud.rows("dose_logs")).toEqual([expect.objectContaining({ plan_id: plan, cabinet_id: HOUSE, status: "taken", answered_by: USER, deleted_at: null })]);

    await on("C", async () => {
      await sync();
      expect(await remainingMilli(box)).toBe(29_000);
      expect(await readDoseAnswers("2026-10-20", "2026-10-20")).toEqual([expect.objectContaining({ status: "taken", answeredBy: USER })]);
      await answerDose(plan, DOSE, "skipped");
      expect(await sync()).toBe(true);
    });
    expect(cloud.rows("dose_logs"), "the server names who answered last").toEqual([expect.objectContaining({ status: "skipped", answered_by: OTHER })]);

    await on("A", async () => {
      await sync();
      expect(await remainingMilli(box)).toBe(30_000);
      await expect(undoRows(taken), "an answer given since on another device is not undone from here").rejects.toThrow("Cannot undo");
    });
  });

  it("takes a dose two devices both say was taken, offline, out of the box once", async () => {
    inHousehold(HOUSE);
    const { box, plan } = await on("C", async () => {
      const made = await addPackage(HOUSE, { name: "Coraspin" }, { unit: "tablet" }, 30_000);
      const productId = String((devices.C.prepare("SELECT product_id FROM packages").get() as { product_id: string }).product_id);
      const planned = await addDosePlan({ productId, packageId: made, personId: null, amountMilli: 1000, times: ["08:00"], weekdays: 127, startsOn: "2026-10-19", endsOn: null, instructions: null });
      expect(await sync()).toBe(true);
      await answerDose(planned, DOSE, "taken");
      return { box: made, plan: planned };
    });
    await on("A", async () => {
      await sync();
      await answerDose(plan, DOSE, "taken");
      expect(await sync()).toBe(true);
    });
    await on("C", async () => {
      expect(await sync()).toBe(true);
      expect(await remainingMilli(box)).toBe(29_000);
    });
    expect(cloud.rows("package_moves").filter((move) => move.reason === "use" && move.deleted_at == null)).toHaveLength(1);
  });

  it("gives a dose answered two ways offline the move its last answer wants, once the answer is pulled", async () => {
    inHousehold(HOUSE);
    const { box, plan } = await on("C", async () => {
      const made = await addPackage(HOUSE, { name: "Coraspin" }, { unit: "tablet" }, 30_000);
      const productId = String((devices.C.prepare("SELECT product_id FROM packages").get() as { product_id: string }).product_id);
      const planned = await addDosePlan({ productId, packageId: made, personId: null, amountMilli: 1000, times: ["08:00"], weekdays: 127, startsOn: "2026-10-19", endsOn: null, instructions: null });
      expect(await sync()).toBe(true);
      return { box: made, plan: planned };
    });
    await on("A", async () => {
      await sync();
      // Offline from here: this device never sees the other's move.
      await answerDose(plan, DOSE, "skipped");
    });
    await on("C", async () => {
      await answerDose(plan, DOSE, "taken");
      expect(await sync()).toBe(true);
    });
    await on("A", async () => {
      expect(await sync()).toBe(true);
      expect(await remainingMilli(box), "the move came with the pull, and the answer it brought back took it out").toBe(30_000);
      expect(dbA("SELECT COUNT(*) AS n FROM sync_state WHERE table_name LIKE 'settle:%'").get(), "nothing is left to settle").toEqual({ n: 0 });
      expect(await sync()).toBe(true);
    });
    expect(cloud.rows("dose_logs")).toEqual([expect.objectContaining({ status: "skipped", answered_by: USER })]);
    expect(cloud.rows("package_moves").filter((move) => move.reason === "use" && move.deleted_at == null)).toEqual([]);
    await on("C", async () => {
      expect(await sync()).toBe(true);
      expect(await remainingMilli(box)).toBe(30_000);
      expect(await sync()).toBe(true);
    });
    expect(cloud.rows("package_moves").filter((move) => move.reason === "use" && move.deleted_at == null), "and the other device, settling the same answer, agrees").toEqual([]);
  });
});

describe("photos and files, each call on its own", () => {
  const refusal = { message: "new row violates row-level security policy", status: 403 };

  it("marks a refused photo the moment Storage refuses it, tells whoever listens as it is marked and as it is retried, and keeps the clue of one the device lost", async () => {
    const heard = vi.fn();
    const stop = refusedFiles.subscribe(heard);
    try {
      await on("A", async () => {
        const { photoId } = await boxWithPhoto();
        cloud.failOn.set("upload", refusal);
        await sync();
        expect(refusedFiles.has(photoId), "the row says so at once, not at the next sync").toBe(true);
        expect(heard).toHaveBeenCalledTimes(1);
        const [letter] = await readDeadLetters();

        dbA("DELETE FROM photos WHERE id = ?").run(photoId);
        expect(await retryDeadLetter(letter!.id), "nothing left to offer").toBe("missing");
        expect(await readDeadLetters(), "the only trace left").toHaveLength(1);
        expect(refusedFiles.has(photoId)).toBe(true);
        expect(heard).toHaveBeenCalledTimes(1);

        dbA("INSERT INTO photos (id, data, thumb, created_at) VALUES (?, ?, ?, ?)").run(photoId, JPEG, JPEG, nowIsoOf());
        expect(await retryDeadLetter(letter!.id)).toBe("requeued");
        expect(refusedFiles.has(photoId), "offered again").toBe(false);
        expect(heard).toHaveBeenCalledTimes(2);
        expect(await readDeadLetters()).toEqual([]);
      });
    } finally {
      stop();
    }
  });

  it("keeps the clue of a document file the device no longer holds", async () => {
    await on("A", async () => {
      dbA("INSERT INTO sync_dead_letters (outbox_id, table_name, row_id, payload, reason, quarantined_at) VALUES (-1, 'document_files', ?, '{}', 'refused', ?)").run("gone", nowIsoOf());
      const [letter] = await readDeadLetters();
      expect(await retryDeadLetter(letter!.id)).toBe("missing");
      expect(await readDeadLetters()).toHaveLength(1);
    });
  });

  it("names a refused photo by the person showing it", async () => {
    await on("A", async () => {
      const person = await addNamed("people", USER, "Ece");
      await setPhoto("people", person, { data: JPEG, thumb: JPEG });
      cloud.failOn.set("upload", refusal);
      await sync();
      expect(await readDeadLetters()).toMatchObject([{ tableName: "photos", subject: "Ece" }]);
    });
  });

  it("says what Storage said when a photo could not be sent or fetched, whether or not it named a status", async () => {
    await on("A", async () => {
      await boxWithPhoto();
      cloud.failOn.set("upload", { message: "Internal error", status: 503 });
      await expect(sendPendingPhotos(client(), new AbortController().signal)).rejects.toThrow("photo upload: Internal error");
      await sync();
    });
    await on("B", async () => {
      cloud.downloadFailure = { message: "Internal error", status: 503 };
      await sync();
      for (const failure of [{ message: "Internal error", status: 500 }, { message: "Failed to fetch" }]) {
        cloud.downloadFailure = failure;
        await expect(fetchMissingPhotos(client(), new AbortController().signal), JSON.stringify(failure)).rejects.toThrow(`photo download: ${failure.message}`);
      }
    });
  });

  it("does not take half a photo, and does not ask again this session for the other half", async () => {
    const { photoId } = await on("A", async () => {
      const made = await boxWithPhoto();
      await sync();
      return made;
    });
    cloud.objects.delete(`${photoId}/thumb.jpg`);
    await on("B", async () => {
      expect(await sync()).toBe(true);
      expect(devices.B.prepare("SELECT COUNT(*) AS n FROM photos").get()).toEqual({ n: 0 });
      const before = cloud.requests.length;
      await sync();
      expect(asked(before, "download")).toEqual([]);
    });
  });

  it("stops sending, fetching and sweeping photos once the session has ended, and leaves what the session had not finished", async () => {
    const { box, photoId } = await on("A", async () => {
      const made = await boxWithPhoto();
      const before = cloud.requests.length;
      await expect(sendPendingPhotos(client(), ended())).rejects.toBeInstanceOf(SessionEpochCancelledError);
      expect(asked(before, "upload")).toEqual([]);
      await sync();
      return made;
    });
    await on("B", async () => {
      cloud.downloadFailure = { message: "Internal error", status: 503 };
      await sync();
      cloud.downloadFailure = null;
      const before = cloud.requests.length;
      await expect(fetchMissingPhotos(client(), ended())).rejects.toBeInstanceOf(SessionEpochCancelledError);
      expect(asked(before, "download")).toEqual([]);

      const controller = new AbortController();
      await expect(fetchMissingPhotos(endingAfter("download", controller), controller.signal)).rejects.toBeInstanceOf(SessionEpochCancelledError);
      expect(devices.B.prepare("SELECT COUNT(*) AS n FROM photos").get(), "nothing is kept for a session that is gone").toEqual({ n: 0 });
    });
    await on("A", async () => {
      await deleteRows("packages", [box]);
      await sync();
    });
    for (const object of cloud.objects.values()) object.at -= 31 * 86_400_000;
    dbA("UPDATE photos SET created_at = ?").run(new Date(Date.now() - 31 * 86_400_000).toISOString());
    await on("A", async () => {
      const before = cloud.requests.length;
      await expect(sweepUnnamedPhotos(client(), ended())).rejects.toBeInstanceOf(SessionEpochCancelledError);
      expect(asked(before, "remove")).toEqual([]);

      const controller = new AbortController();
      await expect(sweepUnnamedPhotos(endingAfter("remove", controller), controller.signal)).rejects.toBeInstanceOf(SessionEpochCancelledError);
      expect(cloud.objects.size, "Storage had answered").toBe(0);
      expect(dbA("SELECT id FROM photos WHERE id = ?").all(photoId), "the device's copy waits for a session that is there").toHaveLength(1);
    });
  });

  it("purges nothing where no server is configured", async () => {
    await on("A", async () => {
      await boxWithPhoto();
      await sync();
      harness.cloud = { client: () => null };
      await expect(purgeOwnPhotos()).resolves.toBeUndefined();
      expect(dbA("SELECT uploaded_at IS NOT NULL AS sent FROM photos").get()).toEqual({ sent: 1 });
    });
  });
});
