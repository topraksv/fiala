// Fiala's side of the reminders (`docs/TASKS.md` F1.24, F1.29); the ringing is the kit's `tests/services/reminders.test.ts`.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ stored: new Map<string, string>(), readFails: false, boxes: [] as Record<string, unknown>[], plans: [] as Record<string, unknown>[], answers: [] as Record<string, unknown>[] }));

vi.mock("../../src/kit/services/kv", () => ({
  kv: { get: async (key: string) => phone.stored.get(key) ?? null, set: async (key: string, value: string) => void phone.stored.set(key, value), remove: async (key: string) => void phone.stored.delete(key) },
}));
vi.mock("../../src/data/cabinet", () => ({
  readCabinet: async () => {
    if (phone.readFails) throw new Error("SQLITE_BUSY");
    return [{ name: "Parol", strength: "500 mg", boxes: phone.boxes }];
  },
}));

// Only the reminders' part of session-parts runs here.
vi.mock("../../src/sync/documents", () => ({ purgeOwnDocuments: async () => {}, unsentDocumentCount: async () => 0 }));
vi.mock("../../src/services/guide", () => ({ forgetGuide: async () => {} }));
vi.mock("../../src/kit/data/settings", () => ({ recordDeviceLogin: async () => {}, setAccountFrozen: async () => {} }));

vi.mock("../../src/data/doses", () => ({
  readDosePlans: async () => phone.plans,
  readDoseAnswers: async (from: string, to: string) => phone.answers.filter((answer) => String(answer.dueOn) >= from && String(answer.dueOn) <= to),
}));

const { REMINDER_PARTS } = await import("../../src/parts/reminder-parts");
const { REMINDER_DEFAULTS, readDoseRinging, readNoticesSeenAt, readReminderPreferences, saveDoseRinging, saveNoticesSeenAt, saveReminderHour, saveReminderMuted, saveReminderNames } = await import("../../src/services/reminder-preferences");
const { saveRemindersOn } = await import("../../src/kit/services/reminder-switch");
const { localDay } = await import("../../src/domain/boxes");
const { shiftDay } = await import("../../src/domain/doses");

const inDays = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return localDay(day);
};
const box = (fields: Record<string, unknown> = {}) => ({
  id: "0199d000-0000-7000-8000-000000000000",
  nickname: null,
  expiresOn: inDays(3),
  soonDays: null,
  openedOn: null,
  useWithinDays: null,
  lowMilli: null,
  remainingMilli: 0,
  counted: false,
  disposition: null,
  movedAt: null,
  ...fields,
});
const ME = "11111111-1111-4111-8111-111111111111";
const EXPIRED = "Son kullanma tarihi doldu — ";
const planned = () => REMINDER_PARTS.plan(ME);
const said = async () => (await planned()).map(({ title, body }) => `${title} — ${body}`);

// Mid-month: a box due in three days on the 1st would be said after the month's cabinet check.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 5, 10, 12), toFake: ["Date"] });
  Object.assign(phone, { readFails: false, boxes: [box()], plans: [], answers: [] });
  phone.stored.clear();
});

describe("the plan", () => {
  it("says a box without a medicine's name, opens the cabinet, on the reminders' channel", async () => {
    expect((await said())[0]).toBe(`${EXPIRED}Bir kutunun son kullanma tarihi doldu; elden çıkarmayı düşün.`);
    expect((await planned())[0]!.data).toEqual({ fialaTarget: { kind: "cabinet" } });
    expect(REMINDER_PARTS.channel).toBe("Hatırlatmalar");
  });

  it("names the box, and opens it, once names are allowed", async () => {
    await saveReminderNames(true);
    phone.boxes = [box(), box({ id: "0199d000-0001-7000-8000-000000000000", nickname: "Çocuğun şurubu" })];
    expect(await said()).toEqual(expect.arrayContaining([`${EXPIRED}Parol · 500 mg kutusunun son kullanma tarihi doldu; elden çıkarmayı düşün.`, `${EXPIRED}Çocuğun şurubu kutusunun son kullanma tarihi doldu; elden çıkarmayı düşün.`]));
    expect((await planned())[0]!.data).toEqual({ fialaTarget: { kind: "box", id: "0199d000-0000-7000-8000-000000000000" } });
  });

  it("fails whole when the cabinet cannot be read, so the kit keeps yesterday's", async () => {
    phone.readFails = true;
    await expect(planned()).rejects.toThrow("SQLITE_BUSY");
  });
});

describe("what the person chose", () => {
  it("is off, unnamed, at nine and nothing silenced until chosen, and again for the device's next account", async () => {
    expect(await readReminderPreferences()).toEqual({ on: false, names: false, hour: 9, muted: [] });
    expect(REMINDER_DEFAULTS).toEqual({ on: false, names: false, hour: 9, muted: [] });
    await saveReminderNames(true);
    await saveReminderHour(12);
    await saveRemindersOn(true);
    expect(await readReminderPreferences()).toEqual({ on: true, names: true, hour: 12, muted: [] });
    const { SESSION_PARTS } = await import("../../src/parts/session-parts");
    for (const forget of SESSION_PARTS.forget) await forget();
    expect(await readReminderPreferences()).toEqual(REMINDER_DEFAULTS);
  });

  it("keeps an hour offered and the groups known, each once, in their own order", async () => {
    await saveReminderHour(18);
    await saveReminderMuted(["check", "expiry"]);
    expect(await readReminderPreferences()).toMatchObject({ hour: 18, muted: ["expiry", "check"] });
    phone.stored.set("fiala.reminders.hour", "10");
    phone.stored.set("fiala.reminders.muted", "stock,weather,stock");
    expect(await readReminderPreferences(), "an hour not offered, a group this build does not know").toMatchObject({ hour: 9, muted: ["stock"] });
    await saveReminderMuted([]);
    expect((await readReminderPreferences()).muted).toEqual([]);
  });

  it("plans at the hour chosen and leaves out what was silenced", async () => {
    await saveReminderHour(21);
    await saveReminderMuted(["check"]);
    expect(await said()).toEqual([`${EXPIRED}Bir kutunun son kullanma tarihi doldu; elden çıkarmayı düşün.`]);
    expect((await planned()).map(({ at }) => [localDay(at), at.getHours()])).toEqual([[inDays(4), 21]]);
    await saveReminderMuted(["expiry", "check"]);
    expect(await said()).toEqual([]);
  });
});

describe("doses", () => {
  // Noon, so ten minutes on is still today.
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 9, 20, 12), toFake: ["Date"] }));
  afterEach(() => void vi.useRealTimers());
  const DOSE = "İlaç saati — ";
  const dosesSaid = async () => (await said()).filter((line) => line.startsWith(DOSE));
  const time = (minutes: number) => {
    const at = new Date(Date.now() + minutes * 60_000);
    return [localDay(at), `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`] as const;
  };
  const plan = (id: string, name: string, createdBy: string | null, dueTime: string) => ({ id, name, createdBy, times: JSON.stringify([dueTime]), weekdays: 127, startsOn: "2026-01-01", endsOn: null, paused: false });

  it("are said for the plans made here or by this person, at their time, opening the day's doses, and not once answered", async () => {
    phone.boxes = [];
    const [today, soon] = time(10);
    phone.plans = [plan("p1", "Coraspin", ME, soon), plan("p2", "Ventolin", null, soon), plan("p3", "Parol", "22222222-2222-4222-8222-222222222222", soon)];
    phone.answers = [{ planId: "p2", dueOn: today, dueTime: soon, status: "taken", snoozedUntil: null }];
    await saveReminderNames(true);
    const doses = await dosesSaid();
    expect(doses[0]).toBe(`${DOSE}Coraspin alma saati geldi.`);
    expect(doses.filter((line) => !line.includes("Coraspin")), "Ventolin taken today rings from tomorrow; Parol is another's").toEqual(Array(7).fill(`${DOSE}Ventolin alma saati geldi.`));
    expect(doses).toHaveLength(15);
    const [first] = await planned();
    expect(first!.data).toEqual({ fialaTarget: { kind: "doses" } });
    expect(first!.at.getTime() - Date.now()).toBeGreaterThan(8 * 60_000);
  });

  it("say a plan's doses run out only when it goes on past the week they cover", async () => {
    phone.boxes = [];
    const [today, soon] = time(10);
    const renew = async () => (await said()).filter((line) => line.startsWith("Doz hatırlatmaları duracak"));
    phone.plans = [{ ...plan("p1", "Coraspin", ME, soon), endsOn: shiftDay(today, 7) }];
    expect(await renew(), "it ends on the week's last day").toEqual([]);
    phone.plans = [{ ...plan("p1", "Coraspin", ME, soon), endsOn: shiftDay(today, 8) }];
    expect(await renew()).toHaveLength(1);
    phone.plans = [{ ...plan("p1", "Coraspin", ME, soon), endsOn: shiftDay(today, 7) }, plan("p2", "Ventolin", ME, soon)];
    expect(await renew(), "one plan with no end is enough").toHaveLength(1);
    phone.plans = [{ ...plan("p1", "Coraspin", ME, soon), endsOn: shiftDay(today, 8), paused: true }];
    expect(await renew(), "a paused plan says nothing").toEqual([]);
  });

  it("say a dose of yesterday's put off until now, past midnight", async () => {
    phone.boxes = [];
    const [today] = time(0);
    phone.plans = [plan("p1", "Coraspin", ME, "23:50")];
    phone.answers = [{ planId: "p1", dueOn: shiftDay(today, -1), dueTime: "23:50", status: "snoozed", snoozedUntil: new Date(Date.now() + 5 * 60_000).toISOString() }];
    expect((await planned())[0]!.at.getTime() - Date.now(), "yesterday's, put off, comes before today's 23:50").toBe(5 * 60_000);
  });

  it("follow the phone the person chose for each plan, and go unnamed or silenced as the rest", async () => {
    phone.boxes = [];
    const [, soon] = time(10);
    phone.plans = [plan("p1", "Coraspin", ME, soon), plan("p3", "Parol", "22222222-2222-4222-8222-222222222222", soon)];
    await saveDoseRinging("p1", false);
    await saveDoseRinging("p3", true);
    expect(await readDoseRinging()).toEqual({ p1: false, p3: true });
    const doses = await dosesSaid();
    expect(doses[0]).toBe(`${DOSE}Bir ilacın alma saati geldi.`);
    expect(doses).toHaveLength(8);
    await saveReminderMuted(["dose"]);
    expect(await dosesSaid()).toEqual([]);
    for (const stored of ["[true]", "{", "null", '"on"', '{"p1":"yes","p3":true}']) {
      phone.stored.set("fiala.reminders.doses", stored);
      expect(await readDoseRinging(), stored).toEqual(stored.startsWith('{"') ? { p3: true } : {});
    }
  });
});

describe("the notification centre's read mark", () => {
  it("is none until the centre is first opened, then the moment it was", async () => {
    expect(await readNoticesSeenAt()).toBeNull();
    phone.stored.set("fiala.notices.seenAt", "not a time");
    expect(await readNoticesSeenAt()).toBeNull();
    await saveNoticesSeenAt(new Date(2026, 8, 23, 20));
    expect(await readNoticesSeenAt()).toEqual(new Date(2026, 8, 23, 20));
  });
});

describe("a tap on a reminder", () => {
  it("opens the cabinet, a box or the doses, and nothing it does not know", () => {
    expect(REMINDER_PARTS.route({ fialaTarget: { kind: "cabinet" } })).toEqual({ pathname: "/cabinet" });
    expect(REMINDER_PARTS.route({ fialaTarget: { kind: "box", id: "b" } })).toEqual({ pathname: "/box/[id]", params: { id: "b" } });
    for (const data of [{ fialaTarget: { kind: "settings" } }, null]) expect(REMINDER_PARTS.route(data)).toBeNull();
  });
});
