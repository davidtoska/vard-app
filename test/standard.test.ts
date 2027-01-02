// What vard/1 asks for, and its HTTP tests do not reach: several processes that start at once, a
// database from an earlier version, a time zone nobody knows, and that what a caller is told
// beforehand is never wrong about what would be refused.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadApp } from "vard-format/conformance/runner.js";
import { createApp } from "../runtime/app.ts";
import { lowerCase } from "../runtime/util.ts";
import { createClient } from "./conformance/planner/gen/client.ts";
import { handlers as plannerHandlers } from "./conformance/planner/gen/handlers.ts";
import { createTestApp, failed, ok } from "./conformance/planner/gen/testing.ts";

type Doc = Record<string, any>;
const documentOf = (app: string) =>
  fileURLToPath(new URL(`conformance/${app}/vard.json`, import.meta.url));
const planner = (): Doc => JSON.parse(readFileSync(documentOf("planner"), "utf8"));
const suite = loadApp("planner", "suite") as Doc;
const NAMES: Record<string, string> = suite.names;
const named = (value: unknown) =>
  JSON.parse(JSON.stringify(value).replace(/\{\{(\w+)\}\}/g, (_, name) => NAMES[name]!));
const [ada, kari, ola] = ["ada", "kari", "ola"].map((name) => named(suite.actors[name]));

function start(doc: Doc, db = new DatabaseSync(":memory:"), logged: any[] = []) {
  const app = createApp({
    doc,
    db,
    handlers: plannerHandlers as never,
    conformance: true,
    authenticate: () => null,
    log: (entry) => void logged.push(entry),
  });
  let keys = 0;
  const post = async (path: string, body: unknown, actor: unknown = ada, key = `k${keys++}`) => {
    const reply = await app.call({
      method: "POST",
      path,
      headers: {
        "content-type": "application/json",
        "idempotency-key": key,
        ...(actor ? { "vard-conformance-actor": JSON.stringify(actor) } : {}),
      },
      body: Buffer.from(JSON.stringify(body)),
    });
    return { status: reply.status, headers: reply.headers, json: reply.json as any };
  };
  const seed = (change: (seed: any) => void = () => {}) => {
    const rows = named(suite.seed);
    change(rows);
    return post("/_conformance/reset", rows, null);
  };
  return { app, db, post, seed };
}

const optionsOf = (db: DatabaseSync) =>
  (
    db
      .prepare(
        `SELECT "key", "label", "sort_order", "active" FROM "_vard_options" ORDER BY "sort_order"`,
      )
      .all() as Record<string, unknown>[]
  ).map((row) => Object.values(row).join(" "));

// --- Starting ------------------------------------------------------------------------------------

test("the options a choice set starts with are added once, and are never changed after", () => {
  const db = new DatabaseSync(":memory:");
  start(planner(), db);
  assert.deepEqual(optionsOf(db), [
    "road Road 0 1",
    "water Water 1 1",
    "rail Rail 2 1",
    "air Air 3 1",
  ]);
  db.exec(`UPDATE "_vard_options" SET "label" = 'Street' WHERE "key" = 'road';
    UPDATE "_vard_options" SET "active" = 0 WHERE "key" = 'water';`);
  const ids = () => db.prepare(`SELECT "id" FROM "_vard_options" ORDER BY "key"`).all();
  const before = ids();
  start(planner(), db);
  assert.deepEqual(optionsOf(db), [
    "road Street 0 1",
    "water Water 1 0",
    "rail Rail 2 1",
    "air Air 3 1",
  ]);
  assert.deepEqual(ids(), before);
  // One that is new in the document is added, and one that is gone from it stays.
  const doc = planner();
  doc.choice_sets.category.options = [{ key: "sea", label: "Sea" }];
  start(doc, db);
  assert.equal(optionsOf(db).length, 5);
  assert.ok(optionsOf(db).includes("sea Sea 0 1"));
});

test("several processes that start at once give one option for each key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vard-start-"));
  try {
    const file = join(dir, "app.sqlite");
    const child = fileURLToPath(new URL("start-child.ts", import.meta.url));
    const at = String(Date.now() + 1500);
    const ends = Array.from({ length: 5 }, () => {
      const args = [
        "--disable-warning=ExperimentalWarning",
        child,
        file,
        documentOf("planner"),
        at,
      ];
      const run = spawn(process.execPath, args, { stdio: ["ignore", "ignore", "pipe"] });
      let said = "";
      run.stderr.on("data", (text) => {
        said += text;
      });
      return new Promise((done) => run.on("close", (code) => done(code === 0 ? "ok" : said)));
    });
    assert.deepEqual(
      await Promise.all(ends),
      ends.map(() => "ok"),
    );
    const db = new DatabaseSync(file);
    assert.deepEqual(optionsOf(db), [
      "road Road 0 1",
      "water Water 1 1",
      "rail Rail 2 1",
      "air Air 3 1",
    ]);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a service with a time zone that is not known does not start", () => {
  const doc = planner();
  doc.service.time_zone = "Europe/Atlantis";
  const db = new DatabaseSync(":memory:");
  assert.throws(() => start(doc, db), /does not know the time zone "Europe\/Atlantis"/);
  // Nothing was made, so the next start begins with an empty database.
  assert.deepEqual(db.prepare(`SELECT "name" FROM "sqlite_master"`).all(), []);
});

// --- A database that is there --------------------------------------------------------------------

/** The tables of the runtime as vard-app 0.1.2 made them. */
const OLD_TABLES = `CREATE TABLE "_vard_options" ("id" TEXT PRIMARY KEY, "set_name" TEXT NOT NULL,
  "key" TEXT NOT NULL, "label" TEXT NOT NULL, "color" TEXT, "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1, UNIQUE ("set_name", "key")) STRICT;
CREATE TABLE "_vard_files" ("id" TEXT PRIMARY KEY, "content" BLOB NOT NULL, "filename" TEXT NOT NULL,
  "content_type" TEXT NOT NULL, "size" INTEGER NOT NULL, "owner_id" TEXT, "command" TEXT,
  "input" TEXT, "attached" INTEGER NOT NULL DEFAULT 0, "created_at" TEXT NOT NULL) STRICT;
CREATE TABLE "_vard_events" ("seq" INTEGER PRIMARY KEY AUTOINCREMENT, "name" TEXT NOT NULL,
  "payload" TEXT NOT NULL, "created_at" TEXT NOT NULL, "delivered_at" TEXT) STRICT;
CREATE TABLE "_vard_replies" ("slot" TEXT PRIMARY KEY, "hash" TEXT NOT NULL, "reply" TEXT NOT NULL,
  "created_at" TEXT NOT NULL) STRICT;`;
const AT = "2026-01-01T00:00:00.000Z";

test("a database from before this version moves to it by itself, with its rows", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(OLD_TABLES);
  db.exec(`INSERT INTO "_vard_options" ("id", "set_name", "key", "label") VALUES ('${NAMES.road}', 'category', 'road', 'Old road');
    INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "owner_id", "command", "input", "created_at")
      VALUES ('${NAMES.missing}', x'41', 'a.txt', 'text/plain', 1, '${kari.id}', 'task.attach', 'attachment', '${AT}');`);
  const { post } = start(planner(), db);
  const files = db.prepare(`SELECT "filename", "client" FROM "_vard_files"`).all();
  assert.deepEqual(
    files.map((row) => ({ ...row })),
    [{ filename: "a.txt", client: null }],
  );
  assert.deepEqual(optionsOf(db), [
    "road Old road 0 1",
    "water Water 1 1",
    "rail Rail 2 1",
    "air Air 3 1",
  ]);
  assert.equal((await post("/_conformance/now", { now: AT }, null)).status, 204);

  // A start with nothing to do writes nothing, so it also works while another process is writing.
  const changes = db.prepare("SELECT total_changes() AS n").get()!.n;
  start(planner(), db);
  assert.equal(db.prepare("SELECT total_changes() AS n").get()!.n, changes);
});

test("a database that cannot be moved without losing something is left as it is, and it is said", async () => {
  // The runtime's own table lacks a column that every row must have a value in.
  const db = new DatabaseSync(":memory:");
  db.exec(OLD_TABLES.replace(`"hash" TEXT NOT NULL, `, ""));
  const tables = () => db.prepare(`SELECT "sql" FROM "sqlite_master" ORDER BY "name"`).all();
  const before = tables();
  assert.throws(
    () => start(planner(), db),
    /These columns are missing.*_vard_replies\.hash.*Nothing was changed/s,
  );
  assert.deepEqual(tables(), before);

  // A field with one value has become a list, and the other way around. Both are a TEXT column, and
  // what the values become is for a migration to say.
  for (const array of [true, false]) {
    const [old, next] = [planner(), planner()];
    for (const [doc, is] of [
      [old, !array],
      [next, array],
    ] as const) {
      if (is) Object.assign(doc.entities.Task.fields.title, { array: true });
      doc.views = {};
      doc.commands = {};
    }
    const own = new DatabaseSync(":memory:");
    const { seed } = start(old, own);
    const filled = await seed((rows) => {
      if (!array) for (const row of rows.rows.Task) row.title = [row.title];
    });
    assert.equal(filled.status, 204, JSON.stringify(filled.json));
    const says = array
      ? "one value in the database, and a list"
      : "a list in the database, and one value";
    assert.throws(
      () => start(next, own),
      new RegExp(`Task\\.title is ${says} in the service\\. \\d+ rows have a value in it`),
    );
  }
});

test("a value that is gone from its enum stops the start, also inside a list", async () => {
  const doc = planner();
  doc.entities.Task.fields.stages = { type: "TaskStatus", array: true };
  const db = new DatabaseSync(":memory:");
  const { seed } = start(doc, db);
  await seed((s) => {
    s.rows.Task[0].stages = ["open", "done", "open"];
  });
  start(doc, db);
  doc.types.TaskStatus.values = ["doing", "done"];
  assert.throws(
    () => start(doc, db),
    (err: Error) =>
      /Task\.status is "open" in \d+ row/.test(err.message) &&
      /Task\.stages is "open" in 1 row/.test(err.message),
  );
});

// --- What the caller can use ---------------------------------------------------------------------

test("a check is false only for what the command would refuse", async () => {
  const { post, seed } = start(planner());
  // The same numbers each time, so that a mistake can be found again.
  let state = 7;
  const pick = <T>(list: T[]): T => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return list[Math.floor((state / 2147483648) * list.length)]!;
  };
  const doc = planner();
  const rows = named(suite.seed).rows;
  const ids = (entity: string) => [...rows[entity].map((row: any) => row.id), NAMES.missing];
  const values: Record<string, unknown[]> = {
    task_id: ids("Task"),
    project_id: ids("Project"),
    owner_id: ids("User"),
    due_on: [null, "2026-06-14", "2026-06-20"],
    starts_on: ["2026-06-14", "2026-06-16"],
    title: ["x", ""],
    name: ["North", "New"],
    code: ["N1", "N9"],
    text: ["hello", 1],
    tags: [[], ["a"]],
    expected_version: [1, 2],
  };
  let [no, yes] = [0, 0];
  for (let i = 0; i < 600; i++) {
    const name = pick(Object.keys(doc.commands));
    const command = doc.commands[name];
    const fields = [
      ...Object.keys(command.input),
      ...(command.target?.check_version ? ["expected_version"] : []),
    ];
    const input = Object.fromEntries(
      fields.flatMap((f) => (values[f] && pick([1, 1, 1, 0]) ? [[f, pick(values[f]!)]] : [])),
    );
    const actor = pick([ada, kari, ola]);
    await seed();
    const reply = await post("/caller", { checks: [{ command: name, input }] }, actor);
    const [can] = reply.json.checks;
    const ran = await post(`/commands/${name}`, input, actor);
    if (can) yes++;
    else no++;
    if (!can) assert.ok(ran.status >= 400, `${name} ${JSON.stringify(input)} ran for ${actor.id}`);
    // With everything sent, access and the errors with a condition have no surprise left.
    const complete = fields.every((f) => Object.hasOwn(input, f) || command.input[f]?.optional);
    if (can && complete && !command.target?.allow_hidden) {
      assert.notEqual(ran.json?.code, "Forbidden", `${name} ${JSON.stringify(input)}`);
      if (ran.json?.code !== "NotForMembers") {
        assert.notEqual(command.errors[ran.json?.code]?.when && ran.status, ran.status, name);
      }
    }
  }
  assert.ok(no > 50 && yes > 50, `${no} no and ${yes} yes`);
});

test("a check says nothing of a row that is hidden, and is never stored", async () => {
  const { post, seed } = start(planner());
  await seed((s) => {
    for (const task of s.rows.Task) Object.assign(task, { shared: false, owner_id: ada.id });
  });
  const hidden = NAMES.paint!;
  for (const command of ["task.start", "task.flag", "task.plan", "task.finish"]) {
    const ask = async (task_id: string) =>
      (await post("/caller", { checks: [{ command, input: { task_id } }] }, kari)).json.checks[0];
    assert.equal(await ask(hidden), await ask(NAMES.missing!), command);
  }
  assert.equal((await post("/caller", {})).headers["Cache-Control"], "no-store");
});

// --- What must not leak --------------------------------------------------------------------------

test("a sum that hides a value does not say so by failing, by its order or in a cursor", async () => {
  const doc = planner();
  // A whole number that only the owner and admins may read.
  doc.entities.Task.visibility.open = doc.entities.Task.visibility.open.filter(
    (f: string) => f !== "estimate",
  );
  doc.entities.Task.visibility.fields.estimate = doc.entities.Task.visibility.fields.cost;
  doc.views["task.byStatus"].sort_by.push("total_estimate");
  const { post, seed } = start(doc);
  await seed((s) => {
    for (const task of s.rows.Task) {
      Object.assign(task, { shared: true, level: "normal", owner_id: ola.id });
      Object.assign(task, { estimate: Number.MAX_SAFE_INTEGER, status: "open" });
    }
    s.rows.Task[0].status = "done";
  });
  // To an admin the sum is too large, and that is an error. To someone else it is only not there.
  assert.equal((await post("/views/task.total", {}, ada)).status, 500);
  const all = await post("/views/task.total", {}, kari);
  assert.equal(all.status, 200);
  assert.deepEqual(Object.keys(all.json.items[0]), ["tasks"]);
  const sort_by = [{ field: "total_estimate", dir: "desc" }];
  const page = await post("/views/task.byStatus", { sort_by, limit: 1 }, kari);
  assert.deepEqual(Object.keys(page.json.items[0]), ["status", "tasks"]);
  const cursor = JSON.parse(
    Buffer.from(page.json.page_info.next_cursor, "base64url").toString("utf8"),
  );
  assert.deepEqual(cursor.after, { status: "open", total_estimate: null });
});

test("what breaks a rule on a row names only what the caller sent", async () => {
  const logged: any[] = [];
  const { post, seed } = start(planner(), undefined, logged);
  await seed();
  // `slug` is made by the handler, from the name, and is the same as that of another project.
  const taken = await post("/commands/project.create", { name: "NORTH", code: "N7" });
  assert.equal(taken.json.code, "UniqueConflict");
  assert.equal(JSON.stringify(taken.json).includes("slug"), false);
  assert.equal(taken.json.errors, undefined);
  // The developer is told.
  assert.match(logged.at(-1).reason, /Project\.slug: Is already in use/);
  // Both are taken, and only the one that was sent is named.
  const both = await post("/commands/project.create", { name: "NORTH", code: "N1" });
  assert.deepEqual(both.json.errors, [
    { field: "code", message: "Is already in use.", rule: "unique" },
  ]);
  const stopped = await post("/commands/project.delete", { project_id: NAMES.north });
  assert.equal(stopped.json.code, "ReferenceViolation");
  assert.equal(/task/i.test(JSON.stringify(stopped.json)), false);
});

test("the rule of an error never reaches the browser", () => {
  const meta = readFileSync(new URL("conformance/planner/gen/meta.ts", import.meta.url), "utf8");
  assert.match(meta, /"HasOpenTasks": 409/);
  assert.equal(/"when"|"where"|"permit"|"invariants"/.test(meta), false);
});

// --- The rest ------------------------------------------------------------------------------------

test("a request that is sent again after midnight is still the same one", async () => {
  const { post, seed } = start(planner());
  await seed();
  const create = { project_id: NAMES.north, title: "Night" };
  const send = (body: object) => post("/commands/task.create", body, ada, "night");
  await post("/_conformance/now", { now: "2026-06-15T21:59:00.000Z" }, null);
  const first = await send(create);
  await post("/_conformance/now", { now: "2026-06-15T22:01:00.000Z" }, null);
  const again = await send(create);
  assert.deepEqual([again.status, again.json.data], [200, first.json.data]);
  assert.equal(again.headers["Idempotent-Replayed"], "true");
  // The day that the default was is another request, when it is sent.
  const sent = await send({ ...create, starts_on: "2026-06-15" });
  assert.equal(sent.json.code, "IdempotencyKeyReused");
});

test("lower case is one code point at a time", () => {
  assert.equal(lowerCase("ΟΔΟΣ İZMIR ÆØÅ"), "οδοσ izmir æøå");
});

test("a handler has the day, the options and the values of a list", async () => {
  const seen: unknown[] = [];
  const app = createApp({
    doc: planner(),
    db: new DatabaseSync(":memory:"),
    conformance: true,
    authenticate: () => null,
    log: (entry) => void seen.push(entry),
    handlers: {
      ...plannerHandlers,
      "task.start": ({ tx, today, options }: any) => {
        const road = options.category.byKey("road");
        seen.push(
          today,
          road.label,
          options.category.byKey("none"),
          options.category.get(road.id).key,
        );
        seen.push(tx.Task.find({ tags: { has: "road" } }).map((t: any) => t.title));
        seen.push(tx.Task.find({}, { sort_by: [{ field: "priority", dir: "desc" }] })[0].priority);
        assert.throws(() => tx.Task.find({ tags: ["road"] }), /tags is a list/);
        assert.throws(() => tx.Task.find({}, { sort_by: [{ field: "tags" }] }), /has no order/);
      },
    } as never,
  });
  const post = (path: string, body: unknown, actor?: unknown) =>
    app.call({
      method: "POST",
      path,
      headers: {
        "content-type": "application/json",
        ...(actor ? { "vard-conformance-actor": JSON.stringify(actor) } : {}),
      },
      body: Buffer.from(JSON.stringify(body)),
    });
  await post("/_conformance/reset", { ...named(suite.seed), now: "2026-06-15T22:30:00.000Z" });
  const reply = await post("/commands/task.start", { task_id: NAMES.paint }, kari);
  assert.equal(reply.status, 200, JSON.stringify([reply.json, seen]));
  assert.deepEqual(seen, ["2026-06-16", "Highway", null, "road", ["paint"], "urgent"]);
});

test("a test and a client ask what the caller can use", async () => {
  const t = createTestApp();
  const anna = t.seed("User", { name: "Anna" });
  const project = t.seed("Project", { name: "North", code: "N1", slug: "north" });
  const task = t.seed("Task", { project_id: project.id, title: "paint", owner_id: anna.id });
  assert.deepEqual([task.tags, task.level], [[], "normal"]);
  const actor = { id: anna.id, role: "admin", client: "web" } as const;
  const web = t.as(actor);
  assert.equal(await web.can("project.close", { project_id: project.id }), false);
  const closed = failed(
    await web.command("project.close", { project_id: project.id }),
    "HasOpenTasks",
  );
  assert.equal(closed.errors, undefined);
  assert.equal(await web.can("task.start", { task_id: task.id }), true);
  // An option that the set starts with is there, and a test gets its id by its key.
  const road = t.option("category", "road", "Road");
  const list = ok(await web.options.list("category"));
  assert.equal(list.items.find((option) => option.key === "road")?.id, road);

  const client = createClient({
    url: "http://vard.local",
    headers: () => ({ "x-test-actor": JSON.stringify(actor) }),
    fetch: async (url, init) => t.app.fetch(new Request(url, init)),
  });
  const can = await client.caller([
    { command: "project.close", input: { project_id: project.id } },
  ]);
  assert.deepEqual([can.actor.id, can.choice_sets, can.checks], [anna.id, ["category"], [false]]);
  const wrong = client.command("project.create", { name: "x", code: "much too long" });
  await assert.rejects(wrong, (err: any) => {
    assert.deepEqual(
      err.errors.map(({ field, rule, limit }: any) => [field, rule, limit]),
      [["code", "max_len", 10]],
    );
    return true;
  });
  t.close();
});
