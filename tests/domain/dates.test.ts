/** Calendar days: local, zone-free, whole days. */

import { describe, expect, it } from "vitest";

import {
  addDaysISO,
  addMonthsToKey,
  assertISODate,
  clampDayToMonth,
  daysBetweenISO,
  daysInMonth,
  firstDayOf,
  isISODate,
  isMonthDay,
  isMonthKey,
  lastDayOf,
  localDayOfTimestamp,
  makeMonthKey,
  monthCells,
  monthKeyOf,
  monthRange,
  partOfDay,
  todayISO,
} from "../../src/kit/domain/dates";

describe("dates", () => {
  it("reads a real day, to every edge, and nothing around it", () => {
    expect(["2026-02-28", "2028-02-29", "2024-02-29", "0001-01-01", "2026-12-31", "2026-01-31"].every(isISODate)).toBe(true);
    const wrong = ["2026-02-29", "2026-02-31", "2026-13-01", "26-1-1", null, "0000-01-01", "2026-00-10", "2026-01-00", "2026-04-31", "x2026-01-01", "2026-01-01x", "12026-01-01", "2026-01-011", "2026-01-01 ", "2026-1-01", "2026-01-012026-01-01", { toString: () => "2026-01-01" }];
    expect(wrong.filter(isISODate)).toEqual([]);
    const dateLike = { toString: () => "2026-01-01", slice: (start: number, end: number) => "2026-01-01".slice(start, end) };
    expect(isISODate(dateLike)).toBe(false);
    expect(assertISODate("2026-12-31")).toBe("2026-12-31");
    expect(() => assertISODate("2026-02-31")).toThrow(/Invalid ISO date/);
  });

  it("reads a month key, anchored at both ends, and refuses a route param that is not one", () => {
    for (const key of ["0001-01", "2026-01", "2026-07", "2026-12", "1999-10"]) expect(isMonthKey(key)).toBe(true);
    const monthLike = { toString: () => "2026-01", slice: (start: number, end: number) => "2026-01".slice(start, end) };
    for (const bad of ["garbage", "0000-01", "x2026-01", "2026-01x", "2026-13", "2026-00", "2026-99", "2026-7", "", "../etc", "2026", "2026-012026-01", null, undefined, 202607, monthLike]) {
      expect(isMonthKey(bad)).toBe(false);
    }
    // The reason the guard exists: the range helpers throw on exactly those values, during render.
    for (const bad of ["garbage", "2026-13", "", "../etc"]) expect(() => lastDayOf(bad)).toThrow(/Invalid month/);
  });

  it("takes today on the device's own calendar", () => {
    expect(todayISO(new Date(2026, 8, 26, 23, 59))).toBe("2026-09-26");
  });

  it("moves between months across a year, the year always four digits", () => {
    expect(monthKeyOf("2026-09-26")).toBe("2026-09");
    expect(addMonthsToKey("2026-12", 1)).toBe("2027-01");
    expect(addMonthsToKey("2026-01", -1)).toBe("2025-12");
    expect(addMonthsToKey("1000-01", -1)).toBe("0999-12");
    expect(makeMonthKey(7, 2)).toBe("0007-02");
    expect(monthRange("2026-02", "2026-01")).toEqual([]);
    expect(monthRange("2026-03", "2026-01")).toEqual([]);
    expect(monthRange("2026-01", "2026-01")).toEqual(["2026-01"]);
  });

  it("keeps month and day algebra across the full 400-year Gregorian cycle", () => {
    for (let year = 2000; year < 2400; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        const key = makeMonthKey(year, month);
        const next = addMonthsToKey(key, 1);
        const last = lastDayOf(key);
        expect(monthRange(key, next)).toEqual([key, next]);
        expect(isISODate(last)).toBe(true);
        expect(addDaysISO(last, 1)).toBe(firstDayOf(next));
        expect(daysBetweenISO(firstDayOf(key), firstDayOf(next))).toBe(daysInMonth(year, month));
      }
    }
  });

  it("clamps a month-end day of 31 into the month, and invents no day outside 1–31", () => {
    expect([isMonthDay("31"), isMonthDay(1)]).toEqual([true, true]);
    expect(clampDayToMonth(2026, 2, 31)).toBe("2026-02-28");
    expect(clampDayToMonth(2024, 2, 31)).toBe("2024-02-29");
    expect(clampDayToMonth(2026, 4, 31)).toBe("2026-04-30");
    expect(clampDayToMonth(2026, 3, 15)).toBe("2026-03-15");
    // A fabricated "2026-03-00" would sort and compare as a real date.
    for (const day of [0, -5, 32, 99, NaN, 1.5, Infinity]) expect(() => clampDayToMonth(2026, 3, day)).toThrow(/invalid day of month/i);
    for (const value of ["", "0", "32", "2.5", "not-a-day"]) expect(isMonthDay(value)).toBe(false);
  });

  it("lays a month out from Monday, blank before its first day", () => {
    const cells = monthCells("2026-09");
    // 1 September 2026 is a Tuesday.
    expect(cells.slice(0, 2)).toEqual([null, "2026-09-01"]);
    expect(cells.at(-1)).toBe("2026-09-30");
    expect(cells).toHaveLength(31);
  });

  // The timezone-dependent half is Helix's locale-timezone test.
  it("reads a stored timestamp as a calendar day, and invents none", () => {
    expect(localDayOfTimestamp("2026-08-18T09:00:00.000Z")).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    // A number is a plausible timestamp everywhere except this contract.
    for (const value of [null, undefined, "", "not a timestamp", "2026-13-45T99:00:00.000Z", 1_755_000_000_000, { createdAt: "2026-08-18" }]) {
      expect(localDayOfTimestamp(value)).toBeNull();
    }
  });

  it("counts whole days between two, whatever the clock's zone", () => {
    expect(daysBetweenISO("2026-09-26", "2026-10-01")).toBe(5);
    expect(daysBetweenISO("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetweenISO("2026-09-26", "2026-09-25")).toBe(-1);
    expect(daysBetweenISO("2024-02-28", "2024-03-01")).toBe(2);
  });

  it("moves a day by days across a month, a year, a leap day and a clock change", () => {
    expect(addDaysISO("2026-09-30", 1)).toBe("2026-10-01");
    expect(addDaysISO("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDaysISO("2026-03-28", 2)).toBe("2026-03-30");
    expect(addDaysISO("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysISO("2025-02-28", 1)).toBe("2025-03-01");
    expect(addDaysISO("2026-07-11", 0)).toBe("2026-07-11");
    expect(addDaysISO("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysISO("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("names the part of the day by the device's hour", () => {
    const at = (hour: number, minute: number) => partOfDay(new Date(2026, 9, 1, hour, minute));
    expect(at(0, 0)).toBe("night");
    expect(at(5, 59)).toBe("night");
    expect(at(6, 0)).toBe("morning");
    expect(at(11, 59)).toBe("morning");
    expect(at(12, 0)).toBe("day");
    expect(at(17, 59)).toBe("day");
    expect(at(18, 0)).toBe("evening");
    expect(at(23, 59)).toBe("evening");
  });
});
