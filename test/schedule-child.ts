// One of two processes with the same schedule on the same database: see schedule.test.ts.
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { start } from "./depot.ts";

const [path, from, count] = process.argv.slice(2) as [string, string, string];
const db = new DatabaseSync(path);
// Starting makes the tables that are missing, which another process may be doing.
db.exec("PRAGMA busy_timeout = 5000;");
let minute = 0;
const now = () => new Date(Date.parse(from) + minute * 60_000).toISOString();
const { app } = start({
  db,
  now,
  log: (entry) => entry.level === "error" && console.error(entry),
  handlers: {
    "booking.expire": async ({ tx, now }) => {
      tx.Booking.create({ room: String(process.pid), starts_at: now });
      // The other one tries the same meanwhile.
      await sleep(1);
      return { gone: 0 };
    },
  },
});
// From here a lock is answered at once, as it is for a server that sets no time to wait.
db.exec("PRAGMA busy_timeout = 0;");
const jobs = app.schedule([{ command: "booking.expire", everyMinutes: 1 }]);
const done = () =>
  app.runtime.get(`SELECT "slot" FROM "_vard_schedule" WHERE "name" = 'booking.expire'`)?.slot;
for (; minute <= Number(count); minute++) {
  while (!(done0() >= now())) {
    await jobs.runDue();
    await sleep(1);
  }
}
jobs.stop();
db.close();

/** The table is not there before the first turn, and the database can be locked. */
function done0(): string {
  try {
    return done() ?? "";
  } catch {
    return "";
  }
}
