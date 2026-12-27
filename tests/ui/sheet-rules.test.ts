import { describe, expect, it } from "vitest";

import { pickDetent } from "../../src/kit/ui/sheet-rules";

const STOPS = [0, 130, 310];

describe("where a sheet comes to rest", () => {
  it("goes to the nearest stop when it is let go slowly, and stays the more open of two as near", () => {
    expect(pickDetent(50, 0, STOPS)).toBe(0);
    expect(pickDetent(70, 0.2, STOPS)).toBe(130);
    expect(pickDetent(260, -0.2, STOPS)).toBe(310);
    expect(pickDetent(65, 0, STOPS)).toBe(0);
    expect(pickDetent(-20, 0, STOPS)).toBe(0);
    expect(pickDetent(500, 0, STOPS)).toBe(310);
  });

  it("goes one stop on in the direction of a flick, however little it travelled", () => {
    expect(pickDetent(10, 1, STOPS)).toBe(130);
    expect(pickDetent(140, 1, STOPS)).toBe(310);
    expect(pickDetent(120, -1, STOPS)).toBe(0);
    expect(pickDetent(300, -1, STOPS)).toBe(130);
  });

  it("leaves the stop it stands on, and holds the last one it can reach", () => {
    expect(pickDetent(130, 1, STOPS)).toBe(310);
    expect(pickDetent(130.4, -1, STOPS)).toBe(0);
    expect(pickDetent(310, 1, STOPS)).toBe(310);
    expect(pickDetent(0, -1, STOPS)).toBe(0);
  });
});
