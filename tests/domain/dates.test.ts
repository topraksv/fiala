/** Calendar days: local, zone-free, whole days. */

import { describe, expect, it } from "vitest";

import { addDaysISO, addMonthsToKey, daysBetweenISO, isISODate, monthCells, monthKeyOf, partOfDay, todayISO } from "../../src/kit/domain/dates";

describe("dates", () => {
  it("reads a real day and refuses one that is not", () => {
    expect(isISODate("2026-02-28")).toBe(true);
    expect(isISODate("2028-02-29")).toBe(true);
    expect(isISODate("2026-02-29")).toBe(false);
    expect(isISODate("2026-13-01")).toBe(false);
    expect(isISODate("26-1-1")).toBe(false);
    expect(isISODate(null)).toBe(false);
  });

  it("holds every edge of a day: the first year, month and day, the last month, and nothing around the date", () => {
    expect(["0001-01-01", "2026-12-31", "2026-01-31"].map(isISODate)).toEqual([true, true, true]);
    expect(["0000-01-01", "2026-00-10", "2026-01-00", "2026-04-31", "x2026-01-01", "12026-01-01", "2026-01-011", "2026-01-01 ", "2026-1-01"].map(isISODate)).toEqual(
      Array(9).fill(false),
    );
    expect(isISODate({ toString: () => "2026-01-01" })).toBe(false);
  });

  it("takes today on the device's own calendar", () => {
    expect(todayISO(new Date(2026, 8, 26, 23, 59))).toBe("2026-09-26");
  });

  it("moves between months across a year", () => {
    expect(monthKeyOf("2026-09-26")).toBe("2026-09");
    expect(addMonthsToKey("2026-12", 1)).toBe("2027-01");
    expect(addMonthsToKey("2026-01", -1)).toBe("2025-12");
  });

  it("lays a month out from Monday, blank before its first day", () => {
    const cells = monthCells("2026-09");
    // 1 September 2026 is a Tuesday.
    expect(cells.slice(0, 2)).toEqual([null, "2026-09-01"]);
    expect(cells.at(-1)).toBe("2026-09-30");
    expect(cells).toHaveLength(31);
  });

  it("counts whole days between two, whatever the clock's zone", () => {
    expect(daysBetweenISO("2026-09-26", "2026-10-01")).toBe(5);
    expect(daysBetweenISO("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetweenISO("2026-09-26", "2026-09-25")).toBe(-1);
  });

  it("moves a day by days across a month, a year and a clock change", () => {
    expect(addDaysISO("2026-09-30", 1)).toBe("2026-10-01");
    expect(addDaysISO("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDaysISO("2026-03-28", 2)).toBe("2026-03-30");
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
