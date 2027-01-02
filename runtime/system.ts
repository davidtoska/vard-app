// Commands that the application runs itself: after an event, and at a time. They are the commands
// that list no client, so that no request can reach them, and the document says so.
import { commandInput } from "vard-format";
import { checkKey, runCommand } from "./commands.ts";
import type { Caller } from "./conditions.ts";
import { dates } from "./dates.ts";
import { isChanged, type Runtime } from "./runtime.ts";
import { isBusy } from "./schema.ts";
import { type Input, own, Problem, parseInput } from "./util.ts";

/**
 * The application as a caller. It is no User, so no rule of access is about it: `system` says
 * that none is asked. Only code of the application makes one, and never from a request.
 */
export const systemCaller = (now: string): Caller => ({
  actor: { id: null, role: null, kind: "system" },
  client: "system",
  now,
  system: true,
});

/** The input of a command for the system, checked and with its defaults. */
function systemInput(rt: Runtime, name: string, input: unknown, now: string): Input {
  const command = own<any>(rt.doc.commands, name);
  if (!command) throw new Error(`The service has no command ${name}.`);
  // Its access rule says who may run it, and the application is none of them.
  if (command.clients.length) {
    throw new Error(
      `${name} is for ${command.clients.join(", ")}, and its access rule says who may run it. The application runs only commands that list no client: make one of its own, with "clients: []", and share the code in src/lib.`,
    );
  }
  try {
    return parseInput(rt.doc, commandInput(rt.doc, name) as any, input ?? {}, now);
  } catch (err) {
    if (!(err instanceof Problem) || !err.errors) throw err;
    const said = err.errors.map((e) => `${e.field}: ${e.message}`).join(" ");
    throw new Problem(err.status, err.code, `The input of ${name} is wrong. ${said}`, err.errors);
  }
}

/** Runs a command as the application, and gives its output. */
export async function runAsSystem(
  rt: Runtime,
  now: () => string,
  name: string,
  input: unknown,
  key?: string,
): Promise<Record<string, any>> {
  const time = now();
  const values = systemInput(rt, name, input, time);
  const command = rt.doc.commands[name];
  // Over HTTP it is ignored. Here the one who gives it counts on that the work is done once.
  if (key !== undefined && command.idempotency === "none") {
    throw new Error(
      `${name} has idempotency "none", so it would run again each time, also with the same key. Write idempotency: "optional" on it in the service, or leave the key out.`,
    );
  }
  checkKey(command, key);
  const reply = await rt.exclusive(() => runCommand(rt, systemCaller(time), name, key, values));
  return reply.json.data;
}

// --- At a time ----------------------------------------------------------------------------------

/** A command that runs by itself: every so many minutes, or each day at a time in a time zone. */
export interface Job {
  command: string;
  input?: unknown;
  /** What the job is called in the database and in the log. Default: the command. */
  name?: string;
  /**
   * From 1 to 1440, counted from each midnight in UTC, so that every process has the same times:
   * 15 is :00, :15 ... One that does not divide a day begins again at midnight: 50 is at 23:20,
   * 00:00 and 00:50.
   */
  everyMinutes?: number;
  /** `"06:00"`, together with `timeZone`. */
  at?: string;
  timeZone?: string;
}

export interface Schedule {
  /** Runs what is due now, and gives the names of the jobs that ran. For a test with a clock. */
  runDue(): Promise<string[]>;
  /** Starts no more jobs. Done when the one that is running is. A server that stops does this. */
  stop(): Promise<void>;
}

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
/** The longest sleep, so that a clock that is set, or a machine that slept, is noticed. */
const LONGEST_SLEEP = MINUTE / 2;
const LONGEST_WAIT = 60 * MINUTE;

interface Planned {
  name: string;
  command: string;
  /** As it was given: a default can be the day, and is filled in each time the job runs. */
  input: unknown;
  /** How the times are said, to see that they were changed. */
  plan: string;
  /** The last time at or before a moment, and the first after it. */
  last(now: number): number;
  next(now: number): number;
  /** After a failure: how many, the time it was for, and when to try that one again. */
  failed: number;
  slot: string;
  again: number;
}

function planned(rt: Runtime, job: Job, now: string): Planned {
  const name = job.name ?? job.command;
  const wrong = (why: string) => new Error(`The job ${name} cannot be planned: ${why}`);
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(name)) {
    throw wrong("its name must have 1 to 80 of A-Z a-z 0-9 . _ : -");
  }
  // A wrong input is found now, and not at the first time of the job.
  systemInput(rt, job.command, job.input, now);
  const common = { name, command: job.command, input: job.input, failed: 0, slot: "", again: 0 };
  const { everyMinutes, at, timeZone } = job;
  if ((everyMinutes === undefined) === (at === undefined)) {
    throw wrong("give it either everyMinutes, or at with timeZone.");
  }
  if (everyMinutes !== undefined) {
    if (!Number.isInteger(everyMinutes) || everyMinutes < 1) {
      throw wrong("everyMinutes must be a whole number, 1 or more.");
    }
    if (everyMinutes > 1440) {
      throw wrong(
        "everyMinutes is at most 1440, a day. Run it each day, and let the command find what is due.",
      );
    }
    const step = everyMinutes * MINUTE;
    const midnight = (now: number) => Math.floor(now / DAY) * DAY;
    const last = (now: number) => now - ((now - midnight(now)) % step);
    const next = (now: number) => Math.min(last(now) + step, midnight(now) + DAY);
    return { ...common, plan: `every ${everyMinutes}`, last, next };
  }
  if (timeZone === undefined) throw wrong('at needs a timeZone, such as "Europe/Oslo".');
  const on = (day: string) => Date.parse(dates.at(day, at!, timeZone));
  const today = (now: number) => dates.dayOf(new Date(now).toISOString(), timeZone);
  try {
    on(today(0));
  } catch (err) {
    throw wrong((err as Error).message);
  }
  return {
    ...common,
    plan: `at ${at} ${timeZone}`,
    last(now) {
      const time = on(today(now));
      return time <= now ? time : on(dates.addDays(today(now), -1));
    },
    next(now) {
      const time = on(today(now));
      return time > now ? time : on(dates.addDays(today(now), 1));
    },
  };
}

/** Thrown inside a command whose time another process has done, so that nothing is stored. */
const TAKEN = Symbol("another process did it");

/**
 * Runs commands at their times, until it is stopped. A job that is new, or has got other times,
 * starts at its next time. One that was missed while no server ran is done once when one starts.
 * When a command fails nothing of it is stored, and it is tried again after a minute, and then
 * after longer and longer, up to an hour. It is always tried at its next time.
 */
export function schedule(rt: Runtime, now: () => string, jobs: Job[]): Schedule {
  // Its timer would belong to that command, and so would every run of it.
  rt.refuseInside();
  const all = jobs.map((job) => planned(rt, job, now()));
  for (const [i, { name }] of all.entries()) {
    if (all.findIndex((job) => job.name === name) !== i) {
      throw new Error(`Two jobs are called ${name}. Give one of them another name.`);
    }
  }
  let stopped = false;
  let registered = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<unknown> = Promise.resolve();
  const time = () => Date.parse(now());

  const register = () => {
    const work = () => {
      for (const { name, plan, last } of all) {
        rt.run(
          `INSERT INTO "_vard_schedule" ("name", "plan", "slot") VALUES (:name, :plan, :slot)
           ON CONFLICT ("name") DO UPDATE SET "plan" = :plan, "slot" = :slot WHERE "plan" <> :plan`,
          { name, plan, slot: new Date(last(time())).toISOString() },
        );
      }
      registered = true;
    };
    return rt.exclusive(() => rt.transaction("write", work, 0));
  };

  /** Whether the time is still to be done. */
  const isOpen = (name: string, slot: string) => {
    const row = rt.get(`SELECT "slot" FROM "_vard_schedule" WHERE "name" = :name`, { name });
    return row !== undefined && row.slot < slot;
  };
  const close = (name: string, slot: string) =>
    rt.run(`UPDATE "_vard_schedule" SET "slot" = :slot WHERE "name" = :name`, { name, slot });

  async function runOne(job: Planned): Promise<boolean> {
    const { name, command } = job;
    const slot = new Date(job.last(time())).toISOString();
    const waits = job.slot === slot && job.again > time();
    if (waits || !(await rt.exclusive(() => isOpen(name, slot))) || stopped) return false;
    // The time is taken inside the transaction of the command: both are stored, or neither. That
    // is what makes it run once, so it has no key, also when callers of the command need one.
    const handler = own(rt.handlers, command);
    if (!handler) throw new Error(`There is no handler for ${command}.`);
    const claim = (ctx: unknown) => {
      if (!isOpen(name, slot)) throw TAKEN;
      close(name, slot);
      return handler(ctx);
    };
    const claiming: Runtime = {
      ...rt,
      handlers: { ...rt.handlers, [command]: claim },
      // While another process is writing, the job is left for the next pass.
      transaction: (kind, work) => rt.transaction(kind, work, 0),
    };
    try {
      const caller = systemCaller(now());
      const input = systemInput(rt, command, job.input, caller.now);
      await rt.exclusive(() => runCommand(claiming, caller, command, undefined, input));
      Object.assign(job, { failed: 0, again: 0 });
      return true;
    } catch (error) {
      if (error === TAKEN) return false;
      if (isBusy(error) || isChanged(error) || !rt.db.isOpen) throw error;
      const wait = Math.min(2 ** job.failed * MINUTE, LONGEST_WAIT);
      Object.assign(job, { failed: job.failed + 1, slot, again: time() + wait });
      const reason = `The job ${name} failed, and nothing of it is stored. It is tried again in ${wait / MINUTE} minute(s), or at its next time when that is sooner.`;
      rt.log({ level: "error", event: "scheduled_run_failed", operation: command, reason, error });
      return false;
    }
  }

  /** True in `busy` when another process was writing, and the rest is to be tried again soon. */
  async function pass(): Promise<{ ran: string[]; busy: boolean }> {
    const ran: string[] = [];
    if (stopped) return { ran, busy: false };
    try {
      if (!registered) await register();
      for (const job of all) {
        if (stopped) break;
        if (await runOne(job)) ran.push(job.name);
      }
    } catch (err) {
      if (!isBusy(err)) throw err;
      return { ran, busy: true };
    }
    return { ran, busy: false };
  }
  /** One pass at a time, also when a test asks while the timer is at work. */
  function once() {
    const result = running.then(pass);
    running = result.catch(() => {});
    return result;
  }

  function sleep(ms: number) {
    timer = setTimeout(async () => {
      let busy = false;
      try {
        ({ busy } = await once());
      } catch (error) {
        // The application was closed, or must be: then the log has said it, and a new start runs it.
        if (!rt.db.isOpen || isChanged(error)) return;
        rt.log({ level: "error", event: "scheduled_run_failed", error });
      }
      if (stopped || !rt.db.isOpen) return;
      const at = time();
      const waits = all.map((job) => Math.max(job.next(at) - at, 0));
      sleep(busy ? 1000 : Math.min(LONGEST_SLEEP, ...waits));
    }, ms);
    // A process that is done does not stay for this.
    timer.unref();
  }
  sleep(0);

  const stop = async () => {
    stopped = true;
    clearTimeout(timer);
    // What went wrong in it is said by the one who asked for it, or in the log.
    await running.catch(() => {});
  };
  rt.addWork(stop);
  return {
    async runDue() {
      // A pass waits for the one before it, and that one may be waiting for who asks here.
      rt.refuseInside();
      return (await once()).ran;
    },
    stop,
  };
}
