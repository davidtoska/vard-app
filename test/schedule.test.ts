// Commands that the application runs itself: when it says so, and at their times.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { generate } from "../src/generate.ts";
import { depot, start, typesSay } from "./depot.ts";

const EXPIRE = "booking.expire";

/** An application with a clock that the test sets, and one job on it. */
function clock(at: string, options: { db?: DatabaseSync; fail?: () => boolean } = {}) {
  const ran: string[] = [];
  const c = { at };
  const s = start({
    ...(options.db ? { db: options.db } : {}),
    now: () => c.at,
    handlers: {
      [EXPIRE]: ({ tx, now, input, actor }) => {
        assert.deepEqual(actor, { id: null, role: null, kind: "system" });
        tx.Booking.create({ room: input.room, starts_at: now });
        if (options.fail?.()) throw new Error("not now");
        ran.push(now.slice(0, 16));
        return { gone: 1 };
      },
    },
  });
  const rows = () => Number(s.db.prepare(`SELECT COUNT(*) AS "n" FROM "Booking"`).get()!.n);
  const set = (now: string) => {
    c.at = now;
  };
  return { ...s, ran, rows, set };
}

test("the application runs a command that no client can call, and no other", async () => {
  const s = start({
    handlers: {
      "document.sent": ({ tx, target, input, actor, client }) => {
        assert.deepEqual(
          [actor.id, actor.role, actor.kind, client],
          [null, null, "system", "system"],
        );
        tx.Document.update(target.id, { reference: input.reference });
      },
      [EXPIRE]: ({ input }) => ({ gone: input.room === "any" ? 1 : 0 }),
    },
  });
  const document = await s.app.system((tx) => tx.Document.create({ name: "Letter" }));
  const body = { document_id: document.id, reference: "m-1" };
  await s.app.run("document.sent", body);
  assert.equal((await s.app.system((tx) => tx.Document.get(document.id))).reference, "m-1");
  // The output is checked, and an input has its default.
  assert.deepEqual(await s.app.run(EXPIRE), { gone: 1 });

  // A request cannot run it, whoever it is from.
  const asked = await s.post("/commands/document.sent", body);
  assert.deepEqual([asked.status, asked.json.code], [403, "ClientNotAllowed"]);
  // A command for people has a rule of who may run it, which the application never goes around.
  await assert.rejects(s.app.run("document.send", {}), /document\.send is for web, and its access/);
  await assert.rejects(s.app.run("document.lost"), /no command document\.lost/);
  await assert.rejects(s.app.run("document.sent", { ...body, reference: 5 }), (err: any) => {
    assert.deepEqual([err.code, err.status], ["ValidationError", 422]);
    assert.match(err.message, /The input of document\.sent is wrong\. reference: Must be a text\./);
    return true;
  });
  await assert.rejects(
    s.app.run("document.sent", { ...body, document_id: s.app.runtime.now() }),
    /document_id/,
  );
});

test("with a key the application runs a command once", async () => {
  const s = clock("2027-03-01T10:00:00.000Z");
  for (const _ of [1, 2]) {
    assert.deepEqual(await s.app.run(EXPIRE, { room: "a" }, { key: "event:7" }), { gone: 1 });
  }
  assert.equal(s.rows(), 1);
  await s.app.run(EXPIRE, { room: "a" }, { key: "event:8" });
  assert.equal(s.rows(), 2);
});

test("a file that the application made can be the input of a command it runs", async () => {
  const s = start();
  const doc = structuredClone(s.app.runtime.doc);
  doc.commands["document.add"].clients = [];
  const own = start({
    doc,
    handlers: {
      "document.add": ({ tx, input }) => ({ document_id: tx.Document.create(input).id }),
    },
  });
  const file = { filename: "a.csv", content_type: "text/csv", content: "a" };
  const content = await own.app.system((_tx, files) => files.create(file));
  await own.app.run("document.add", { name: "a", content });
  // It is in use now, and one that somebody uploaded was never the application's.
  await assert.rejects(
    own.app.run("document.add", { name: "b", content }),
    /content is not a file/,
  );
  const theirs = await own.app.system((_tx, files) => files.create(file));
  own.db.prepare(`UPDATE "_vard_files" SET "command" = 'x' WHERE "id" = ?`).run(theirs);
  await assert.rejects(
    own.app.run("document.add", { name: "b", content: theirs }),
    /content is not a file/,
  );
});

test("a job runs once at each of its times, and begins at the next one", async () => {
  const s = clock("2027-03-01T10:07:00.000Z");
  const jobs = s.app.schedule([{ command: EXPIRE, everyMinutes: 15, input: { room: "b" } }]);
  const due = async (now: string) => {
    s.set(now);
    return jobs.runDue();
  };
  assert.deepEqual(await due("2027-03-01T10:07:00.000Z"), []);
  assert.deepEqual(await due("2027-03-01T10:14:59.999Z"), []);
  assert.deepEqual(await due("2027-03-01T10:15:00.000Z"), [EXPIRE]);
  assert.deepEqual(await due("2027-03-01T10:20:00.000Z"), []);
  // What was missed is done once, however many times it was.
  assert.deepEqual(await due("2027-03-01T12:01:00.000Z"), [EXPIRE]);
  assert.deepEqual(await due("2027-03-01T12:02:00.000Z"), []);
  // A clock that is set back does not do a time again.
  assert.deepEqual(await due("2027-03-01T10:16:00.000Z"), []);
  jobs.stop();
  assert.deepEqual(await due("2027-03-01T13:00:00.000Z"), []);
  assert.equal(s.rows(), 2);
  assert.deepEqual(s.logged, []);
});

test("a time of day is that of the time zone, also when the clock is changed", async () => {
  const s = clock("2027-03-27T12:00:00.000Z");
  const jobs = s.app.schedule([{ command: EXPIRE, at: "02:30", timeZone: "Europe/Oslo" }]);
  await jobs.runDue();
  for (let hour = Date.parse("2027-03-27T12:00:00Z"); hour < Date.parse("2027-03-30T12:00:00Z"); ) {
    hour += 1_800_000;
    s.set(new Date(hour).toISOString());
    await jobs.runDue();
  }
  // On the 28th there is no 02:30: it is done when the clock goes from 02:00 to 03:00.
  assert.deepEqual(s.ran, ["2027-03-28T01:00", "2027-03-29T00:30", "2027-03-30T00:30"]);
  jobs.stop();
});

test("a restart does what was missed, and nothing twice", async () => {
  const db = new DatabaseSync(":memory:");
  const job = { command: EXPIRE, at: "06:00", timeZone: "UTC" };
  const run = async (now: string, plan: object = job) => {
    const s = clock(now, { db });
    const jobs = s.app.schedule([{ ...job, ...plan }]);
    const ran = await jobs.runDue();
    jobs.stop();
    return ran.length;
  };
  // New at ten: the first time is tomorrow.
  assert.equal(await run("2027-03-01T10:00:00.000Z"), 0);
  assert.equal(await run("2027-03-02T06:00:00.000Z"), 1);
  assert.equal(await run("2027-03-02T06:00:01.000Z"), 0);
  // No server ran at six, for two days.
  assert.equal(await run("2027-03-04T09:00:00.000Z"), 1);
  assert.equal(await run("2027-03-04T09:01:00.000Z"), 0);
  // Another time of day begins at its next time, as a new job does.
  assert.equal(await run("2027-03-04T10:00:00.000Z", { at: "08:00" }), 0);
  assert.equal(await run("2027-03-05T08:00:00.000Z", { at: "08:00" }), 1);
});

test("a job that fails stores nothing, is logged, and is tried again after longer and longer", async () => {
  let fails = true;
  const s = clock("2027-03-01T00:00:00.000Z", { fail: () => fails });
  const jobs = s.app.schedule([
    { command: EXPIRE, everyMinutes: 1440 },
    { command: EXPIRE, everyMinutes: 60, name: "hourly", input: { room: "h" } },
  ]);
  await jobs.runDue();
  const at = async (minute: number) => {
    s.set(new Date(Date.parse("2027-03-02T00:00:00Z") + minute * 60_000).toISOString());
    const before = s.logged.length;
    const ran = await jobs.runDue();
    return [s.logged.length - before, ran.length];
  };
  assert.deepEqual(await at(0), [2, 0]);
  assert.match(s.logged[0]!, /^scheduled_run_failed: not now/);
  assert.equal(s.rows(), 0);
  assert.deepEqual(await at(0.5), [0, 0]);
  assert.deepEqual(await at(1), [2, 0]);
  assert.deepEqual(await at(2), [0, 0]);
  assert.deepEqual(await at(3), [2, 0]);
  fails = false;
  assert.deepEqual(await at(6), [0, 0]);
  assert.deepEqual(await at(7), [0, 2]);
  assert.deepEqual(await at(8), [0, 0]);
  assert.equal(s.rows(), 2);
  jobs.stop();
});

test("a job that failed is tried at its next time, also while it waits for the last one", async () => {
  let fails = true;
  const s = clock("2027-03-01T00:00:00.000Z", { fail: () => fails });
  const jobs = s.app.schedule([{ command: EXPIRE, everyMinutes: 5 }]);
  await jobs.runDue();
  const tried: number[] = [];
  for (let minute = 5; minute < 30; minute++) {
    s.set(new Date(Date.parse("2027-03-01T00:00:00Z") + minute * 60_000).toISOString());
    const before = s.logged.length;
    await jobs.runDue();
    if (s.logged.length > before) tried.push(minute);
  }
  // After 1 and 2 minutes, and then each time it is due, however long the wait has become.
  assert.deepEqual(tried, [5, 6, 8, 10, 15, 20, 25]);
  fails = false;
  s.set("2027-03-01T00:30:00.000Z");
  assert.deepEqual(await jobs.runDue(), [EXPIRE]);
  jobs.stop();
});

test("everyMinutes is counted from midnight, also when it does not divide a day", async () => {
  const s = clock("2027-01-10T22:31:00.000Z");
  const jobs = s.app.schedule([{ command: EXPIRE, everyMinutes: 50 }]);
  for (let minute = 0; minute < 200; minute++) {
    s.set(new Date(Date.parse("2027-01-10T22:31:00Z") + minute * 60_000).toISOString());
    await jobs.runDue();
  }
  assert.deepEqual(
    s.ran.map((time) => time.slice(11)),
    ["23:20", "00:00", "00:50", "01:40"],
  );
  jobs.stop();
});

test("a key is refused for a command that would not remember it", async () => {
  const doc = structuredClone(depot);
  doc.commands[EXPIRE].idempotency = "none";
  let ran = 0;
  const { app } = start({ doc, handlers: { [EXPIRE]: () => ({ gone: ++ran }) } });
  await assert.rejects(app.run(EXPIRE, {}, { key: "k" }), /booking\.expire has idempotency "none"/);
  assert.equal(ran, 0);
  assert.deepEqual(await app.run(EXPIRE, {}), { gone: 1 });
});

test("while another process writes, a job waits for its turn and is no failure", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vard-app-"));
  const other = new DatabaseSync(join(dir, "a.db"));
  other.exec("PRAGMA journal_mode = WAL;");
  const s = clock("2027-03-01T10:00:00.000Z", { db: new DatabaseSync(join(dir, "a.db")) });
  const jobs = s.app.schedule([{ command: EXPIRE, everyMinutes: 1 }]);
  try {
    await jobs.runDue();
    s.set("2027-03-01T10:01:00.000Z");
    other.exec("BEGIN IMMEDIATE");
    assert.deepEqual(await jobs.runDue(), []);
    assert.deepEqual(s.logged, []);
    other.exec("COMMIT");
    assert.deepEqual(await jobs.runDue(), [EXPIRE]);
  } finally {
    jobs.stop();
    other.close();
    s.db.close();
    rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("two processes with the same schedule do each time once between them", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vard-app-"));
  const path = join(dir, "a.db");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  start({ db });
  const child = fileURLToPath(new URL("./schedule-child.ts", import.meta.url));
  const args = ["--disable-warning=ExperimentalWarning", child, path, "2027-03-01T10:00:00Z", "40"];
  const run = () =>
    new Promise<string>((done) => {
      const made = spawn(process.execPath, args, { stdio: ["ignore", "inherit", "pipe"] });
      let said = "";
      made.stderr.on("data", (chunk) => {
        said += chunk;
      });
      made.on("close", (code) => done(`${code} ${said}`));
    });
  try {
    assert.deepEqual(await Promise.all([run(), run()]), ["0 ", "0 "]);
    const rows = db
      .prepare(`SELECT "starts_at", COUNT(*) AS "n" FROM "Booking" GROUP BY "starts_at"`)
      .all();
    assert.equal(rows.length, 40);
    assert.ok(rows.every((row) => row.n === 1));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("the timer runs a job by itself, and stops with the application", async () => {
  const s = clock("2027-03-01T10:00:00.000Z");
  const jobs = s.app.schedule([{ command: EXPIRE, everyMinutes: 1 }]);
  await jobs.runDue();
  jobs.stop();
  s.set("2027-03-01T10:01:00.000Z");
  const again = s.app.schedule([{ command: EXPIRE, everyMinutes: 1 }]);
  // The timer is not waited for by the process, so the test waits.
  for (let i = 0; i < 100 && s.ran.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(s.ran, ["2027-03-01T10:01"]);
  s.db.close();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(s.logged, []);
  again.stop();
});

test("a schedule that cannot be is refused when the application starts", () => {
  const { app } = start();
  const at = { command: EXPIRE, timeZone: "Europe/Oslo" };
  for (const [jobs, said] of [
    [[{ command: EXPIRE }], /give it either everyMinutes, or at with timeZone/],
    [[{ ...at, at: "06:00", everyMinutes: 5 }], /give it either/],
    [[{ command: EXPIRE, everyMinutes: 0.5 }], /a whole number, 1 or more/],
    [[{ command: EXPIRE, everyMinutes: 1441 }], /at most 1440, a day/],
    [[{ ...at, at: "6:00" }], /"6:00" is not a time of day/],
    [[{ ...at, at: "06:00", timeZone: "Oslo" }], /"Oslo" is not a time zone/],
    [[{ command: EXPIRE, at: "06:00" }], /at needs a timeZone/],
    [[{ command: EXPIRE, everyMinutes: 5, input: { rom: "a" } }], /rom: Is not known/],
    [[{ command: "document.send", everyMinutes: 5 }], /document\.send is for web/],
    [[{ command: EXPIRE, everyMinutes: 5, name: "a b" }], /its name must have/],
    [
      [
        { command: EXPIRE, everyMinutes: 5 },
        { command: EXPIRE, everyMinutes: 9 },
      ],
      /Two jobs are called booking\.expire/,
    ],
  ] as const) {
    assert.throws(() => app.schedule([...jobs]), said);
  }
});

test("the drafts of a command for the system run it as the application", async () => {
  const { once: files, alongside, warnings } = generate(depot, { scaffold: true });
  const handler = files["src/handlers/document/sent.ts"]!;
  assert.match(handler, /No client can call this: the application runs it, with vard\.run/);
  assert.doesNotMatch(handler, /Who may run the command/);
  const draft = alongside["test/document.sent.test.ts"]!.text;
  assert.match(draft, /await t\.app\.run\("document\.sent", \{/);
  assert.doesNotMatch(draft, /const caller|await caller\.command|import .*\bok\b/);
  assert.ok(
    warnings.some((w) => w.startsWith("EMPTY_CLIENTS /commands/") && w.includes("vard.schedule")),
    warnings.join("\n"),
  );
});

test("the types know which commands the application runs, and what each is given", () => {
  const said = typesSay({
    "booking.expire": `import type { BookingExpireHandler } from "../../../gen/types.ts";
export const handler: BookingExpireHandler = ({ actor, client }) => {
  const nobody: null = actor.id;
  const system: "system" = client;
  return { gone: nobody === null && system ? 1 : 0 };
};
`,
    "src/jobs.ts": `import type { App } from "../gen/app.ts";
export const jobs = async (vard: App) => {
  vard.schedule([
    { command: "booking.expire", everyMinutes: 15 },
    { command: "booking.expire", name: "night", at: "02:00", timeZone: "Europe/Oslo", input: { room: "a" } },
  ]);
  // @ts-expect-error A time of day is that of a place.
  vard.schedule([{ command: "booking.expire", at: "02:00" }]);
  // @ts-expect-error This one must be given which document.
  vard.schedule([{ command: "document.sent", everyMinutes: 5 }]);
  // @ts-expect-error People run this one.
  await vard.run("document.send", { document_id: "" });
  // @ts-expect-error The input is missing.
  await vard.run("document.sent");
  const { gone } = await vard.run("booking.expire");
  return gone.toFixed();
};
`,
  });
  assert.equal(said, "");
});
