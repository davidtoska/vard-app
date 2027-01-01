// A date is a day in the calendar, as text: 2026-05-01. The library counts its days in UTC.

const DAY = 86_400_000;

/** The day of a timestamp, in UTC. */
export const dayOf = (timestamp: string): string => timestamp.slice(0, 10);

/** The date a number of days after another. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY).toISOString().slice(0, 10);
}

/** How many days `later` is after `earlier`. Negative when it is before. */
export function daysBetween(earlier: string, later: string): number {
  return Math.round(
    (Date.parse(`${later}T00:00:00.000Z`) - Date.parse(`${earlier}T00:00:00.000Z`)) / DAY,
  );
}
