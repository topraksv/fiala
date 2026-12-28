import { describe, expect, it } from "vitest";

import { carried } from "../../src/kit/ui/carry";

describe("a mark carried from its row to its new place", () => {
  it("starts drawn exactly over the row's mark", () => {
    const from = { x: 16, y: 300, width: 32, height: 32 };
    const to = { x: 28, y: 120, width: 72, height: 72 };
    const { x, y, scale } = carried(from, to);
    expect(to.x + to.width / 2 + x - (to.width * scale) / 2).toBeCloseTo(from.x);
    expect(to.y + to.height / 2 + y - (to.height * scale) / 2).toBeCloseTo(from.y);
    expect(to.width * scale).toBeCloseTo(from.width);
    expect(to.height * scale).toBeCloseTo(from.height);
  });

  it("does not move a mark that stays where it was", () => {
    const box = { x: 16, y: 300, width: 32, height: 32 };
    expect(carried(box, box)).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("keeps one scale between differing shapes and meets at the centre", () => {
    expect(carried({ x: 0, y: 0, width: 40, height: 40 }, { x: 100, y: 100, width: 80, height: 60 })).toEqual({ x: -120, y: -110, scale: 0.5 });
  });
});
