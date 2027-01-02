// What the runtime does when something goes wrong: an error that is caught, work that goes on too
// long or too late, a body that never comes, a table that has grown.
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { mock, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  allow,
  command,
  compile,
  defineService,
  e,
  entity,
  event,
  f,
  port,
  view,
  write,
} from "vard-spec";
import { type App, type AppOptions, createApp } from "../runtime/app.ts";
import { createApp as createCasework } from "./conformance/casework/gen/app.ts";
import { createTestApp, failed } from "./fixtures/tasks/gen/testing.ts";

const open = { row: allow.authenticated() };
const Team = entity("Team", {
  fields: { name: f.string(), n: f.int().default(1), amount: f.decimal(2).nullable() },
  invariants: { positive: e.gt("row.n", e.lit(0)) },
  visibility: { ...open, open: ["name", "n", "amount"] },
});
const Item = entity("Item", {
  fields: { team_id: f.ref(Team).onDelete("cascade") },
  visibility: open,
});
const Hold = entity("Hold", { fields: { team_id: f.ref(Team) }, visibility: open });
const Paper = entity("Paper", {
  fields: {
    size: f.int().default(1),
    file: f.file({ accept: ["*/*"], max_bytes: 60_000_000 }).nullable(),
  },
  invariants: { sized: e.gt("row.size", e.lit(0)) },
  visibility: { ...open, open: ["file"] },
});
const Ev = event("Ev", { payload: { n: f.int() } });
const Mail = port("Mail", { methods: { send: { input: {}, output: {} } } });

const service = (team = Team) =>
  compile(
    defineService({
      service: { id: "robust", name: "Robust", version: "1.0.0" },
      clients: {
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
      },
      roles: ["member"],
      entities: [team, Item, Hold, Paper],
      events: [Ev],
      ports: [Mail],
      views: [
        view("team.list", {
          from: team,
          fields: ["id", "name", "amount"],
          params: { q: f.string().optional() },
          sort_by: ["name", "amount"],
        }),
        view("paper.list", { from: Paper, fields: ["id", "file"] }),
      ],
      commands: [
        command("run", {
          access: allow.authenticated(),
          idempotency: "optional",
          writes: [
            write.create(team, "name", "n", "amount"),
            write.update(team, "n"),
            write.delete(team),
            write.create(Item, "team_id"),
            write.create(Hold, "team_id"),
            write.create(Paper, "file", "size"),
            write.update(Paper, "file", "size"),
            write.delete(Paper),
          ],
          emits: [Ev],
          uses_ports: [Mail],
        }),
        command("paper.add", {
          access: allow.authenticated(),
          input: { file: f.file({ accept: ["*/*"], max_bytes: 60_000_000 }) },
          writes: [write.create(Paper, "file")],
          output: { paper_id: f.uuid() },
        }),
      ],
    }),
  );
const doc = service();

const A = "00000000-0000-7000-8000-00000000000a";

function setup(options: Partial<AppOptions> = {}) {
  const db = options.db ?? new DatabaseSync(":memory:");
  const logged: string[] = [];
  const hooks: { run: (ctx: any) => unknown; send: (input: any) => unknown } = {
    run: () => {},
    send: () => {},
  };
  const app = createApp({
    doc,
    db,
    authenticate: (req) => (req.headers.actor ? JSON.parse(req.headers.actor) : null),
    log: (entry) =>
      logged.push(
        `${entry.event} ${(entry.error as Error | undefined)?.message ?? entry.reason ?? ""}`,
      ),
    ports: { Mail: { send: (input) => hooks.send(input) } },
    handlers: {
      run: (ctx: any) => hooks.run(ctx),
      "paper.add": (ctx: any) => ({ paper_id: ctx.tx.Paper.create({ file: ctx.input.file }).id }),
    },
    ...options,
  });
  db.exec(
    `INSERT OR IGNORE INTO "User" ("id", "created_at", "updated_at", "version", "name", "email")
      VALUES ('${A}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1, 'A', 'a@example.com')`,
  );
  const actor = { actor: JSON.stringify({ client: "web", id: A, role: "member" }) };
  const post = async (path: string, body: unknown = {}, headers: Record<string, string> = {}) => {
    const reply = await app.call({
      method: "POST",
      path,
      headers: { "content-type": "application/json", ...actor, ...headers },
      body: Buffer.from(JSON.stringify(body)),
    });
    return { status: reply.status, json: reply.json as any };
  };
  /** Runs the work as the handler of a command. */
  const run = (work: (ctx: any) => unknown, headers: Record<string, string> = {}) => {
    hooks.run = work;
    return post("/commands/run", {}, headers);
  };
  const rows = (sql: string) =>
    db
      .prepare(sql)
      .all()
      .map((row) => ({ ...row }));
  return { app, db, logged, hooks, actor, post, run, rows };
}

const codeOf = (work: () => unknown) => {
  try {
    work();
  } catch (err) {
    return (err as { code?: string }).code ?? (err as Error).message;
  }
  return "went well";
};
/** Fails when the answer does not come, where the test would otherwise never end. */
const soon = <T>(work: Promise<T>, ms = 1000): Promise<T> =>
  Promise.race([
    work,
    sleep(ms, undefined, { ref: false }).then(() => assert.fail(`No answer within ${ms} ms.`)),
  ]);

// --- Handlers -----------------------------------------------------------------------------------

test("a write that was refused is not stored when the handler catches the error", async () => {
  const s = setup();
  const seen: string[] = [];
  const created = await s.run(({ tx }) => {
    tx.Team.create({ name: "good" });
    seen.push(codeOf(() => tx.Team.create({ name: "bad", n: -1 })));
  });
  assert.equal(created.status, 200);
  assert.deepEqual(s.rows(`SELECT "name", "n" FROM "Team"`), [{ name: "good", n: 1 }]);

  const updated = await s.run(({ tx }) => {
    const team = tx.Team.find()[0];
    seen.push(codeOf(() => tx.Team.update(team.id, { n: -5 })));
  });
  assert.equal(updated.status, 200);
  assert.deepEqual(s.rows(`SELECT "n", "version" FROM "Team"`), [{ n: 1, version: 1 }]);
  assert.deepEqual(seen, ["InvariantViolation", "InvariantViolation"]);
});

test("a deletion that is stopped deletes nothing, also when the handler catches the error", async () => {
  const s = setup();
  let code = "";
  const reply = await s.run(({ tx }) => {
    const team = tx.Team.create({ name: "kept" });
    tx.Item.create({ team_id: team.id });
    tx.Hold.create({ team_id: team.id });
    code = codeOf(() => tx.Team.delete(team.id));
  });
  assert.deepEqual([reply.status, code], [200, "ReferenceViolation"]);
  assert.deepEqual(
    s.rows(
      `SELECT (SELECT count(*) FROM "Team") AS t, (SELECT count(*) FROM "Item") AS i, (SELECT count(*) FROM "Hold") AS h`,
    ),
    [{ t: 1, i: 1, h: 1 }],
  );
});

test("a reference that points at nothing is refused at once, also after a deletion", async () => {
  const s = setup();
  let code = "";
  const reply = await s.run(({ tx }) => {
    tx.Team.delete(tx.Team.create({ name: "gone" }).id);
    code = codeOf(() => tx.Item.create({ team_id: A }));
  });
  assert.deepEqual([code, reply.status], ["ReferenceViolation", 200]);
  assert.deepEqual(s.rows(`SELECT * FROM "Item"`), []);
});

test("a file is still free after the row that would have taken it was refused", async () => {
  const s = setup();
  s.db.exec(
    `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "created_at")
      VALUES ('00000000-0000-7000-8000-0000000000f1', x'78', 'x', 'text/plain', 1, '')`,
  );
  const reply = await s.run(({ tx }) => {
    const file = "00000000-0000-7000-8000-0000000000f1";
    assert.equal(
      codeOf(() => tx.Paper.create({ file, size: 0 })),
      "InvariantViolation",
    );
    assert.equal(tx.Paper.create({ file }).file.id, file);
  });
  assert.equal(reply.status, 200, s.logged.join("\n"));
});

test("a handler that goes on after its command has ended stores nothing", async () => {
  const s = setup();
  const late: string[] = [];
  const reply = await s.run(({ tx, emit, ports }) =>
    Promise.all([
      (async () => {
        await sleep(30);
        late.push(codeOf(() => tx.Team.create({ name: "late" })));
        late.push(codeOf(() => tx.Team.count()));
        late.push(codeOf(() => emit("Ev", { n: 1 })));
        late.push(codeOf(() => ports.Mail.send({})));
      })(),
      (async () => {
        await sleep(5);
        throw new Error("port failed");
      })(),
    ]),
  );
  assert.equal(reply.status, 500);
  await sleep(60);
  assert.deepEqual(s.rows(`SELECT "name" FROM "Team"`), []);
  assert.deepEqual(s.rows(`SELECT * FROM "_vard_events"`), []);
  assert.equal(late.length, 4);
  for (const said of late) assert.match(said, /^run has ended, so .* did nothing\. Await/);
  // The error may be in a promise that nobody waits for. The log has it.
  assert.equal(s.logged.filter((line) => line.startsWith("late_use")).length, 4);
});

test("what system and read hand out cannot be used afterwards", async () => {
  let kept: any;
  const s = setup({
    authenticate: async (_req, read) => {
      await read((tx) => {
        kept = tx;
      });
      return { client: "web", id: A, role: "member" };
    },
  });
  let mine: any;
  await s.app.system((tx) => {
    mine = tx;
  });
  assert.match(
    codeOf(() => mine.Team.create({ name: "late" })),
    /The application has ended/,
  );
  await assert.rejects(
    s.app.system(async (tx) => {
      await sleep(1);
      tx.Team.create({ name: "late" });
    }),
    /must not be async/,
  );
  await sleep(20);
  assert.equal((await s.post("/views/team.list")).status, 200);
  assert.match(
    codeOf(() => kept.Team.count()),
    /authenticate has ended/,
  );
  assert.deepEqual(s.rows(`SELECT * FROM "Team"`), []);
});

test("a handler cannot go on without the transaction it was given", async () => {
  const s = setup();
  const reply = await s.run(({ tx }) => {
    tx.Team.create({ name: "before" });
    // What SQLite does itself when the disk is full.
    s.db.exec("ROLLBACK");
    assert.match(
      codeOf(() => tx.Team.create({ name: "after" })),
      /transaction of run was ended/,
    );
  });
  assert.equal(reply.status, 500);
  assert.deepEqual(s.rows(`SELECT * FROM "Team"`), []);
});

test("a handler or a port that never answers is ended by the time limit", async () => {
  const s = setup({ handlerTimeoutMs: 40 });
  s.hooks.send = () => new Promise(() => {});
  const reply = await soon(
    s.run(async ({ tx, ports }) => {
      tx.Team.create({ name: "half" });
      await ports.Mail.send({});
    }),
  );
  assert.deepEqual([reply.status, reply.json.code], [500, "InternalError"]);
  assert.match(s.logged.join("\n"), /run did not finish within 40 ms.*the port Mail\.send/);
  const list = await soon(s.post("/views/team.list"));
  assert.deepEqual([list.status, list.json.items], [200, []]);

  // One that is slow, and within the limit, goes well.
  const slow = setup({ handlerTimeoutMs: Number.POSITIVE_INFINITY });
  assert.equal((await slow.run(() => sleep(60).then(() => ({})))).status, 200);
  assert.throws(() => setup({ handlerTimeoutMs: 0 }), /handlerTimeoutMs must be more than 0/);
});

test("a port that fails is not silent when the handler forgot to await it", async () => {
  const unhandled: string[] = [];
  // The test runner has a listener of its own, that would end the test.
  const others = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", (err: any) => unhandled.push(err.message));
  try {
    const s = setup();
    s.hooks.send = async () => {
      await sleep(5);
      throw new Error("mail server said no");
    };
    const forgot = await s.run(({ ports }) => {
      ports.Mail.send({});
    });
    assert.equal(forgot.status, 200);
    await sleep(30);
    assert.deepEqual(unhandled, ["mail server said no"]);

    // One that is awaited is the error of the command, or of the handler that catches it.
    assert.equal((await s.run(({ ports }) => ports.Mail.send({}))).status, 500);
    const caught = await s.run(async ({ ports }) => {
      await assert.rejects(ports.Mail.send({}), /mail server said no/);
    });
    assert.equal(caught.status, 200);
    await sleep(30);
    assert.equal(unhandled.length, 1);
  } finally {
    process.removeAllListeners("unhandledRejection");
    for (const other of others) process.on("unhandledRejection", other);
  }
});

test("read in authenticate has the same time limit", async () => {
  const s = setup({
    handlerTimeoutMs: 40,
    authenticate: (_req, read) => read(() => new Promise(() => {}) as never),
  });
  assert.equal((await soon(s.post("/views/team.list"))).status, 500);
  assert.match(s.logged.join("\n"), /authenticate did not finish within 40 ms/);
});

test("a call into the service from a handler or a port is refused at once", async () => {
  const s = setup();
  const inside: [string, (app: App) => unknown][] = [
    ["system", (app) => app.system(() => 1)],
    ["call", (app) => app.call({ method: "POST", path: "/views/team.list", headers: {} })],
  ];
  for (const [name, use] of inside) {
    for (const place of ["handler", "port"]) {
      s.logged.length = 0;
      s.hooks.send = async () => {
        await sleep(1);
        await use(s.app);
      };
      const reply = await soon(
        s.run(place === "port" ? ({ ports }) => ports.Mail.send({}) : async () => use(s.app)),
      );
      assert.equal(reply.status, 500, `${name} in a ${place}`);
      assert.match(s.logged.join("\n"), /called from inside a handler, a port.*onEvent/);
    }
  }
  assert.equal((await soon(s.post("/views/team.list"))).status, 200);

  // Work that a handler started, and that goes on after it, is not inside it any more.
  let after: Promise<unknown> | undefined;
  await s.run(() => {
    after = sleep(20).then(() => s.app.system((tx) => tx.Team.count()));
  });
  assert.equal(await soon(after!), 0);
});

test("call of a generated application is refused inside a handler too", async () => {
  const t: ReturnType<typeof createTestApp> = createTestApp({
    handlers: {
      "task.create": async () => {
        await t.app.call({ method: "POST", path: "/views/task.list", headers: {} });
        throw new Error("The call was answered.");
      },
    },
  });
  const user = t.seed("User", { name: "Anna", email: "anna@example.com" });
  const project = t.seed("Project", { name: "Garden", private: false, created_by_id: user.id });
  const web = t.as({ id: user.id, role: "member", client: "web" });
  const input = { project_id: project.id, title: "Cut the hedge" };
  const reply = await soon(web.command("task.create", input));
  assert.match(failed(reply, "InternalError").cause!, /called from inside a handler/);
  t.close();
});

test("the log may use the service, also when it is written to by a handler", async () => {
  const counted: Promise<number>[] = [];
  const s: ReturnType<typeof setup> = setup({
    log: () => void counted.push(s.app.system((tx) => tx.Team.count())),
  });
  await s.app.system((tx) => tx.Team.create({ name: "one" }));
  await s.run(() => {
    s.app.runtime.log({ level: "info", event: "not_found" });
  });
  assert.deepEqual(await soon(Promise.all(counted)), [1]);
});

// --- Events -------------------------------------------------------------------------------------

const until = async (done: () => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; !done() && Date.now() < end; ) await sleep(5);
};
const emitting = (n: number) => (ctx: any) => ctx.emit("Ev", { n });
const WAITING = `SELECT "seq" FROM "_vard_events" WHERE "delivered_at" IS NULL`;

test("an event that is stored while another is delivered is delivered next", async () => {
  const delivered: number[] = [];
  const s = setup({
    onEvent: async (event) => {
      await sleep(20);
      delivered.push(event.payload.n);
    },
  });
  for (const n of [1, 2, 3]) await s.run(emitting(n));
  await until(() => s.rows(WAITING).length === 0, 1000);
  assert.deepEqual(delivered, [1, 2, 3]);
  assert.deepEqual(s.rows(WAITING), []);
});

test("an event of a command that is rolled back is never delivered", async () => {
  const delivered: number[] = [];
  const s = setup({
    onEvent: async (event) => {
      await sleep(10);
      delivered.push(event.payload.n);
    },
  });
  await s.run(emitting(1));
  // The delivery of the first event ends while this one is stored, and not saved.
  const failing = await s.run(async (ctx) => {
    ctx.emit("Ev", { n: 2 });
    await sleep(40);
    throw new Error("rolled back");
  });
  assert.equal(failing.status, 500);
  await until(() => s.rows(WAITING).length === 0, 1000);
  await sleep(20);
  assert.deepEqual(delivered, [1]);
  assert.deepEqual(s.rows(WAITING), []);
});

test("an event that failed is delivered again without another command", async () => {
  let attempts = 0;
  const s = setup({
    onEvent: () => {
      attempts += 1;
      if (attempts === 1) throw new Error("no connection");
    },
  });
  await s.run(emitting(1));
  await until(() => s.rows(WAITING).length === 0);
  assert.deepEqual([attempts, s.rows(WAITING)], [2, []]);
  assert.deepEqual(s.logged, ["event_delivery_failed no connection"]);
});

test("commands that run while onEvent fails do not put off the next attempt", async () => {
  let down = true;
  let attempts = 0;
  const s = setup({
    onEvent: () => {
      attempts += 1;
      if (down) throw new Error("no connection");
    },
  });
  for (let n = 1; n <= 10; n++) {
    await s.run(emitting(n));
    await sleep(5);
  }
  // Each command is also a reason to try, and so is the start.
  assert.ok(attempts >= 10, `${attempts} attempts`);
  attempts = 0;
  down = false;
  await until(() => s.rows(WAITING).length === 0);
  assert.deepEqual([attempts, s.rows(WAITING)], [10, []]);
});

test("the wait before the next attempt follows the time, and starts again when one goes well", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const settled = () => new Promise((done) => setImmediate(done));
    let works = 0;
    let attempts = 0;
    const s = setup({
      onEvent: () => {
        attempts += 1;
        if (works-- <= 0) throw new Error("no connection");
      },
    });
    const after = async (ms: number) => {
      mock.timers.tick(ms);
      await settled();
      return attempts;
    };
    const command = async () => {
      await s.run(emitting(1));
      await settled();
      return attempts;
    };
    assert.equal(await after(0), 0);
    assert.equal(await command(), 1);
    assert.deepEqual([await after(999), await after(1)], [1, 2]);
    // The next is two seconds later, and a command in between does not move it.
    assert.deepEqual([await after(1500), await command()], [2, 3]);
    assert.deepEqual([await after(499), await after(1)], [3, 4]);
    // Four seconds now. The first event is delivered, and the second fails: one second again.
    works = 1;
    assert.equal(await command(), 6);
    assert.deepEqual([await after(999), await after(1)], [6, 7]);
  } finally {
    mock.timers.reset();
  }
});

test("what was not delivered when the service stopped is delivered when it starts", async () => {
  const first = setup();
  await first.run(emitting(7));
  const delivered: number[] = [];
  const again: ReturnType<typeof setup> = setup({
    db: first.db,
    onEvent: async (event) => {
      // onEvent may use the service.
      delivered.push(event.payload.n, await again.app.system((tx) => tx.Team.count()));
    },
  });
  await until(() => again.rows(WAITING).length === 0, 1000);
  assert.deepEqual([delivered, again.rows(WAITING)], [[7, 0], []]);
});

test("the next event is found without reading the ones that are delivered", async () => {
  const s = setup({ onEvent: () => {} });
  const searches = new Set<string>();
  const prepare = s.db.prepare.bind(s.db);
  s.db.prepare = (sql) => {
    if (/^SELECT.*"delivered_at" IS NULL/.test(sql)) searches.add(sql);
    return prepare(sql);
  };
  await s.run(emitting(1));
  await until(() => s.rows(WAITING).length === 0);
  searches.delete(WAITING);
  assert.ok(searches.size > 0);
  for (const sql of searches) {
    const plan = s.rows(`EXPLAIN QUERY PLAN ${sql}`).map((step: any) => step.detail);
    assert.equal(plan.length, 1);
    assert.match(plan[0], /USING INDEX _vard_events_waiting/);
  }
});

test("a database that is closed while an event is delivered is no error", async () => {
  const s = setup({ onEvent: () => sleep(10) });
  await s.run(emitting(1));
  s.db.close();
  await sleep(40);
  assert.deepEqual(s.logged, []);
});

// --- Files --------------------------------------------------------------------------------------

/** Serves the application over HTTP while the work is done. */
async function serving(app: App, work: (port: number) => Promise<void>) {
  const server = createServer(app.handle);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    await work((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
const UPLOAD = "/files/paper.add/file";
/** Starts an upload of more than it sends, and gives the status when there is an answer. */
function unfinished(port: number, headers: Record<string, string> = {}) {
  const sent = { "content-length": 5_000_000, "vard-filename": "a.txt", ...headers };
  const req = request({ host: "127.0.0.1", port, path: UPLOAD, method: "POST", headers: sent });
  req.on("error", () => {});
  req.write(Buffer.alloc(100_000));
  const status = new Promise<number>((done) => {
    req.on("response", (res) => done(res.statusCode!));
  });
  return { req, status };
}

test("an upload is refused before its body is read", async () => {
  const s = setup();
  await serving(s.app, async (port) => {
    const { req, status } = unfinished(port);
    assert.equal(await soon(status), 401);
    req.destroy();
  });
  // One who may use the command is asked for the body, and only then.
  const order: string[] = [];
  const t = setup({
    authenticate: (req) => {
      order.push(`authenticate ${req.body}`);
      return { client: "web", id: A, role: "member" };
    },
  });
  const reply = await t.app.call({
    method: "POST",
    path: UPLOAD,
    headers: { "vard-filename": "a.txt" },
    read: async (limit) => {
      order.push(`body ${limit}`);
      return { body: Buffer.from("text"), truncated: false };
    },
  });
  assert.equal(reply.status, 201);
  assert.deepEqual(order, ["authenticate undefined", "body 60000000"]);
});

test("a generated application refuses an upload before its body is read", async () => {
  const logged: string[] = [];
  const app = createCasework({
    db: new DatabaseSync(":memory:"),
    authenticate: (req) => {
      assert.equal(req.body, undefined);
      return req.headers.actor ? JSON.parse(req.headers.actor) : null;
    },
    log: (entry) => logged.push(entry.event),
  });
  const user = await app.system((tx) => tx.User.create({ name: "Cleo" }));
  const upload = (body: ReadableStream, headers: Record<string, string> = {}) =>
    app.fetch(
      new Request("http://vard.local/files/case.addPhoto/image", {
        method: "POST",
        headers,
        body,
        duplex: "half",
      } as RequestInit),
    );
  const endless = new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(10)) });
  assert.equal((await soon(Promise.resolve(upload(endless)))).status, 401);

  // A sender that goes away is no error in the service.
  const broken = new ReadableStream({ pull: (c) => c.error(new Error("aborted")) });
  const actor = JSON.stringify({ client: "web", id: user.id, role: "caseworker" });
  assert.equal((await upload(broken, { actor })).status, 400);
  assert.deepEqual(logged, []);
});

test("a sender that goes away is not logged as an error", async () => {
  const s = setup();
  await serving(s.app, async (port) => {
    for (let i = 0; i < 3; i++) {
      const { req } = unfinished(port, s.actor);
      await sleep(30);
      req.destroy();
    }
    await sleep(50);
  });
  assert.deepEqual(s.logged, []);
});

test("a body is read whole over HTTP, and one that is too large is refused", async () => {
  const s = setup();
  await serving(s.app, async (port) => {
    const view = (body: string) =>
      fetch(`http://127.0.0.1:${port}/views/team.list`, {
        method: "POST",
        headers: { "content-type": "application/json", ...s.actor },
        body,
      });
    assert.equal((await view("{}")).status, 200);
    assert.equal((await view(`{}${" ".repeat(1_048_574)}`)).status, 200);
    assert.equal((await view(`{}${" ".repeat(1_048_575)}`)).status, 413);
    assert.equal((await fetch(`http://127.0.0.1:${port}/nothing`)).status, 404);
  });
});

test("a file without a type gets one, and is found by its row whatever the case of the id", async () => {
  const s = setup();
  const sent = await s.app.call({
    method: "POST",
    path: UPLOAD,
    headers: { "vard-filename": "a.txt", ...s.actor },
    body: Buffer.from("text"),
  });
  const file = sent.json as any;
  assert.deepEqual([sent.status, file.content_type], [201, "application/octet-stream"]);
  const added = await s.post("/commands/paper.add", { file: file.file });
  const id: string = added.json.data.paper_id;
  // A file that was stored before it got a type.
  s.db.exec(`UPDATE "_vard_files" SET "content_type" = ''`);
  const download = (wanted: string) =>
    s.app.call({ method: "GET", path: `/files/Paper/${wanted}/file`, headers: s.actor });
  for (const wanted of [id, id.toUpperCase()]) {
    const reply = await download(wanted);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers["Content-Type"], "application/octet-stream");
  }
  const list = await s.post("/views/paper.list");
  assert.equal(list.json.items[0].file.content_type, "application/octet-stream");
  assert.equal((await download("nothing")).status, 404);

  // The same holds for an id that a handler or the application has from outside.
  const upper = id.toUpperCase();
  await s.app.system((tx) => {
    assert.equal(tx.Paper.get(upper).id, id);
    assert.equal(tx.Paper.update(upper, { size: 2 }).size, 2);
    tx.Paper.delete(upper);
    assert.equal(tx.Paper.count(), 0);
  });
});

// --- Tables that grow, and services that change -------------------------------------------------

test("a decimal field can be added up over many rows", async () => {
  const s = setup();
  s.db.exec(`WITH RECURSIVE "c"("i") AS (SELECT 1 UNION ALL SELECT "i" + 1 FROM "c" WHERE "i" < 200000)
    INSERT INTO "Team" ("id", "created_at", "updated_at", "version", "name", "n", "amount")
    SELECT "i", '', '', 1, 't', 1, '1.25' FROM "c"`);
  let sum = "";
  const reply = await s.run(({ tx }) => {
    sum = tx.Team.sum("amount");
  });
  assert.deepEqual([reply.status, sum], [200, "250000.00"], s.logged.join("\n"));
});

test("remembered answers are removed after 30 days, whatever the clock of the requests says", async () => {
  const s = setup({ now: () => "2001-01-01T00:00:00.000Z" });
  let runs = 0;
  const send = (key: string) => s.run(() => void runs++, { "idempotency-key": key });
  await send("old");
  await send("recent");
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  s.db.exec(`UPDATE "_vard_replies" SET "created_at" = '${daysAgo(31)}' WHERE "slot" LIKE '%old%';
    UPDATE "_vard_replies" SET "created_at" = '${daysAgo(29)}' WHERE "slot" LIKE '%recent%'`);
  await send("new");
  const keys = s.rows(`SELECT "slot" FROM "_vard_replies"`).map((r) => JSON.parse(`${r.slot}`)[3]);
  assert.deepEqual(keys.sort(), ["new", "recent"]);
  // The one that was just stored is found again, though the requests say that it is 2001.
  assert.equal(runs, 3);
  await send("new");
  assert.equal(runs, 3);
});

test("a deletion finds the rows that refer to it with an index, also for a file", () => {
  const s = setup();
  for (const [table, column] of [
    ["Item", "team_id"],
    ["Paper", "file"],
  ]) {
    const plan = s.rows(`EXPLAIN QUERY PLAN SELECT 1 FROM "${table}" WHERE "${column}" = 'x'`);
    assert.match(String(plan[0]!.detail), /USING (COVERING )?INDEX/, `${table}.${column}`);
  }
});

test("a cursor is good for rows from before a limit became stricter", async () => {
  const stricter = entity("Team", {
    fields: {
      name: f.string().length(1, 3),
      n: f.int().default(1),
      amount: f.decimal(1).max("1.0").nullable(),
    },
    visibility: { ...open, open: ["name", "n", "amount"] },
  });
  const s = setup({ doc: service(stricter) });
  const at = "2026-01-01T00:00:00.000Z";
  // A migration takes care of such rows. Somebody can still have written them by hand.
  for (const [i, [name, amount]] of [
    ["aaaaa", "1.11"],
    ["bbbbb", "2.22"],
    ["ccccc", "3.33"],
    ["ddddd", "1234567890123456.78"],
    ["eeeee", "1234567890123457.00"],
  ].entries()) {
    s.db
      .prepare(
        `INSERT INTO "Team" ("id", "created_at", "updated_at", "version", "name", "n", "amount") VALUES (?, ?, ?, 1, ?, 1, ?)`,
      )
      .run(`00000000-0000-7000-8000-00000000010${i}`, at, at, name!, amount!);
  }
  for (const field of ["name", "amount"]) {
    const names: string[] = [];
    let cursor: string | undefined;
    do {
      const body = { sort_by: [{ field, dir: "asc" }], limit: 1, cursor };
      const { status, json } = await s.post("/views/team.list", body);
      assert.equal(status, 200, `${field}: ${json.code}`);
      names.push(json.items[0].name);
      cursor = json.page_info.next_cursor ?? undefined;
    } while (cursor);
    assert.deepEqual(names, ["aaaaa", "bbbbb", "ccccc", "ddddd", "eeeee"]);
  }
  // A cursor with a value of another type is still refused.
  const sort = [{ field: "name", dir: "asc" }];
  const after = { id: A, name: 5 };
  const forged = Buffer.from(JSON.stringify({ view: "team.list", sort, after }));
  const body = { sort_by: sort, cursor: forged.toString("base64url") };
  assert.equal((await s.post("/views/team.list", body)).json.code, "InvalidCursor");
});

test("a view lists every mistake in a request at once", async () => {
  const s = setup();
  const told = async (body: unknown) => {
    const { status, json } = await s.post("/views/team.list", body);
    assert.deepEqual([status, json.code], [422, "ValidationError"]);
    return json.errors.map((err: any) => err.field);
  };
  assert.deepEqual(
    await told({ limit: 0, count: "x", params: { q: 1, r: 2 }, sort_by: [{}], zz: 1 }),
    ["zz", "params.r", "params.q", "limit", "count", "sort_by"],
  );
  assert.deepEqual(await told({ params: null, count: true }), ["params", "count"]);
  // As many as a body has room for.
  const many = Object.fromEntries(Array.from({ length: 200_000 }, (_, i) => [i.toString(36), 1]));
  assert.equal((await told({ params: many })).length, 200_000);
});
