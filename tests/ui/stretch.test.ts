import { describe, expect, it } from "vitest";

import { dropIndex, overshoot, peak, placeAt, slotsFor } from "../../src/kit/ui/stretch";
import { stretch } from "../../src/kit/ui/theme";

describe("where the places of a track stand", () => {
  // Helix's five names at 390 px, as the browser draws them.
  const names = [36.6, 55.2, 62.2, 52.7, 38.7];
  const { widths, centres } = slotsFor(names, 350);

  it("gives every name the same air, and the whole track to its slots", () => {
    const air = widths.map((width, index) => width - names[index]!);
    for (const each of air) expect(each).toBeCloseTo(air[0]!);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(350);
  });

  it("puts each knob on its own slot, touching the next one's edge and no further", () => {
    centres.forEach((centre, index) => {
      const next = index + 1;
      if (next < centres.length) expect(centre + widths[index]! / 2).toBeCloseTo(centres[next]! - widths[next]! / 2);
    });
  });

  it("finds a place from a point on the track, between two and past the ends", () => {
    centres.forEach((centre, index) => expect(placeAt(centre, centres)).toBeCloseTo(index));
    expect(placeAt((centres[1]! + centres[2]!) / 2, centres)).toBeCloseTo(1.5);
    expect(placeAt(0, centres)).toBeLessThan(0);
    expect(placeAt(350, centres)).toBeGreaterThan(4);
  });
});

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
