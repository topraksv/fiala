/**
 * What a page's scroll offset means: how far its large title has collapsed, and whether a pull refreshes. The
 * curves `Screen` hands the native driver are read here as it reads them.
 */

import { describe, expect, it } from "vitest";

import { headerCurve, headerProgress, pullState, smallTitle } from "../../src/kit/ui/page-scroll";
import { header, pull } from "../../src/kit/ui/theme";

describe("headerProgress", () => {
  it("runs from the title at rest to the title gone, and no further either way", () => {
    expect([-80, 0, header.collapse / 2, header.collapse, 4000].map((y) => headerProgress(y, false))).toEqual([0, 0, 0.5, 1, 1]);
  });

  it("is one step where motion is reduced", () => {
    expect([0, header.collapse - 1, header.collapse, 4000].map((y) => headerProgress(y, true))).toEqual([0, 0, 1, 1]);
  });
});

describe("smallTitle", () => {
  it("waits until the large one is mostly gone, then comes in whole", () => {
    expect([0, header.smallFrom, 1].map(smallTitle)).toEqual([0, 0, 1]);
    expect(smallTitle((1 + header.smallFrom) / 2)).toBeCloseTo(0.5);
  });
});

describe("headerCurve", () => {
  const drawn = (curve: ReturnType<typeof headerCurve>, y: number) => curve.outputRange[curve.inputRange.indexOf(y)];

  it("starts where the title rests and ends where it has collapsed", () => {
    for (const reduced of [false, true]) {
      const curve = headerCurve(smallTitle, reduced);
      expect([curve.outputRange[0], curve.outputRange.at(-1)]).toEqual([0, 1]);
      expect(curve.inputRange.at(-1)).toBe(header.collapse);
    }
  });

  it("turns where the small title begins", () => {
    expect(drawn(headerCurve(smallTitle, false), header.collapse * header.smallFrom)).toBe(0);
  });
});

describe("pullState", () => {
  it("asks for more until the threshold, and says so once it is reached", () => {
    expect([-10, 0, 1, pull.threshold - 1, pull.threshold].map((offset) => pullState(offset, false))).toEqual(["rest", "rest", "pull", "pull", "ready"]);
  });

  it("refreshes only when let go past the threshold", () => {
    expect([0, pull.threshold - 1, pull.threshold].map((offset) => pullState(offset, true))).toEqual(["rest", "rest", "refresh"]);
  });
});
