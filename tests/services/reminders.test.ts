// The kit's reminders over a stubbed `expo-notifications` and a stand-in for the app's plan.

import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const taps = vi.hoisted(() => ({ last: null as unknown, cleared: 0, listener: null as ((response: unknown) => void) | null, removed: 0 }));
const phone = vi.hoisted(() => ({
  os: "android",
  ios: 0 as number | null,
  granted: true,
  planFails: false,
  refuseWrites: false,
  rings: 1,
  onSchedule: null as null | (() => void),
  planned: [] as (string | null)[],
  channels: [] as unknown[],
  scheduled: [] as unknown[],
  sent: [] as unknown[],
  stored: new Map<string, string>(),
  handler: null as null | { handleNotification: () => Promise<unknown> },
}));

vi.mock("react-native", () => ({ Platform: { get OS() { return phone.os; } } }));
vi.mock("expo-notifications", () => ({
  SchedulableTriggerInputTypes: { DATE: "date" },
  AndroidImportance: { DEFAULT: 3 },
  IosAuthorizationStatus: { AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
  setNotificationHandler: (handler: typeof phone.handler) => void (phone.handler = handler),
  setNotificationChannelAsync: async (...channel: unknown[]) => void phone.channels.push(channel),
  getPermissionsAsync: async () => ({ granted: phone.granted, ios: phone.ios == null ? undefined : { status: phone.ios } }),
  requestPermissionsAsync: async () => {
    calls.push("ask");
    return { granted: phone.granted };
  },
  cancelAllScheduledNotificationsAsync: async () => void calls.push("cancel"),
  dismissAllNotificationsAsync: async () => void calls.push("dismiss"),
  DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
  getLastNotificationResponse: () => taps.last,
  clearLastNotificationResponse: () => {
    taps.cleared++;
    taps.last = null;
  },
  addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
    taps.listener = listener;
    return { remove: () => void taps.removed++ };
  },
  scheduleNotificationAsync: async (request: { content: { title: string; body: string }; trigger: { type?: string } | null }) => {
    phone.onSchedule?.();
    if (request.trigger?.type) phone.scheduled.push(request), calls.push(`${request.trigger.type}: ${request.content.title} — ${request.content.body}`);
    else phone.sent.push(request);
  },
}));
vi.mock("../../src/kit/services/kv", () => ({
  kv: {
    get: async (key: string) => phone.stored.get(key) ?? null,
    set: async (key: string, value: string) => {
      if (phone.refuseWrites) throw new Error("SQLITE_FULL");
      phone.stored.set(key, value);
    },
  },
}));
// The app's plan, words and routes are its own and tested beside it; here, one reminder that opens home.
vi.mock("../../src/parts/reminder-parts", () => ({
  REMINDER_PARTS: {
    channel: "Hatırlatıcılar",
    plan: async (me: string | null) => {
      if (phone.planFails) throw new Error("SQLITE_BUSY");
      phone.planned.push(me);
      return Array.from({ length: phone.rings }, () => ({ at: new Date(2030, 0, 1, 9), title: "Bugün", body: "Market", data: { to: "home" } }));
    },
    route: (data: { to?: string }) => (data.to === "home" ? "/" : null),
  },
}));

const { APP, REMINDERS_KEY } = await import("../../src/parts/identity");
const { cancelReminders, disableReminders, enableReminders, followReminderTaps, notifyNow, remindersAllowed, remindersAvailable, replanReminders, savePrivacy } = await import("../../src/kit/services/reminders.native");
const { saveRemindersOn } = await import("../../src/kit/services/reminder-switch");
const CHANNEL = `${APP}-reminders`;
const CLEARED = ["cancel", "dismiss"];

beforeEach(() => {
  calls.length = 0;
  Object.assign(phone, { os: "android", ios: 0, granted: true, planFails: false, refuseWrites: false, rings: 1, onSchedule: null, planned: [], channels: [], scheduled: [], sent: [] });
  phone.stored.clear();
});

describe("reminders on the phone", () => {
  it("schedule nothing, and clear what was, while switched off", async () => {
    await replanReminders("me");
    expect(calls).toEqual(CLEARED);
    expect(phone.planned).toEqual([]);
  });

  it("ask once switched on, then schedule the app's plan for its person, on the app's channel", async () => {
    phone.granted = false;
    expect(await enableReminders("me")).toBe(false);
    expect(calls).toEqual(["ask", ...CLEARED]);
    expect(phone.stored.get(REMINDERS_KEY), "the key the app names in its identity").toBe("false");
    calls.length = 0;
    phone.granted = true;
    expect(await enableReminders("me")).toBe(true);
    expect(calls).toEqual(["cancel", "date: Bugün — Market"]);
    expect(phone.planned).toEqual(["me"]);
    expect(phone.scheduled[0]).toMatchObject({ content: { title: "Bugün", body: "Market", data: { to: "home" } }, trigger: { date: new Date(2030, 0, 1, 9), channelId: CHANNEL } });
    expect(phone.channels[0]).toEqual([CHANNEL, { name: "Hatırlatıcılar", importance: 3 }]);
    expect(remindersAvailable).toBe(true);
    // In the foreground too, on screen and silent.
    expect(await phone.handler!.handleNotification()).toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false });
  });

  it("on iOS, take an allowed, provisional or passing answer, keep the trigger off a channel, and make none", async () => {
    phone.os = "ios";
    await saveRemindersOn(true);
    for (const [ios, allowed] of [[2, true], [3, true], [4, true], [1, false], [0, false], [null, false]] as const) {
      phone.ios = ios;
      phone.granted = !allowed;
      expect(await remindersAllowed()).toBe(allowed);
    }
    phone.ios = 2;
    await replanReminders(null);
    expect(phone.scheduled[0]).not.toHaveProperty("trigger.channelId");
    expect(phone.channels).toEqual([]);
  });

  it("keep yesterday's reminders when the plan cannot be read", async () => {
    await enableReminders(null);
    calls.length = 0;
    phone.planFails = true;
    await expect(replanReminders(null)).rejects.toThrow("SQLITE_BUSY");
    expect(calls).toEqual([]);
    phone.planFails = false;
    await replanReminders(null);
    expect(calls[0]).toBe("cancel");
  });

  it("clear everything when switched off, or when the phone took the permission back", async () => {
    await enableReminders(null);
    calls.length = 0;
    await disableReminders();
    expect(calls).toEqual(CLEARED);
    expect(phone.stored.get(REMINDERS_KEY)).toBe("false");
    // A switch the phone refused to store still clears.
    phone.refuseWrites = true;
    calls.length = 0;
    await expect(disableReminders()).rejects.toThrow("SQLITE_FULL");
    expect(calls).toEqual(CLEARED);
    phone.refuseWrites = false;
    await saveRemindersOn(true);
    phone.granted = false;
    calls.length = 0;
    await replanReminders(null);
    expect(calls).toEqual(CLEARED);
  });

  it("clear everything at a sign-out, after a plan already under way, and keep the switch for the next account", async () => {
    await enableReminders("me");
    calls.length = 0;
    await Promise.all([replanReminders("me"), cancelReminders()]);
    expect(calls, "the plan in flight does not ring after the clear").toEqual(["cancel", "date: Bugün — Market", ...CLEARED]);
    calls.length = 0;
    await replanReminders("next");
    expect(calls).toEqual(["cancel", "date: Bugün — Market"]);

    // A switch-off that lands while a plan is still scheduling waits its turn: a clear outside the queue is followed by the rest of the loop, and the reminders stay on with the switch off.
    await saveRemindersOn(true);
    calls.length = 0;
    phone.rings = 3;
    let off: Promise<void> | undefined;
    phone.onSchedule = () => void (off ??= disableReminders());
    await replanReminders("me");
    await off;
    expect(calls).toEqual(["cancel", ...Array(3).fill("date: Bugün — Market"), ...CLEARED]);
    expect(phone.stored.get(REMINDERS_KEY)).toBe("false");
  });

  it("store a privacy choice in tap order behind a plan in flight, clearing first when it hides", async () => {
    await enableReminders("me");
    const stored: boolean[] = [];
    const save = (shown: boolean) => async () => void stored.push(shown);
    calls.length = 0;
    phone.rings = 3;
    const busy = replanReminders("me");
    await Promise.all([busy, savePrivacy(true, save(false)), savePrivacy(false, save(true))]);
    expect(stored, "off then on ends on").toEqual([false, true]);
    expect(calls).toEqual(["cancel", ...Array(3).fill("date: Bugün — Market"), ...CLEARED]);

    calls.length = 0;
    const refused = async () => {
      throw new Error("SQLITE_FULL");
    };
    await expect(savePrivacy(true, refused)).rejects.toThrow("SQLITE_FULL");
    expect(calls, "a refused save still cleared").toEqual(CLEARED);
  });
});

describe("a notice said at once", () => {
  const notice = { title: "Kulaklık ucuzladı", body: "Trendyol", data: { to: "home" } };

  it("rings unscheduled, on the app's channel, so a replan never takes it", async () => {
    await enableReminders(null);
    await notifyNow([notice, { ...notice, title: "Saat" }]);
    expect(phone.sent).toEqual([{ content: notice, trigger: { channelId: CHANNEL } }, expect.objectContaining({ content: expect.objectContaining({ title: "Saat" }) })]);
    Object.assign(phone, { os: "ios", ios: 2, sent: [] });
    await notifyNow([notice]);
    expect(phone.sent).toEqual([expect.objectContaining({ trigger: null })]);
  });

  it("stays silent with reminders off, permission taken back, or nothing to say", async () => {
    await notifyNow([notice]);
    await enableReminders(null);
    phone.channels.length = 0;
    await notifyNow([]);
    expect(phone.channels).toEqual([]);
    phone.granted = false;
    await notifyNow([notice]);
    expect(phone.sent).toEqual([]);
  });
});

describe("a tap on a reminder", () => {
  const tap = (identifier: string, to: string, actionIdentifier = "expo.modules.notifications.actions.DEFAULT") => ({
    actionIdentifier,
    notification: { request: { identifier, content: { data: { to } } } },
  });

  it("opens what the reminder is about, the launch tap once, and stops listening when asked", () => {
    Object.assign(taps, { last: tap("launch", "home"), cleared: 0, removed: 0 });
    const opened: unknown[] = [];
    const stop = followReminderTaps((route) => opened.push(route));
    expect(opened).toEqual(["/"]);
    expect(taps.cleared, "a handled launch tap is not replayed").toBe(1);

    taps.listener!(tap("launch", "home"));
    taps.listener!(tap("later", "home"));
    taps.listener!(tap("dismissed", "home", "expo.modules.notifications.actions.DISMISS"));
    taps.listener!(tap("unknown", "nowhere"));
    taps.listener!(null);
    expect(opened).toEqual(["/", "/"]);

    stop();
    expect(taps.removed).toBe(1);
  });
});

// `expo-notifications` schedules on phones only; Settings hides the switch on this answer.
describe("on the web", () => {
  it("has no reminders: switching on is refused and nothing is scheduled", async () => {
    const web = await import("../../src/kit/services/reminders");
    expect(web.remindersAvailable).toBe(false);
    expect(await Promise.all([web.enableReminders(null), web.remindersAllowed(), web.disableReminders(), web.replanReminders(null), web.cancelReminders(), web.notifyNow([])])).toEqual([false, false, undefined, undefined, undefined, undefined]);
    const open = vi.fn();
    web.followReminderTaps(open)();
    expect(open).not.toHaveBeenCalled();
    const save = vi.fn(async () => {});
    await web.savePrivacy(true, save);
    expect(save, "a choice is still stored").toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });
});
