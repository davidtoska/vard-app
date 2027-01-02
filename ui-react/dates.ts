// Days without React: how they are written in a language, and how a month is laid out. A day is the
// text "2027-01-15", and is reckoned in UTC all the way: no day is skipped, or comes twice, when
// the clocks are changed where the user is.
import type { Mistake } from "./core.ts";

const DAY = 86_400_000;
const two = (n: number) => String(n).padStart(2, "0");

function dayOf(year: number, month: number, day: number): string | null {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const real =
    year >= 1 && year <= 9999 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}` : null;
}

const partsOf = (day: string) => day.split("-").map(Number) as [number, number, number];

/** Whether a text is a day that there is: not the 29th of February in most years. */
export function isDay(text: unknown): text is string {
  if (typeof text !== "string" || !/^\d{4}-\d\d-\d\d$/.test(text)) return false;
  return dayOf(...partsOf(text)) === text;
}

const timeOf = (day: string) => Date.parse(`${day}T00:00:00Z`);
const fromTime = (time: number) => {
  const date = new Date(time);
  return dayOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
};

/** The day so many days later. The first and the last day there is are where it ends. */
export const addDays = (day: string, count: number) => fromTime(timeOf(day) + count * DAY) ?? day;

/** The same day in another month, or the last one of it: a month after January 31 is February 28. */
export function addMonths(day: string, count: number): string {
  const [year, month, date] = partsOf(day);
  const months = year * 12 + month - 1 + count;
  const [toYear, toMonth] = [Math.floor(months / 12), (((months % 12) + 12) % 12) + 1];
  for (let d = date; d > 27; d--) {
    const found = dayOf(toYear, toMonth, d);
    if (found) return found;
  }
  return dayOf(toYear, toMonth, Math.min(date, 27)) ?? day;
}

/** Monday is 1 and Sunday is 7. */
export const weekday = (day: string) => ((new Date(timeOf(day)).getUTCDay() + 6) % 7) + 1;

/** The number of the week by ISO 8601: week 1 is the one with the first Thursday of the year. */
export function weekOf(day: string): number {
  const thursday = timeOf(day) + (4 - weekday(day)) * DAY;
  const first = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
  return Math.floor((thursday - first) / DAY / 7) + 1;
}

/** Where a week starts on a Sunday, for a browser that cannot tell. */
const SUNDAY = ["US", "CA", "MX", "BR", "JP", "KR", "TW", "HK", "IL", "IN", "ZA", "PH", "TH"];

/** The day a week starts with in a language: 1 is Monday and 7 is Sunday. */
export function firstWeekday(language: string): number {
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & {
      getWeekInfo?(): { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const told = locale.getWeekInfo?.().firstDay ?? locale.weekInfo?.firstDay;
    return told ?? (SUNDAY.includes(locale.maximize().region ?? "") ? 7 : 1);
  } catch {
    return 1;
  }
}

/** The weeks of the month a day is in. What is not a day of the month is `null`. */
export function weeksOf(day: string, first: number): (string | null)[][] {
  const [year, month] = partsOf(day);
  const days = Array.from({ length: 31 }, (_, i) => dayOf(year, month, i + 1)).filter(
    (one) => one !== null,
  );
  const before = (weekday(days[0]!) - first + 7) % 7;
  return Array.from({ length: Math.ceil((before + days.length) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, i) => days[week * 7 + i - before] ?? null),
  );
}

/** The day a key leads to in a calendar, or `null` when the key is not for it. */
export function dayKey(key: string, shift: boolean, day: string, first: number): string | null {
  const into = (weekday(day) - first + 7) % 7;
  switch (key) {
    case "ArrowLeft":
      return addDays(day, -1);
    case "ArrowRight":
      return addDays(day, 1);
    case "ArrowUp":
      return addDays(day, -7);
    case "ArrowDown":
      return addDays(day, 7);
    case "Home":
      return addDays(day, -into);
    case "End":
      return addDays(day, 6 - into);
    case "PageUp":
      return addMonths(day, shift ? -12 : -1);
    case "PageDown":
      return addMonths(day, shift ? 12 : 1);
    default:
      return null;
  }
}

// --- In a language ------------------------------------------------------------------------------

const format = (language: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(language, {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone: "UTC",
    ...options,
  });

const NUMBERS = { day: "2-digit", month: "2-digit", year: "numeric" } as const;
type Part = "day" | "month" | "year";

/** A day in numbers, in the order of the language: 15.01.2027, or 01/15/2027. */
function inNumbers(language: string, parts: Record<Part, string>): string {
  return format(language, NUMBERS)
    .formatToParts(0)
    .map(({ type, value }) => (Object.hasOwn(parts, type) ? parts[type as Part] : value))
    .join("")
    .replaceAll(/[\u200e\u200f]/g, "")
    .trim();
}

/** How a day is written in a field. */
export function writeDay(day: string, language: string): string {
  const [year = "", month = "", date = ""] = day.split("-");
  return inNumbers(language, { year, month, day: date });
}

/** How a day is to be written, such as "dd.mm.yyyy". */
export const dayForm = (
  language: string,
  words: { dayForm: string; monthForm: string; yearForm: string },
) => inNumbers(language, { day: words.dayForm, month: words.monthForm, year: words.yearForm });

/**
 * The day that is written, or `null` when it is not a whole one. The order is the one of the
 * language, whatever sign is between, and the year has four digits: nothing is guessed. A day with
 * the year first is the same in every language.
 */
export function readDay(text: string, language: string): string | null {
  const found = /^(\d+)[\s./-]+(\d+)[\s./-]+(\d+)[\s./-]*$/.exec(text.trim());
  if (!found) return null;
  const numbers = found.slice(1);
  const order =
    numbers[0]!.length === 4
      ? (["year", "month", "day"] as const)
      : format(language, NUMBERS)
          .formatToParts(0)
          .flatMap(({ type }) => (["day", "month", "year"].includes(type) ? [type as Part] : []));
  const part = (name: Part) => numbers[order.indexOf(name)] ?? "";
  if (part("year").length !== 4 || part("month").length > 2 || part("day").length > 2) return null;
  return dayOf(Number(part("year")), Number(part("month")), Number(part("day")));
}

const sayer = (options: Intl.DateTimeFormatOptions) => (day: string, language: string) =>
  format(language, options).format(timeOf(day));
/** "January 2027" */
export const sayMonth = sayer({ month: "long", year: "numeric" });
/** "Friday, January 15, 2027" */
export const sayDay = sayer({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
/** "Jan 15, 2027" */
export const sayShort = sayer({ dateStyle: "medium" });

/** The names of the days of a week, from its first one, whole and short. */
export function weekdays(language: string, first: number): { name: string; short: string }[] {
  // The first of January 2024 was a Monday.
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays("2024-01-01", first - 1 + i);
    const say = (weekday: "long" | "short") => format(language, { weekday }).format(timeOf(day));
    return { name: say("long"), short: say("short").replace(/\.$/, "") };
  });
}

// --- What can be chosen -------------------------------------------------------------------------

/** The days that can be chosen. They are all in the form "2027-01-15". */
export interface DayLimits {
  /** The first day that can be chosen, and the last. */
  min?: string;
  max?: string;
  /** Whether a day between them is closed. */
  closed?: (day: string) => boolean;
}

/** Why a day cannot be chosen, or `null`. */
export function wrongDay(day: string, { min, max, closed }: DayLimits): Mistake | null {
  if (min !== undefined && day < min) return { limit: "tooEarly", n: min };
  if (max !== undefined && day > max) return { limit: "tooLate", n: max };
  return closed?.(day) ? "closedDay" : null;
}

/** The nearest day that is not before the first one, and not after the last. */
export function within(day: string, { min, max }: DayLimits): string {
  if (min !== undefined && day < min) return min;
  return max !== undefined && day > max ? max : day;
}
