import { describe, expect, it } from "vitest";

import { dropIndex, overshoot, peak } from "../../src/kit/ui/stretch";
import { stretch } from "../../src/kit/ui/theme";

describe("how far a knob passes its place", () => {
  it("is a share of the way, the way it was going, and never more than the most", () => {
    expect(overshoot(50, false)).toBeCloseTo(50 * stretch.overshoot.share);
    expect(overshoot(-50, false)).toBeCloseTo(-50 * stretch.overshoot.share);
    expect(overshoot(1000, false)).toBe(stretch.overshoot.max);
    expect(overshoot(-1000, false)).toBe(-stretch.overshoot.max);
  });

  it("is nothing at an end, which has a wall behind it", () => {
    expect(overshoot(200, true)).toBe(0);
  });
});

describe("how far a knob stretches on its way", () => {
  it("grows with the places it crosses, up to the most", () => {
    expect(peak(1)).toBeCloseTo(0.16);
    expect(peak(2)).toBeGreaterThan(peak(1));
    expect(peak(9)).toBe(stretch.peak.max);
  });
});

describe("where a let-go knob lands", () => {
  it("is the nearest place when it was held still", () => {
    expect(dropIndex(1.4, 0, 4)).toBe(1);
    expect(dropIndex(1.6, 0, 4)).toBe(2);
  });

  it("is a place further on when it was thrown, whichever way", () => {
    const throwSpeed = 0.5 / stretch.project;
    expect(dropIndex(1.2, throwSpeed, 4)).toBe(2);
    expect(dropIndex(1.8, -throwSpeed, 4)).toBe(1);
  });

  it("is never past either end", () => {
    expect(dropIndex(-0.3, -1, 4)).toBe(0);
    expect(dropIndex(3.2, 1, 4)).toBe(3);
  });
});
