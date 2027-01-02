// Commands that the application runs itself, files and ports, together with the rules of the
// queue: one thing at a time, no call back into the service, and a time limit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { StoredEvent } from "../runtime/runtime.ts";
import { start } from "./depot.ts";

const INSIDE = /The service was called from inside a handler/;
const CSV = { filename: "a.csv", content_type: "text/csv", content: "a;b" };
/** Fails when the answer does not come, where the test would otherwise never end. */
const soon = <T>(work: Promise<T>, ms = 2000): Promise<T> =>
  Promise.race([
    work,
    sleep(ms, undefined, { ref: false }).then(() => assert.fail(`No answer within ${ms} ms.`)),
  ]);
const until = async (holds: () => unknown) => {
  for (let i = 0; i < 1000 && !holds(); i++) await sleep(2);
  assert.ok(holds(), "it did not happen in time");
};
const count = (s: ReturnType<typeof start>, table: string) =>
  Number(s.db.prepare(`SELECT COUNT(*) AS "n" FROM "${table}"`).get()!.n);

test("run, system and schedule are refused at once inside a handler, and in a port", async () => {
  const tried: string[] = [];
  const attempt = async (name: string, work: () => unknown) => {
    await assert.rejects(async () => work(), INSIDE, name);
    tried.push(name);
  };
  const all = async () => {
    await attempt("run", () => s.app.run("booking.expire", {}));
    await attempt("system", () => s.app.system(() => {}));
    await attempt("schedule", () =>
      s.app.schedule([{ command: "booking.expire", everyMinutes: 1 }]),
    );
  };
  const s = start({
    ports: { Mail: { ping: all, send: () => ({ reference: "r" }) } },
    handlers: {
      "booking.probe": all,
      "document.mail": ({ ports }) => ports.Mail.ping({}),
      "booking.expire": async ({ tx, now, input }) => {
        if (input.room === "nested") await all();
        tx.Booking.create({ room: input.room, starts_at: now });
        return { gone: 0 };
      },
    },
  });
  const { id } = await s.app.system((tx) => tx.Document.create({ name: "Letter" }));
  assert.equal((await soon(s.post("/commands/booking.probe"))).status, 200);
  assert.equal((await soon(s.post("/commands/document.mail", { document_id: id }))).status, 200);
  // A command that the application runs is a handler as any other.
  await soon(s.app.run("booking.expire", { room: "nested" }));
  assert.deepEqual(tried, Array(3).fill(["run", "system", "schedule"]).flat());
  // No schedule was started on the way, and all of it works when no handler is running.
  await soon(s.app.run("booking.expire", { room: "after" }));
  assert.equal(count(s, "Booking"), 2);
  assert.deepEqual(s.logged, []);
});

test("a job whose handler asks for the jobs that are due does not wait for itself", async () => {
  let at = "2027-03-01T09:00:00.000Z";
  const seen: string[] = [];
  const s = start({
    now: () => at,
    handlers: {
      "booking.expire": async () => {
        await schedule.runDue().catch((err: Error) => seen.push(err.message));
        return { gone: 0 };
      },
    },
  });
  const schedule = s.app.schedule([{ command: "booking.expire", everyMinutes: 15 }]);
  try {
    await schedule.runDue();
    at = "2027-03-01T09:15:00.000Z";
    assert.deepEqual(await soon(schedule.runDue()), ["booking.expire"]);
    assert.match(seen.join(), INSIDE);
    assert.equal(seen.length, 1);
  } finally {
    schedule.stop();
  }
});

test("the time limit ends a command that the application runs, and nothing of it is stored", async () => {
  let forever = true;
  const late: Promise<unknown>[] = [];
  const s = start({
    handlerTimeoutMs: 40,
    handlers: {
      "booking.expire": async ({ tx, now, input }) => {
        tx.Booking.create({ room: input.room, starts_at: now });
        if (forever) {
          const rest = sleep(80).then(() => tx.Booking.create({ room: "late", starts_at: now }));
          late.push(rest.catch((err: Error) => err.message));
          await rest;
        }
        return { gone: 1 };
      },
    },
  });
  await assert.rejects(soon(s.app.run("booking.expire", {})), /did not finish within 40 ms/);
  assert.equal(count(s, "Booking"), 0);
  // The queue goes on, also while the work that was left behind has not ended.
  forever = false;
  assert.deepEqual(await soon(s.app.run("booking.expire", {})), { gone: 1 });
  assert.match(
    String(await late[0]),
    /booking\.expire has ended, so tx\.Booking\.create did nothing/,
  );
  assert.equal(count(s, "Booking"), 1);
});

test("a job that is ended by the time limit keeps its time, and is done when it is tried again", async () => {
  let at = "2027-03-01T09:00:00.000Z";
  let hangs = true;
  const s = start({
    handlerTimeoutMs: 40,
    now: () => at,
    handlers: {
      "booking.expire": async ({ tx, now, input }) => {
        tx.Booking.create({ room: input.room, starts_at: now });
        if (hangs) await new Promise(() => {});
        return { gone: 1 };
      },
    },
  });
  const schedule = s.app.schedule([{ command: "booking.expire", everyMinutes: 15 }]);
  try {
    await schedule.runDue();
    at = "2027-03-01T09:15:00.000Z";
    assert.deepEqual(await soon(schedule.runDue()), []);
    assert.match(
      s.logged.join(),
      /^scheduled_run_failed: booking\.expire did not finish within 40 ms/,
    );
    assert.equal(count(s, "Booking"), 0);
    hangs = false;
    at = "2027-03-01T09:16:30.000Z";
    assert.deepEqual(await soon(schedule.runDue()), ["booking.expire"]);
    assert.equal(count(s, "Booking"), 1);
  } finally {
    schedule.stop();
  }
});

test("an event that is emitted while another is delivered comes next, and both run a command", async () => {
  const order: string[] = [];
  let first = true;
  const s = start({
    handlers: {
      "document.send": ({ emit, target }) => emit("DocumentSending", { document_id: target.id }),
      "document.sent": ({ tx, target, input }) => {
        tx.Document.update(target.id, { reference: input.reference });
      },
    },
    onEvent: async (event: StoredEvent) => {
      const { document_id } = event.payload;
      order.push(`start ${event.seq}`);
      if (first) {
        first = false;
        // Another command emits while this one is delivered.
        const again = await s.post("/commands/document.send", { document_id });
        assert.equal(again.status, 200);
      }
      const key = `DocumentSending:${event.seq}`;
      await s.app.run("document.sent", { document_id, reference: `m-${event.seq}` }, { key });
      order.push(`end ${event.seq}`);
    },
  });
  const { id } = await s.app.system((tx) => tx.Document.create({ name: "Letter" }));
  assert.equal((await s.post("/commands/document.send", { document_id: id })).status, 200);
  await until(() => order.length === 4);
  assert.deepEqual(order, ["start 1", "end 1", "start 2", "end 2"]);
  const reference = await s.app.system((tx) => tx.Document.get(id).reference);
  assert.equal(reference, "m-2");
  await until(
    () => !s.db.prepare(`SELECT 1 FROM "_vard_events" WHERE "delivered_at" IS NULL`).get(),
  );
  assert.deepEqual(s.logged, []);
});

test("a file made by a command that times out is not left behind, nor one made after it", async () => {
  let late: Promise<unknown> | undefined;
  const s = start({
    handlerTimeoutMs: 40,
    handlers: {
      "document.export": async ({ files, tx, input }) => {
        const content = files.create(CSV);
        tx.Document.create({ name: input.name, content });
        late = sleep(80).then(() => {
          assert.throws(() => files.read(content), /has ended, so files\.read did nothing/);
          return files.create(CSV);
        });
        // Taken here, since the command is no longer there to hear of it.
        await late.catch(() => {});
        return { document_id: content };
      },
    },
  });
  const reply = await soon(s.post("/commands/document.export", { name: "Letter" }));
  assert.equal(reply.status, 500);
  assert.equal(count(s, "_vard_files"), 0);
  assert.equal(count(s, "Document"), 0);
  // The one that ended goes on, and stores nothing.
  await assert.rejects(late!, /document\.export has ended, so files\.create did nothing/);
  assert.equal(count(s, "_vard_files"), 0);
  assert.match(s.logged.join("\n"), /late_use: document\.export has ended/);
});

test("the files that system hands out end with it", async () => {
  const s = start();
  const files = await s.app.system((_tx, given) => given);
  assert.throws(() => files.create(CSV), /The application has ended, so files\.create did nothing/);
  assert.equal(count(s, "_vard_files"), 0);
});

test("the time limit names the port that did not answer, and keeps the file it was given", async () => {
  const s = start({
    handlerTimeoutMs: 40,
    ports: { Mail: { ping: () => ({}), send: () => new Promise(() => {}) } },
    handlers: {
      "document.mail": ({ ports, target }) =>
        ports.Mail.send({ to: "a@example.com", file: target.content.id }),
    },
  });
  const { id } = await s.app.system((tx, files) =>
    tx.Document.create({ name: "Letter", content: files.create(CSV) }),
  );
  const reply = await soon(s.post("/commands/document.mail", { document_id: id }));
  assert.equal(reply.status, 500);
  assert.match(s.logged.join(), /waiting for the port Mail\.send/);
  // The file was stored before the command, so it is still there.
  assert.equal(count(s, "_vard_files"), 1);
});

test("who is calling is not read from what a running command has not saved", async () => {
  const s = start({
    handlers: {
      "booking.probe": async () => {
        // As a command does that deletes the caller, and is then stopped.
        s.app.runtime.run(`DELETE FROM "User"`);
        await sleep(30);
        throw new Error("stopped");
      },
    },
  });
  const running = s.post("/commands/booking.probe");
  while (!s.db.isTransaction) await sleep(1);
  assert.equal((await soon(s.post("/caller"))).status, 200);
  assert.equal((await running).status, 500);
});
