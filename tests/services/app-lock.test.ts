/**
 * The app lock's store: what locks a phone, when the device's prompt may be shown and what a late answer may do.
 * Time is the test's own, so the settle and recovery margins are exact.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({
  os: "ios",
  state: "active",
  listener: null as null | ((state: string) => void),
  read: async (): Promise<string | null> => null,
  auth: vi.fn(async (_options: unknown): Promise<{ success: boolean }> => ({ success: false })),
  keys: [] as string[],
}));

vi.mock("react-native", () => ({
  AppState: {
    get currentState() {
      return phone.state;
    },
    addEventListener: (event: string, listener: (state: string) => void) => {
      if (event === "change") phone.listener = listener;
      return { remove: () => (phone.listener = null) };
    },
  },
  Platform: {
    get OS() {
      return phone.os;
    },
  },
}));
vi.mock("expo-local-authentication", () => ({ authenticateAsync: (options: unknown) => phone.auth(options) }));
vi.mock("../../src/kit/services/kv", () => ({
  kv: {
    get: (key: string) => {
      phone.keys.push(key);
      return phone.read();
    },
  },
}));

const { tr } = await import("../../src/i18n/tr");
const { LOCK_KEY } = await import("../../src/parts/identity");

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const emit = (state: string) => phone.listener?.(state);
const answer = (value: string | null | Error) => async () => {
  if (value instanceof Error) throw value;
  return value;
};

const releases: (() => void)[] = [];
let appLock: Awaited<typeof import("../../src/kit/services/app-lock")>["appLock"];
let lockName: Awaited<typeof import("../../src/kit/services/app-lock")>["lockName"];
let changes = 0;

/** The store is one per module, so each case loads its own. */
beforeEach(async () => {
  vi.useFakeTimers();
  Object.assign(phone, { os: "ios", state: "active", listener: null, read: answer(null), keys: [] });
  phone.auth = vi.fn(async (_options: unknown) => ({ success: false }));
  vi.resetModules();
  ({ appLock, lockName } = await import("../../src/kit/services/app-lock"));
  changes = 0;
  releases.push(appLock.subscribe(() => (changes += 1)));
});

afterEach(() => {
  releases.splice(0).forEach((release) => release());
  vi.useRealTimers();
});

const hold = (ready: boolean, userId: string | null) => {
  const release = appLock.hold(ready, userId);
  releases.push(release);
  return release;
};

describe("what locks", () => {
  it("locks a phone whose preference is on, asks at once, and tells a failed prompt from a passed one", async () => {
    phone.read = answer("true");
    phone.state = "unknown";
    hold(true, "u");
    expect(appLock.get()).toBeNull();
    await flush();
    expect(appLock.get()).toBe(true);
    expect(phone.keys).toEqual([LOCK_KEY]);
    expect(phone.auth).toHaveBeenCalledTimes(1);
    expect(phone.auth).toHaveBeenCalledWith({ promptMessage: tr.lock.prompt });
    expect(changes).toBe(1);

    // A refused or failed prompt leaves the button, and the next tap asks again.
    phone.auth.mockRejectedValueOnce(new Error("sheet gone"));
    await appLock.unlock();
    expect(appLock.get()).toBe(true);
    phone.auth.mockResolvedValueOnce({ success: true });
    await appLock.unlock();
    expect(appLock.get()).toBe(false);
    expect(phone.auth).toHaveBeenCalledTimes(3);
  });

  it("opens a phone with no preference, and waits for the app to be ready", async () => {
    hold(false, "u");
    await flush();
    expect(appLock.get()).toBeNull();
    expect(phone.keys).toEqual([]);
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(false);
    expect(phone.auth).not.toHaveBeenCalled();
  });

  it("never locks on the web, and registers no listener there", async () => {
    phone.os = "web";
    phone.read = answer("true");
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(false);
    expect(phone.listener).toBeNull();
    expect(phone.auth).not.toHaveBeenCalled();
  });

  it("never locks on the web, not even when the first read is rejected", async () => {
    phone.os = "web";
    phone.read = answer(new Error("blocked"));
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(false);
  });
});

describe("a read that fails", () => {
  it("locks when the first read is rejected, and keeps the last value on a later one", async () => {
    phone.read = answer(new Error("protected"));
    hold(false, null);
    expect(appLock.get()).toBeNull();
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(true);

    phone.read = answer("false");
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(false);

    phone.read = answer(new Error("protected"));
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(false);
  });

  it("is retried on the next resume while the lock is still unknown", async () => {
    phone.read = answer("true");
    hold(false, "u");
    expect(appLock.get()).toBeNull();
    emit("active");
    await flush();
    expect(appLock.get()).toBe(true);
  });
});

describe("signed out", () => {
  it("is false, also when a read resolves afterwards, and the next sign-in starts from a read", async () => {
    const read = deferred<string | null>();
    phone.read = () => read.promise;
    const signedIn = hold(true, "u");
    signedIn();
    hold(true, null);
    read.resolve("true");
    await flush();
    expect(appLock.get()).toBe(false);
    expect(phone.auth).not.toHaveBeenCalled();

    // A session ended under the lock does not leave it locked for the next one.
    phone.read = answer("true");
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(true);
    hold(true, null);
    expect(appLock.get()).toBe(false);
    const again = deferred<string | null>();
    phone.read = () => again.promise;
    hold(true, "u");
    expect(appLock.get()).toBe(false);
    again.resolve("true");
    await flush();
    expect(appLock.get()).toBe(true);
    expect(phone.auth).toHaveBeenCalledTimes(2);
  });
});

describe("when the device's prompt is shown", () => {
  it("is not shown to a background or inactive app, and once 400 ms after it is active", async () => {
    phone.read = answer("true");
    phone.state = "background";
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(true);
    expect(phone.auth).not.toHaveBeenCalled();

    phone.state = "inactive";
    emit("inactive");
    await appLock.unlock();
    expect(phone.auth).not.toHaveBeenCalled();

    phone.state = "active";
    emit("active");
    await vi.advanceTimersByTimeAsync(399);
    expect(phone.auth).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(phone.auth).toHaveBeenCalledTimes(1);

    // Left again before the margin ended: nothing is presented into a backgrounded app.
    phone.auth.mockClear();
    emit("active");
    phone.state = "background";
    await vi.advanceTimersByTimeAsync(400);
    expect(phone.auth).not.toHaveBeenCalled();
  });

  it("replaces a prompt still pending at a resume after 2500 ms, and its late success stays locked", async () => {
    phone.read = answer("true");
    const first = deferred<{ success: boolean }>();
    const second = deferred<{ success: boolean }>();
    phone.auth.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    hold(true, "u");
    await flush();
    expect(phone.auth).toHaveBeenCalledTimes(1);

    emit("active");
    await vi.advanceTimersByTimeAsync(2499);
    expect(phone.auth).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(phone.auth).toHaveBeenCalledTimes(2);

    first.resolve({ success: true });
    await flush();
    expect(appLock.get()).toBe(true);
    second.resolve({ success: true });
    await flush();
    expect(appLock.get()).toBe(false);

    // Open again: a resume asks nothing.
    emit("active");
    await vi.advanceTimersByTimeAsync(3000);
    expect(phone.auth).toHaveBeenCalledTimes(2);
  });

  it("asks once while a prompt is up, and not at all once released", async () => {
    phone.read = answer("true");
    phone.auth.mockReturnValue(new Promise<{ success: boolean }>(() => {}));
    const release = hold(true, "u");
    await flush();
    void appLock.unlock();
    await flush();
    expect(phone.auth).toHaveBeenCalledTimes(1);
    expect(appLock.get()).toBe(true);

    emit("active");
    release();
    expect(phone.listener).toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    expect(phone.auth).toHaveBeenCalledTimes(1);
  });
});

describe("going to the background", () => {
  it("locks when the preference is on, from a fresh read, and not when it was turned off", async () => {
    phone.read = answer("true");
    phone.auth.mockResolvedValueOnce({ success: true });
    hold(true, "u");
    await flush();
    expect(appLock.get()).toBe(false);

    emit("active");
    await vi.advanceTimersByTimeAsync(3000);
    expect(phone.auth).toHaveBeenCalledTimes(1);

    // Inactive is not leaving: a pulled-down notification centre does not lock.
    phone.state = "inactive";
    emit("inactive");
    await flush();
    expect(appLock.get()).toBe(false);

    phone.state = "background";
    emit("background");
    await flush();
    expect(appLock.get()).toBe(true);

    // A tap inside the settle margin opens it, and the margin then asks nothing.
    phone.auth.mockResolvedValueOnce({ success: true });
    phone.state = "active";
    emit("active");
    await appLock.unlock();
    expect(appLock.get()).toBe(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(phone.auth).toHaveBeenCalledTimes(2);

    phone.read = answer("false");
    phone.state = "background";
    emit("background");
    await flush();
    expect(appLock.get()).toBe(false);
  });

  it("does not lock while a prompt is up, since its own sheet backgrounds the app", async () => {
    phone.read = answer("true");
    const sheet = deferred<{ success: boolean }>();
    phone.auth.mockReturnValueOnce(sheet.promise);
    hold(true, "u");
    await flush();
    const leaving = deferred<string | null>();
    phone.read = () => leaving.promise;
    phone.state = "background";
    emit("background");
    sheet.resolve({ success: true });
    await flush();
    expect(appLock.get()).toBe(false);
    leaving.resolve("true");
    await flush();
    expect(appLock.get()).toBe(false);
  });

  it("uses the last preference when the read on leaving is rejected", async () => {
    phone.read = answer("true");
    phone.auth.mockResolvedValueOnce({ success: true });
    hold(true, "u");
    await flush();
    phone.read = answer(new Error("protected"));
    phone.state = "background";
    emit("background");
    await flush();
    expect(appLock.get()).toBe(true);
  });

  it("stays open when the last preference was off and the read on leaving is rejected", async () => {
    phone.read = answer("false");
    hold(true, "u");
    await flush();
    phone.read = answer(new Error("protected"));
    phone.state = "background";
    emit("background");
    await flush();
    expect(appLock.get()).toBe(false);
  });

  it("does not ask again at once when it was locked already", async () => {
    phone.read = answer("true");
    hold(true, "u");
    await flush();
    expect(phone.auth).toHaveBeenCalledTimes(1);
    emit("background");
    await flush();
    expect(phone.auth).toHaveBeenCalledTimes(1);
  });

  it("does not lock a user who signed out while the read was pending", async () => {
    phone.read = answer("true");
    phone.auth.mockResolvedValueOnce({ success: true });
    hold(true, "u");
    await flush();
    const leaving = deferred<string | null>();
    phone.read = () => leaving.promise;
    phone.state = "background";
    emit("background");
    hold(true, null);
    leaving.resolve("true");
    await flush();
    expect(appLock.get()).toBe(false);
    expect(phone.auth).toHaveBeenCalledTimes(1);
  });
});

describe("the lock's name", () => {
  it.each([
    [{ ios: true, facial: true, fingerprint: false }, () => tr.lock.faceId],
    [{ ios: true, facial: true, fingerprint: true }, () => tr.lock.faceId],
    [{ ios: true, facial: false, fingerprint: true }, () => tr.lock.touchId],
    [{ ios: true, facial: false, fingerprint: false }, () => tr.lock.name],
    [{ ios: false, facial: true, fingerprint: false }, () => tr.lock.face],
    [{ ios: false, facial: true, fingerprint: true }, () => tr.lock.fingerprint],
    [{ ios: false, facial: false, fingerprint: true }, () => tr.lock.fingerprint],
    [{ ios: false, facial: false, fingerprint: false }, () => tr.lock.name],
  ])("is %o", (sensors, name) => {
    expect(lockName(sensors)).toBe(name());
  });

  it("never names Face ID on Android", () => {
    for (const facial of [true, false]) for (const fingerprint of [true, false]) {
      expect(lockName({ ios: false, facial, fingerprint })).not.toContain("Face ID");
    }
  });
});
