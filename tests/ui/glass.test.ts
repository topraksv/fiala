/**
 * A pane of glass as a style. Only a browser frosts what lies behind it: a phone
 * gets no filter, and where nothing may show through the pane is its solid
 * stand-in.
 */

import { describe, expect, it, vi } from "vitest";

import { glass } from "../../src/kit/ui/theme";

/** `Platform.OS` is read at call time, but the mock must be in place before the import. */
async function load(os: "web" | "ios") {
  vi.resetModules();
  vi.doMock("react-native", () => ({ Platform: { OS: os } }));
  return import("../../src/kit/ui/glass");
}

// By key, never the whole style: how the rim is drawn is the pane's own business.
const filters = (style: object) => ["backdropFilter", "WebkitBackdropFilter"].filter((key) => key in style);

describe("pane", () => {
  it("is the solid stand-in, unfiltered, where nothing may show through", async () => {
    const { pane } = await load("web");
    const flat = pane("light", "card", true);
    expect(flat.backgroundColor).toBe(glass.light.solid);
    expect(filters(flat)).toEqual([]);
  });

  it("filters nothing on a phone", async () => {
    const { pane } = await load("ios");
    expect(filters(pane("light", "card", false))).toEqual([]);
    // With no blur the page's words would run through a sheet's own.
    expect(pane("dark", "thick", false).backgroundColor).toBe(glass.dark.solid);
  });

  it("frosts a light card in the browser", async () => {
    const { pane } = await load("web");
    expect(pane("light", "card", false)).toMatchObject({ backdropFilter: glass.light.frost, WebkitBackdropFilter: glass.light.frost });
  });
});
