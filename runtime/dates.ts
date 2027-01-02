// Days for a handler. A day is a text such as "2027-03-01", as a date field holds it, and days are
// compared as texts: `due_on < today`. `ctx.now` is a moment in UTC. Which day that is depends on
// where you are, so everything that goes between a moment and a day takes a time zone, by its
// name: "Europe/Oslo".

const MINUTE = 60_000;
const DAY = 86_400_000;

const show = (value: unknown) => JSON.stringify(value) ?? String(value);

/** The start of the day in UTC, which is only used to count with. */
function parseDay(day: string): number {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00.000Z`) : Number.NaN;
  // 30 February is read as 2 March by some, so what comes out must be what went in.
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) {
    throw new Error(`${show(day)} is not a day, such as "2027-03-01".`);
  }
  return at;
}

function writeDay(at: number): string {
  const text = Number.isNaN(at) || Math.abs(at) > 8.64e15 ? "" : new Date(at).toISOString();
  if (!/^\d{4}-/.test(text) || text.startsWith("0000")) {
    throw new Error("The day is outside the years 0001 to 9999, so it cannot be stored.");
  }
  return text.slice(0, 10);
}

function parseMoment(moment: string): number {
  const text = typeof moment === "string" ? moment : "";
  // Without a zone it would be read as the time of the machine.
  const at = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/i.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(at)) {
    throw new Error(`${show(moment)} is not a time with a zone, such as ctx.now.`);
  }
  return at;
}

function wholeNumber(count: number, what: string): void {
  if (!Number.isSafeInteger(count)) {
    throw new Error(`${show(count)} is not a whole number of ${what}.`);
  }
}

const clocks = new Map<string, Intl.DateTimeFormat>();
/** What a clock on the wall shows in a time zone, as if it were a time in UTC. */
function wall(at: number, timeZone: string): number {
  let clock = clocks.get(timeZone);
  if (!clock) {
    try {
      if (typeof timeZone !== "string") throw new Error();
      clock = new Intl.DateTimeFormat("en-US", {
        timeZone,
        calendar: "gregory",
        numberingSystem: "latn",
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      });
    } catch {
      throw new Error(`${show(timeZone)} is not a time zone, such as "Europe/Oslo" or "UTC".`);
    }
    clocks.set(timeZone, clock);
  }
  const part: Record<string, number> = {};
  for (const { type, value } of clock.formatToParts(at)) part[type] = Number(value);
  const shown = new Date(0);
  shown.setUTCFullYear(part.year!, part.month! - 1, part.day!);
  return shown.setUTCHours(part.hour!, part.minute!, part.second!);
}

/**
 * The first moment when the clock on the wall shows at least this. A time that comes twice, when
 * the clock is set back, is the first of the two, and one that is skipped is when it is skipped.
 */
function whenWallShows(shown: number, timeZone: string): number {
  const [before, after] = [shown - DAY, shown + DAY].map((at) => shown - (wall(at, timeZone) - at));
  let low = Math.min(before!, after!);
  let high = Math.max(before!, after!);
  if (wall(low, timeZone) >= shown) return low;
  // The clock is changed near this time: find the minute where it passes.
  while (high - low > MINUTE) {
    const middle = low + Math.floor((high - low) / MINUTE / 2) * MINUTE;
    if (wall(middle, timeZone) >= shown) high = middle;
    else low = middle;
  }
  return high;
}

export const dates = {
  /**
   * The day it is at a moment, in a time zone. Today is `dates.dayOf(ctx.now, "Europe/Oslo")`.
   * `ctx.now.slice(0, 10)` is the day in UTC, which is yesterday for an hour or two each night.
   */
  dayOf: (moment: string, timeZone: string): string =>
    writeDay(Math.floor(wall(parseMoment(moment), timeZone) / DAY) * DAY),
  /**
   * The moment a day begins in a time zone, as a timestamp field holds it. The times of a day are
   * from `startOf(day, zone)` and before `startOf(dates.addDays(day, 1), zone)`. The last moment to
   * do something on a day is before the next one begins.
   */
  startOf: (day: string, timeZone: string): string => dates.at(day, "00:00", timeZone),
  /**
   * The moment the clock shows a time on a day: `dates.at("2027-03-01", "08:30", "Europe/Oslo")`.
   * When the clock is changed, a time that comes twice is the first one, and one that is skipped is
   * the moment it is skipped.
   */
  at(day: string, time: string, timeZone: string): string {
    const found = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
    if (!found) throw new Error(`${show(time)} is not a time of day, such as "08:30".`);
    const shown = parseDay(day) + (Number(found[1]) * 60 + Number(found[2])) * MINUTE;
    return new Date(whenWallShows(shown, timeZone)).toISOString();
  },
  /** `addDays("2027-02-28", 1)` is `"2027-03-01"`. Fewer than 0 goes back. */
  addDays(day: string, days: number): string {
    wholeNumber(days, "days");
    return writeDay(parseDay(day) + days * DAY);
  },
  /**
   * The same day of another month, or the last day of it when it is shorter:
   * `addMonths("2027-01-31", 1)` is `"2027-02-28"`. Count each date of a series from the first one,
   * and not from the one before: 31 January and 2 months is 31 March. A year is 12 months.
   */
  addMonths(day: string, months: number): string {
    wholeNumber(months, "months");
    const from = new Date(parseDay(day));
    const first = new Date(0);
    first.setUTCFullYear(from.getUTCFullYear(), from.getUTCMonth() + months, 1);
    const last = new Date(first);
    last.setUTCMonth(first.getUTCMonth() + 1, 0);
    first.setUTCDate(Math.min(from.getUTCDate(), last.getUTCDate()));
    return writeDay(first.getTime());
  },
  /**
   * How many days it is from one day to another: `daysBetween("2027-03-01", "2027-03-04")` is 3.
   * It is less than 0 when `to` is the earlier. Count both days by adding 1.
   */
  daysBetween: (from: string, to: string): number => (parseDay(to) - parseDay(from)) / DAY,
};
