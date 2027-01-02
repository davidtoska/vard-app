// Several processes on one database: each waits for the other, and no work is done twice. Here they
// are two applications with a connection each. SQLite does not see the difference, and a wait that
// stopped the whole process would never end.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { AppOptions } from "../runtime/app.ts";
import { openDatabase } from "./conformance/planner/gen/app.ts";
import { depot, start } from "./depot.ts";

const EXPIRE = "booking.expire";
const doc = structuredClone(depot);
doc.commands["booking.probe"].idempotency = "optional";
doc.commands["booking.probe"].input = { room: { type: "string" } };
doc.commands["booking.probe"].writes = { Booking: { create: ["room", "starts_at"] } };
doc.commands[EXPIRE].idempotency = "required";
doc.choice_sets = {
  color: { label: "Color", clients: ["web"], managed_by_roles: ["member"], options: [] },
};

/** Two applications on one file, opened the way a generated app does it. */
function two(t: TestContext, options: Partial<AppOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "vard-app-"));
  const open = () => openDatabase(join(dir, "a.db"));
  const apps = [open(), open()].map((db) => start({ doc, db, ...options }));
  const other = new DatabaseSync(join(dir, "a.db"));
  t.after(() => {
    for (const { db } of apps) db.close();
    other.close();
    rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 });
  });
  const [a, b] = apps as [(typeof apps)[0], (typeof apps)[0]];
  /** Does the work while another process is writing, and says whether it waited for it. */
  async function whileLocked<T>(work: () => Promise<T>) {
    other.exec("BEGIN IMMEDIATE");
    let done = false;
    const result = work().finally(() => {
      done = true;
    });
    result.catch(() => {});
    await sleep(60);
    const waited = !done;
    other.exec("COMMIT");
    return { waited, result: await result };
  }
  const count = (table: string) =>
    Number(other.prepare(`SELECT COUNT(*) AS "n" FROM "${table}"`).get()!.n);
  return { a, b, whileLocked, count };
}

for (const ms of [0, 2]) {
  test(`commands in two processes wait for each other, with handlers of ${ms} ms`, async (t) => {
    const handler = async ({ tx, now, input }: any) => {
      tx.Booking.create({ room: input.room, starts_at: now });
      if (ms) await sleep(ms);
    };
    const s = two(t, { handlers: { "booking.probe": handler } });
    const statuses = await Promise.all(
      [s.a, s.b].flatMap(({ post }) =>
        Array.from({ length: 30 }, async () => {
          return (await post("/commands/booking.probe", { room: "r" })).status;
        }),
      ),
    );
    assert.deepEqual([...new Set(statuses)], [200]);
    assert.equal(s.count("Booking"), 60);
    assert.deepEqual([...s.a.logged, ...s.b.logged], []);
  });
}

test("everything that writes waits for another process, and the rest of this one goes on", async (t) => {
  let delivered = 0;
  const s = two(t, {
    onEvent: () => void delivered++,
    handlers: {
      "document.send": ({ emit, target }) => emit("DocumentSending", { document_id: target.id }),
    },
  });
  const pdf = new TextEncoder().encode("a;b");
  const file = { "content-type": "text/csv", "vard-filename": "a.csv" };
  const work: Record<string, () => Promise<{ status: number; json: any }>> = {
    command: () => s.a.post("/commands/booking.probe", { room: "r" }),
    upload: () => s.a.post("/files/document.add/content", pdf, file),
    option: () => s.a.post("/options/color/create", { key: "red", label: "Red" }),
  };
  for (const [name, run] of Object.entries(work)) {
    const { waited, result } = await s.whileLocked(run);
    assert.deepEqual([name, waited, result.status < 300], [name, true, true]);
  }
  const id = (await s.a.post("/options/color")).json.items[0].id;
  const changed = await s.whileLocked(() =>
    s.a.post("/options/color/update", { id, label: "Crimson" }),
  );
  assert.deepEqual([changed.waited, changed.result.json.data.label], [true, "Crimson"]);
  const made = await s.whileLocked(() => s.a.app.system((tx) => tx.Document.create({ name: "L" })));
  assert.equal(made.waited, true);

  // An event that was given is marked when there is room for it, and is not given again.
  const waiting = () =>
    s.a.app.runtime.get(`SELECT COUNT(*) AS "n" FROM "_vard_events" WHERE "delivered_at" IS NULL`)!
      .n;
  s.a.app.runtime.run(
    `INSERT INTO "_vard_events" ("name", "payload", "created_at") VALUES ('DocumentSending', '{}', '')`,
  );
  await s.whileLocked(async () => s.a.app.runtime.deliverEvents());
  for (let i = 0; i < 100 && waiting(); i++) await sleep(5);
  assert.deepEqual([waiting(), delivered], [0, 1]);
  assert.deepEqual(s.a.logged, []);
});

test("a lock of another process that lasts is known, and so is that it is gone", async (t) => {
  const s = two(t, {});
  const locked = () => s.a.app.runtime.lockedFor();
  assert.equal(locked(), 0);
  let met = 0;
  await s.whileLocked(async () => {
    const waiting = s.a.post("/commands/booking.probe", { room: "r" });
    await sleep(40);
    met = locked();
    return waiting;
  });
  assert.ok(met >= 20, `${met}`);
  assert.equal(locked(), 0);
  // Long after, another lock is another one: the time between is not a part of it.
  await s.whileLocked(async () => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 });
    await assert.rejects(s.a.app.runtime.transaction("write", () => {}, 0));
    assert.equal(locked(), 0);
    t.mock.timers.tick(6000);
    assert.equal(locked(), 6000);
    t.mock.timers.reset();
  });
});

test("the same key in two processes runs the command once, and both get its answer", async (t) => {
  let ran = 0;
  const handler = async ({ tx, now, input }: any) => {
    ran++;
    tx.Booking.create({ room: input.room, starts_at: now });
    await sleep(60);
  };
  const s = two(t, { handlers: { "booking.probe": handler } });
  const send = ({ app }: typeof s.a, room: string) =>
    app.call({
      method: "POST",
      path: "/commands/booking.probe",
      headers: { "content-type": "application/json", "idempotency-key": "k" },
      body: Buffer.from(JSON.stringify({ room })),
    });
  const first = send(s.a, "r");
  while (!ran) await sleep(1);
  const [one, same, different] = await Promise.all([first, send(s.b, "r"), send(s.b, "x")]);
  assert.deepEqual([one.status, one.headers["Idempotent-Replayed"]], [200, undefined]);
  assert.deepEqual([same.status, same.headers["Idempotent-Replayed"]], [200, "true"]);
  assert.deepEqual(same.json, one.json);
  assert.deepEqual([different.status, (different.json as any).code], [422, "IdempotencyKeyReused"]);
  assert.deepEqual([ran, s.count("Booking")], [1, 1]);
  assert.deepEqual([...s.a.logged, ...s.b.logged], []);
});

test("a job whose command requires a key is done by one process, and only that one says so", async (t) => {
  let at = "2027-03-01T10:00:00.000Z";
  let ran = 0;
  const s = two(t, {
    now: () => at,
    handlers: {
      [EXPIRE]: async () => {
        await sleep(30);
        return { gone: ++ran };
      },
    },
  });
  // The second has another input, as when one of them is of a newer version.
  const jobs = [s.a, s.b].map(({ app }, i) =>
    app.schedule([{ command: EXPIRE, everyMinutes: 1, input: { room: `${i}` } }]),
  );
  for (const job of jobs) await job.runDue();
  at = "2027-03-01T10:01:00.000Z";
  const did: string[][] = [];
  for (let i = 0; i < 3; i++) did.push(...(await Promise.all(jobs.map((job) => job.runDue()))));
  for (const job of jobs) job.stop();
  assert.deepEqual([ran, did.flat()], [1, [EXPIRE]]);
  assert.deepEqual([...s.a.logged, ...s.b.logged], []);
});

test("a database that an app opens waits for a lock, also outside the runtime", (t) => {
  const s = two(t);
  assert.ok(Number(s.a.db.prepare("PRAGMA busy_timeout").get()!.timeout) >= 5000);
});
