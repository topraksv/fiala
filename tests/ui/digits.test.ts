/**
 * How a rolling figure pairs its columns when the amount changes
 * (`src/kit/ui/digits.ts`): from the right, so the ones place stays the ones
 * place, and each digit rolls the way the amount went.
 */

import { describe, expect, it } from "vitest";

import { DIGIT_STRIP, pairColumns, rollTo, rose } from "../../src/kit/ui/digits";

const kept = (before: string, after: string) => pairColumns(before, after).columns.map(({ from, char }) => `${from ?? "+"}${char}`);

describe("pairColumns", () => {
  it("keeps every column of a figure as long as the last one", () => {
    expect(kept("12,50 ₺", "13,75 ₺")).toEqual(["01", "13", "2,", "37", "45", "5 ", "6₺"]);
    expect(pairColumns("12,50 ₺", "13,75 ₺").gone).toEqual([]);
  });

  it("pairs from the right when the figure grows, so the new digits arrive in front", () => {
    expect(kept("950 ₺", "1.200 ₺")).toEqual(["+1", "+.", "02", "10", "20", "3 ", "4₺"]);
  });

  it("lets the front columns go when the figure shrinks", () => {
    const { columns, gone } = pairColumns("1.200 ₺", "950 ₺");
    expect(columns.map(({ from }) => from)).toEqual([2, 3, 4, 5, 6]);
    expect(gone).toEqual([0, 1]);
  });

  it("replaces a digit by a sign, and a sign by another, rather than rolling one into the other", () => {
    expect(pairColumns("150", "−50")).toEqual({ columns: [{ char: "−", from: null }, { char: "5", from: 1 }, { char: "0", from: 2 }], gone: [0] });
    expect(kept("+50", "−50")).toEqual(["+−", "15", "20"]);
  });
});

describe("rollTo", () => {
  it("rolls up through 9 and down through 0 to the next such digit", () => {
    expect(rollTo(8, 2, true)).toEqual({ from: 8, to: 12 });
    expect(rollTo(2, 8, false)).toEqual({ from: 12, to: 8 });
  });

  it("rests where it is when the digit did not change", () => {
    expect(rollTo(17, 7, true)).toEqual({ from: 7, to: 7 });
    expect(rollTo(7, 7, false)).toEqual({ from: 17, to: 17 });
  });

  it("goes on from midway, and never past an end of the strip", () => {
    expect(rollTo(14.5, 6, true)).toEqual({ from: 4.5, to: 6 });
    expect(rollTo(4.5, 3, false)).toEqual({ from: 14.5, to: 13 });
    for (let at = 0; at < 20; at += 0.5) {
      for (let digit = 0; digit < 10; digit += 1) {
        for (const { from, to } of [rollTo(at, digit, true), rollTo(at, digit, false)]) {
          expect(DIGIT_STRIP[to]).toBe(String(digit));
          expect(Math.min(from, to)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

describe("rose", () => {
  it("reads the amount and its sign, not the length of the text", () => {
    expect(rose("950 ₺", "1.200 ₺")).toBe(true);
    expect(rose("1.200,00 ₺", "999,90 ₺")).toBe(false);
    expect(rose("−50 ₺", "−20 ₺")).toBe(true);
    expect(rose("20 ₺", "−50 ₺")).toBe(false);
  });
});
