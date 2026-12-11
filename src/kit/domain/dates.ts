/**
 * Calendar days: a day is a local `YYYY-MM-DD` string and a month a `YYYY-MM`
 * key, so no time zone reaches a comparison.
 */

export type ISODate = string;
export type MonthKey = string;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const MONTH_END_DAY = 31;

const pad = (n: number) => String(n).padStart(2, "0");

/** Whether a value is a well-formed `YYYY-MM` key with a real month. Route params need it: `lastDayOf` THROWS on a bad month. */
export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === "string" && MONTH_KEY_RE.test(value) && Number(value.slice(0, 4)) >= 1;
}

/** Whether a value is a real Gregorian calendar date in `YYYY-MM-DD` form. */
export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const year = yearOf(value);
  const month = monthOf(value);
  const day = dayOf(value);
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function isMonthDay(value: string | number): boolean {
  const day = Number(value);
  return Number.isInteger(day) && day >= 1 && day <= MONTH_END_DAY;
}

export function assertISODate(value: string): ISODate {
  if (!isISODate(value)) throw new Error(`Invalid ISO date: ${value}`);
  return value;
}

export function monthKeyOf(date: ISODate): MonthKey {
  return date.slice(0, 7);
}

export function yearOf(key: MonthKey | ISODate): number {
  return Number(key.slice(0, 4));
}

export function monthOf(key: MonthKey | ISODate): number {
  return Number(key.slice(5, 7));
}

export function dayOf(date: ISODate): number {
  return Number(date.slice(8, 10));
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const days = lengths[month - 1];
  if (days == null) throw new Error(`Invalid month: ${month}`);
  return days;
}

/** The year is padded to four digits: year 999 is `"0999"`, which sorts and parses as one. */
export function makeMonthKey(year: number, month: number): MonthKey {
  return `${String(year).padStart(4, "0")}-${pad(month)}`;
}

function makeISODate(year: number, month: number, day: number): ISODate {
  return `${makeMonthKey(year, month)}-${pad(day)}`;
}

/**
 * Clamp a nominal day-of-month (e.g. billing day 31) into the given month.
 * Fails closed on 0, NaN or negative days: they would otherwise become strings
 * like `"2026-03-00"` that sort and filter as real dates. Generation sites
 * guard with `isMonthDay` and skip rather than invent a date.
 */
export function clampDayToMonth(year: number, month: number, day: number): ISODate {
  if (!isMonthDay(day)) throw new Error(`Invalid day of month: ${day}`);
  return makeISODate(year, month, Math.min(day, daysInMonth(year, month)));
}

export function addMonthsToKey(key: MonthKey, delta: number): MonthKey {
  const total = yearOf(key) * 12 + (monthOf(key) - 1) + delta;
  return makeMonthKey(Math.floor(total / 12), (total % 12) + 1);
}

/** Whole months from `a` to `b` (b - a). */
export function monthDiff(a: MonthKey, b: MonthKey): number {
  return yearOf(b) * 12 + monthOf(b) - (yearOf(a) * 12 + monthOf(a));
}

/** Inclusive range of month keys; an end before the start is none, as `Array.from` reads a negative length as 0. */
export function monthRange(start: MonthKey, end: MonthKey): MonthKey[] {
  return Array.from({ length: monthDiff(start, end) + 1 }, (_, i) => addMonthsToKey(start, i));
}

export function firstDayOf(key: MonthKey): ISODate {
  return `${key}-01`;
}

export function lastDayOf(key: MonthKey): ISODate {
  return clampDayToMonth(yearOf(key), monthOf(key), MONTH_END_DAY);
}

/** A month's days in a Monday-first grid, `null` in the cells before its first. */
export function monthCells(key: MonthKey): (ISODate | null)[] {
  const year = yearOf(key);
  const month = monthOf(key);
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  return [...Array<null>(lead).fill(null), ...Array.from({ length: daysInMonth(year, month) }, (_, at) => `${key}-${pad(at + 1)}`)];
}

export function todayISO(now: Date = new Date()): ISODate {
  return makeISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * The LOCAL calendar day a stored UTC timestamp falls on. Slicing the first ten
 * characters reads the UTC day, which is behind the local one for hours of
 * every day east of UTC. Null for absent or unparseable input.
 */
export function localDayOfTimestamp(timestamp: unknown): ISODate | null {
  // A number is a timestamp `Date` accepts and this contract does not.
  if (typeof timestamp !== "string") return null;
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime()) ? null : todayISO(parsed);
}

/** The day `delta` days from `date`, at UTC noon so no local↔UTC conversion can shift the calendar day. */
export function addDaysISO(date: ISODate, delta: number): ISODate {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** Whole calendar days from `a` to `b` (b − a), measured at noon so a clock change moves nothing. */
export function daysBetweenISO(a: ISODate, b: ISODate): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

type PartOfDay = "night" | "morning" | "day" | "evening";

/** Greeting hours on the device's clock: before 6 is still night. */
export function partOfDay(now: Date = new Date()): PartOfDay {
  const hour = now.getHours();
  if (hour < 6) return "night";
  if (hour < 12) return "morning";
  if (hour < 18) return "day";
  return "evening";
}
