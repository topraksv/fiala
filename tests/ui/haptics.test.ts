/**
 * Android plays a haptic only through a constant the system itself defines,
 * and each constant exists from an API level on: below it expo-haptics
 * throws, so nothing is asked for.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platform: { OS: "ios", Version: 34 as number | string },
  impactAsync: vi.fn(() => Promise.resolve()),
  selectionAsync: vi.fn(() => Promise.resolve()),
  notificationAsync: vi.fn(() => Promise.resolve()),
  performAndroidHapticsAsync: vi.fn(() => Promise.resolve()),
}));

vi.mock("react-native", () => ({ Platform: mocks.platform }));
// The names `expo-haptics` declares; the module itself needs a device.
vi.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
  NotificationFeedbackType: { Success: "success", Warning: "warning", Error: "error" },
  AndroidHaptics: {
    Confirm: "confirm",
    Reject: "reject",
    Gesture_Start: "gesture-start",
    Clock_Tick: "clock-tick",
    Long_Press: "long-press",
    Segment_Tick: "segment-tick",
  },
  impactAsync: mocks.impactAsync,
  selectionAsync: mocks.selectionAsync,
  notificationAsync: mocks.notificationAsync,
  performAndroidHapticsAsync: mocks.performAndroidHapticsAsync,
}));

const { androidHaptic, haptic, selectionTapIfChanged } = await import("../../src/kit/ui/haptics");

describe("androidHaptic", () => {
  it.each([
    ["selection", "clock-tick", "clock-tick", "segment-tick"],
    ["success", null, "confirm", "confirm"],
    ["error", null, "reject", "reject"],
    ["light", null, "gesture-start", "gesture-start"],
    ["medium", "long-press", "long-press", "long-press"],
    ["warning", null, null, null],
  ] as const)("plays %s as %s on API 29, %s on 30 and %s on 34", (kind, on29, on30, on34) => {
    expect([29, 30, 34].map((level) => androidHaptic(kind, level))).toEqual([on29, on30, on34]);
  });
});

describe("haptic feedback", () => {
  beforeEach(() => {
    mocks.platform.OS = "ios";
    mocks.platform.Version = 34;
    mocks.impactAsync.mockReset().mockResolvedValue(undefined);
    mocks.selectionAsync.mockReset().mockResolvedValue(undefined);
    mocks.notificationAsync.mockReset().mockResolvedValue(undefined);
    mocks.performAndroidHapticsAsync.mockReset().mockResolvedValue(undefined);
  });

  it("plays nothing on the web", async () => {
    mocks.platform.OS = "web";
    haptic("light");
    haptic("selection");
    haptic("success");
    await Promise.resolve();
    for (const played of [mocks.impactAsync, mocks.selectionAsync, mocks.notificationAsync, mocks.performAndroidHapticsAsync]) expect(played).not.toHaveBeenCalled();
  });

  it("plays the system's constant on Android, never a generator, and nothing for a warning", async () => {
    mocks.platform.OS = "android";
    haptic("selection");
    haptic("warning");
    haptic("none");
    await Promise.resolve();
    expect(mocks.performAndroidHapticsAsync.mock.calls).toEqual([["segment-tick"]]);
    for (const generator of [mocks.impactAsync, mocks.selectionAsync, mocks.notificationAsync]) expect(generator).not.toHaveBeenCalled();
  });

  it("does not repeat selection feedback for the active choice", async () => {
    selectionTapIfChanged("cash-flow", "cash-flow");
    selectionTapIfChanged("dashboard", "cash-flow");
    await Promise.resolve();
    expect(mocks.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it("maps one requested outcome to one native notification", async () => {
    haptic("warning");
    await Promise.resolve();
    expect(mocks.notificationAsync).toHaveBeenCalledTimes(1);
    expect(mocks.notificationAsync).toHaveBeenCalledWith("warning");
  });

  it("does not let unavailable native feedback break the interaction", async () => {
    mocks.impactAsync.mockImplementationOnce(() => {
      throw new Error("unavailable");
    });
    haptic("light");
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.impactAsync).toHaveBeenCalledTimes(1);
  });

  it("consumes an asynchronous native rejection", async () => {
    mocks.impactAsync.mockRejectedValueOnce(new Error("disabled"));
    haptic("light");
    await Promise.resolve();
    expect(mocks.impactAsync).toHaveBeenCalledTimes(1);
  });
});
