// What a server does by itself, with the ways it ends: jobs at their times and events, when the
// server is stopped, when it starts again, and when a backup is put back.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { allow, command, f, write } from "vard-spec";
import { makeApp, type Running, shelf, type TestApp } from "./server-app.ts";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const MAIN = `import { appendFileSync } from "node:fs";
import { startServer } from "../gen/server.ts";
import { authenticate } from "./auth.ts";
import { config } from "./config.ts";
import { ports } from "./ports.ts";

const say = (text: string) => appendFileSync(process.env.TEST_OUT!, text + "\\n");
await startServer({
  config,
  authenticate,
  ports,
  setUp: async (vard) => {
    await vard.system((tx) => {
      if (tx.User.count() === 0) tx.User.create({ name: "ada", email: "ada@example.com" });
    });
  },
  background: (vard) => vard.schedule([{ command: "note.tidy", everyMinutes: 1440 }]).stop,
  // Outside the service first, and then a command that stores what came of it.
  onEvent: async (event, vard) => {
    say("sends " + event.seq);
    await vard.ports.Outside.wait({ ms: config.PAUSE });
    await vard.run("note.sent", { seq: event.seq }, { key: "Noted:" + event.seq });
    say("sent " + event.seq);
  },
});
`;

/** The shelf with a command that runs at a time, and one that stores what came of an event. */
const doc = () =>
  shelf((parts) => {
    const Note = parts.entities.find((e: any) => e.name === "Note");
    const own = {
      access: allow.authenticated(),
      clients: [],
      writes: [write.create(Note, "text")],
    };
    parts.commands.push(
      command("note.tidy", { ...own, uses_ports: parts.ports }),
      command("note.sent", { ...own, input: { seq: f.int() } }),
    );
  });

let a: TestApp;
before(() => {
  const handler = (type: string, body: string) =>
    `import type { ${type} } from "../../../gen/types.ts";\nexport const handler: ${type} = async (ctx) => {\n${body}\n};\n`;
  a = makeApp(doc());
  a.write("src/main.ts", MAIN);
  a.write(
    "src/handlers/note/tidy.ts",
    handler(
      "NoteTidyHandler",
      '  ctx.tx.Note.create({ text: "tidied" });\n  await ctx.ports.Outside.wait({ ms: Number(process.env.TEST_JOB ?? 0) });',
    ),
  );
  a.write(
    "src/handlers/note/sent.ts",
    handler("NoteSentHandler", '  ctx.tx.Note.create({ text: "sent " + ctx.input.seq });'),
  );
  assert.equal(a.ops("create").code, 0);
});
after(() => a.close());

const out = () => a.path("run/out.txt");
const said = () => (existsSync(out()) ? readFileSync(out(), "utf8").trim().split("\n") : []);
const open = <T>(work: (db: DatabaseSync) => T): T => {
  const db = new DatabaseSync(a.database, { timeout: 5000 });
  try {
    return work(db);
  } finally {
    db.close();
  }
};
const texts = () =>
  open((db) =>
    db
      .prepare(`SELECT "text" FROM "Note" ORDER BY "text"`)
      .all()
      .map((row) => String(row.text)),
  );
const tidied = () => texts().filter((text) => text === "tidied").length;
const undelivered = () =>
  open((db) =>
    db
      .prepare(`SELECT "seq" FROM "_vard_events" WHERE "delivered_at" IS NULL ORDER BY "seq"`)
      .all()
      .map((row) => Number(row.seq)),
  );
/** As if the job was last done two days ago. */
const due = () =>
  open((db) => {
    const at = new Date(Date.now() - 2 * 24 * 3_600_000).toISOString();
    assert.equal(db.prepare(`UPDATE "_vard_schedule" SET "slot" = ?`).run(at).changes, 1);
  });
const until = async (what: string, holds: () => boolean) => {
  for (const end = Date.now() + 15_000; !holds(); await wait(20)) {
    if (Date.now() > end) assert.fail(`${what} did not happen:\n${said().join("\n")}`);
  }
};
const start = (env: Record<string, string> = {}) =>
  a.start({ ...a.production, TEST_OUT: out(), ...env });
const create = async (server: Running, text: string) => {
  const reply = await server.ask("POST", "/api/commands/note.create", {
    body: { text },
    as: "ada",
  });
  assert.equal(reply.status, 200, reply.text);
};
const errors = (server: Running) => server.entries().filter((entry) => entry.level === "error");

test("a job that runs when the server stops is finished, and is not done again at the next start", async () => {
  // A new job starts at its next time, and not at once.
  const first = await start();
  await until("the job is known", () =>
    open((db) => db.prepare(`SELECT 1 FROM "_vard_schedule"`).get() !== undefined),
  );
  await wait(200);
  assert.equal(await first.stop(), 0);
  assert.equal(tidied(), 0);

  due();
  const server = await start({ TEST_JOB: "800" });
  // It has begun, and its time is not taken before it is done.
  await wait(300);
  assert.equal(tidied(), 0);
  assert.equal(await server.stop(), 0);
  assert.equal(tidied(), 1);
  assert.deepEqual(errors(server), []);

  const next = await start();
  await wait(400);
  assert.equal(await next.stop(), 0);
  assert.equal(tidied(), 1);
});

test("an event on its way when the server stops is sent once, and the one after it at the next start", async () => {
  const server = await start({ PAUSE: "600" });
  await create(server, "one");
  await create(server, "two");
  await until("the first event", () => said().some((line) => line.startsWith("sends")));
  const [seq] = undelivered();
  assert.equal(await server.stop(), 0);
  // What ran was finished, with the command that stores it. The next was not begun.
  assert.deepEqual(said(), [`sends ${seq}`, `sent ${seq}`]);
  assert.deepEqual(undelivered(), [seq! + 1]);
  assert.ok(texts().includes(`sent ${seq}`));
  assert.deepEqual(errors(server), []);

  const next = await start();
  await until("the second event", () => undelivered().length === 0);
  assert.equal(await next.stop(), 0);
  assert.deepEqual(said().slice(2), [`sends ${seq! + 1}`, `sent ${seq! + 1}`]);
  assert.equal(texts().filter((text) => text.startsWith("sent ")).length, 2);
});

test("a server that is killed has lost nothing, and what was stored is not stored twice", async () => {
  const from = said().length;
  const server = await start({ PAUSE: "500" });
  await create(server, "three");
  await until("the event", () => said().length > from);
  server.process.kill("SIGKILL");
  await server.ended;
  const [seq] = undelivered();
  const next = await start();
  await until("the event again", () => undelivered().length === 0);
  assert.equal(await next.stop(), 0);
  // It is given again, since nobody knows how far it came. Its key is the same.
  assert.deepEqual(said().slice(from), [`sends ${seq}`, `sends ${seq}`, `sent ${seq}`]);
  assert.equal(texts().filter((text) => text === `sent ${seq}`).length, 1);
});

/** Puts the newest backup back. */
function restore(backup: string, ...more: string[]) {
  const done = a.ops("restore", backup, "--confirm", "shelf", ...more);
  assert.equal(done.code, 0, done.err);
  return done.out;
}

test("after a restore the jobs that were missed and the events that waited are done once, or not at all", async () => {
  const waits = await start({ PAUSE: "60000" });
  await create(waits, "four");
  await until("the event", () => undelivered().length === 1);
  const folder = a.path("run/backup");
  mkdirSync(folder);
  waits.process.kill("SIGKILL");
  await waits.ended;
  due();
  assert.equal(a.ops("backup", "--to", folder).code, 0);
  const backup = join(folder, readdirSync(folder).find((name) => name.endsWith(".db"))!);
  const [old] = undelivered();
  const jobs = tidied();

  // What people did after the backup: another event, with the number after this one.
  const later = await start();
  await until("the events", () => undelivered().length === 0);
  await create(later, "lost");
  await until("the new event", () => said().at(-1) === `sent ${old! + 1}`);
  await later.stop();
  assert.equal(tidied(), jobs + 1);

  // Left alone: nothing of it is done now.
  const skipped = restore(backup, "--skip-events");
  assert.match(skipped, /1 event waited when the backup was made\. They will not be sent\./);
  assert.match(skipped, /is not done now: each job runs at its next time\./);
  let from = said().length;
  let server = await start();
  await wait(500);
  assert.deepEqual(said().slice(from), []);
  assert.equal(tidied(), jobs);
  // An event from now on has a number that no event before the restore had: what it was sent to
  // would take it for one that it has done.
  await create(server, "five");
  await until("the event", () => said().at(-1)!.startsWith("sent") && said().length > from);
  const number = Number(said().at(-1)!.slice(5));
  assert.ok(number > old! + 1, `${number}`);
  await server.stop();

  // As it is in production: both are done, and each once.
  const done = restore(backup);
  assert.match(done, /is done once when the server starts/);
  from = said().length;
  server = await start();
  await until("both", () => undelivered().length === 0 && tidied() === jobs + 1);
  await create(server, "six");
  await until("the new one", () => said().length === from + 4);
  await server.stop();
  assert.deepEqual(said().slice(from, from + 2), [`sends ${old}`, `sent ${old}`]);
  const again = await start();
  await wait(400);
  await again.stop();
  assert.equal(tidied(), jobs + 1);
  assert.equal(said().length, from + 4);
});

test("the trial starts neither jobs nor events, and refuses what only the app itself runs", () => {
  const from = said().length;
  const { code, out: told, err } = a.ops("trial");
  assert.equal(code, 0, told + err);
  assert.match(told, /refused \d+ operations without sign-in, backup restored, stopped/);
  assert.equal(said().length, from);
});
