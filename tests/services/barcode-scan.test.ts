/**
 * The phone's code scanner: iOS asks for the camera and is
 * closed by the app once a code is read; Android asks nothing and closes
 * itself.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({
  os: "ios",
  granted: true,
  launched: [] as unknown[],
  fails: null as string | null,
  dismissed: 0,
  listener: null as ((event: { type: string; data: string }) => void) | null,
}));

vi.mock("react-native", () => ({ Platform: { get OS() { return phone.os; } } }));
vi.mock("expo-camera", () => ({
  Camera: { requestCameraPermissionsAsync: async () => ({ granted: phone.granted }) },
  CameraView: {
    isModernBarcodeScannerAvailable: true,
    launchScanner: async (options: unknown) => {
      phone.launched.push(options);
      if (phone.fails) throw Object.assign(new Error(phone.fails), { code: phone.fails });
    },
    dismissScanner: async () => void (phone.dismissed += 1),
    onModernBarcodeScanned: (listener: typeof phone.listener) => {
      phone.listener = listener;
      return { remove: () => (phone.listener = null) };
    },
  },
}));

const { launchScanner, onScanned } = await import("../../src/kit/services/barcode-scan.native");
const { SCAN_CODES } = await import("../../src/parts/identity");

beforeEach(() => Object.assign(phone, { os: "ios", granted: true, launched: [], fails: null, dismissed: 0, listener: null }));

describe("launchScanner", () => {
  it("scans only the app's codes, and on iOS not without the camera", async () => {
    expect(await launchScanner()).toBe(true);
    expect(phone.launched).toEqual([{ barcodeTypes: [...SCAN_CODES] }]);
    phone.granted = false;
    expect(await launchScanner()).toBe(false);
    phone.os = "android";
    expect(await launchScanner()).toBe(true);
    expect(phone.launched).toHaveLength(2);
  });

  it("takes backing out of Android's scanner as nothing, and lets a real failure through", async () => {
    phone.os = "android";
    phone.fails = "ERR_BARCODE_SCANNING_CANCELLED";
    expect(await launchScanner()).toBe(true);
    phone.fails = "ERR_BARCODE_SCANNING_FAILED";
    await expect(launchScanner()).rejects.toThrow("ERR_BARCODE_SCANNING_FAILED");
  });
});

describe("onScanned", () => {
  it("hands over the code, closes iOS's scanner, and stops when told", () => {
    const read: string[] = [];
    const stop = onScanned((code) => read.push(code));
    phone.listener!({ type: "ean13", data: "8690000000001" });
    expect(phone.dismissed).toBe(1);
    phone.os = "android";
    phone.listener!({ type: "ean13", data: "8690000000002" });
    expect(read).toEqual(["8690000000001", "8690000000002"]);
    expect(phone.dismissed, "Android closes its own").toBe(1);
    stop();
    expect(phone.listener).toBeNull();
  });
});

// The web bundles the stand-in, and the screen hides its scan button on this answer.
describe("on the web", () => {
  it("has no scanner, never opens one, and hears no code", async () => {
    const web = await import("../../src/kit/services/barcode-scan");
    const read = vi.fn();
    expect(web.canScan).toBe(false);
    await expect(web.launchScanner()).resolves.toBe(false);
    const stop = web.onScanned(read);
    expect(stop).toBeTypeOf("function");
    stop();
    expect(read).not.toHaveBeenCalled();
  });
});
