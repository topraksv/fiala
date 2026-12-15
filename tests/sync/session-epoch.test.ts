import { describe, expect, it } from "vitest";

import { runSessionEpochTask, SessionEpoch, SessionEpochCancelledError } from "../../src/kit/sync/session-epoch";

describe("the session epoch", () => {
  it("keeps one account's epoch on a second start, and aborts it when another account starts", () => {
    const epoch = new SessionEpoch();
    const first = epoch.start("a");
    expect(epoch.start("a")).toEqual(first);
    expect(epoch.activeUserId).toBe("a");
    const next = epoch.start("b");
    expect(first.signal.aborted).toBe(true);
    expect(epoch.isCurrent(next)).toBe(true);
    expect(() => epoch.assertCurrent(first)).toThrow(SessionEpochCancelledError);
  });

  it("does not let a late callback, or another account's stop, end or reopen a session", () => {
    const epoch = new SessionEpoch();
    const token = epoch.start("a");
    epoch.stop("b");
    expect(epoch.isCurrent(token)).toBe(true);
    epoch.stop("a");
    expect(token.signal.aborted).toBe(true);
    expect(epoch.capture("a")).toBeNull();
    expect(epoch.isCurrent(token)).toBe(false);
  });

  it("drops a task's answer once another account starts, and passes its other failures", async () => {
    const epoch = new SessionEpoch();
    expect(await runSessionEpochTask(epoch, "a", async () => "never")).toBeUndefined();
    epoch.start("a");
    let release!: () => void;
    const late = runSessionEpochTask(epoch, "a", () => new Promise<string>((resolve) => { release = () => resolve("a's"); }));
    epoch.start("b");
    release();
    expect(await late).toBeUndefined();
    await expect(runSessionEpochTask(epoch, "b", async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    expect(await runSessionEpochTask(epoch, "b", async () => "b's")).toBe("b's");
  });
});
