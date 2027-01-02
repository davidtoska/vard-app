// Rules of the standard that its HTTP tests do not cover, checked on the runtime directly.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { validate } from "vard-format";
import {
  allow,
  command,
  compile,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  view,
  write,
} from "vard-spec";
import { createApp } from "../runtime/app.ts";
import { decimal } from "../runtime/decimal.ts";
import { parseFields, uuidv7 } from "../runtime/util.ts";
import { createApp as createStaffApp } from "./conformance/staff/gen/app.ts";

const Team = entity("Team", {
  fields: { name: f.string() },
  visibility: { row: allow.authenticated(), open: ["name"] },
});
const Kind = enumType("Kind", ["memo", "draft"]);
const Note = entity("Note", {
  fields: {
    text: f.string(),
    owner_id: f.ref("User").nullable().onDelete("set_null"),
    reviewer_id: f.ref("User").nullable().onDelete("set_null"),
    due_at: f.timestamp().nullable(),
    cost: f.decimal(2).nullable(),
    kind: f.enum(Kind).nullable(),
    team_id: f.ref(Team).nullable().onDelete("cascade"),
    parent_id: f.ref("Note").nullable().onDelete("cascade"),
  },
  invariants: {
    has_owner_or_team: e.or(
      e.notNull("row.owner_id"),
      e.notNull("row.team_id"),
      e.eq("row.text", "loose"),
    ),
  },
  visibility: {
    // The forbid is unknown when the note has no owner, and an unknown forbid forbids.
    row: { permit: allow.authenticated(), forbid: forbid.where(e.neq("row.owner_id", "actor.id")) },
    open: ["text", "version", "owner_id"],
  },
});
const Noted = event("Noted", { payload: { note_id: f.uuid() } });

const doc = compile(
  defineService({
    service: { id: "notes", name: "Notes", version: "1.0.0" },
    clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
    roles: ["member"],
    types: [Kind],
    entities: [Team, Note],
    events: [Noted],
    views: [view("note.list", { from: Note, fields: ["id", "text", "version", "owner_id"] })],
    commands: [
      command("user.remove", {
        access: allow.authenticated(),
        input: { user_id: f.ref("User") },
        target: { entity: "User", by: "user_id" },
        writes: [write.delete("User")],
      }),
      command("team.remove", {
        access: allow.authenticated(),
        input: { team_id: f.ref(Team) },
        target: { entity: Team, by: "team_id" },
        writes: [write.delete(Team)],
      }),
      command("note.badEvent", {
        access: allow.authenticated(),
        emits: [Noted],
      }),
      command("note.probe", { access: allow.authenticated(), reads: [Note] }),
      command("note.free", { access: allow.authenticated(), idempotency: "none" }),
      command("team.add", {
        access: allow.authenticated(),
        input: { name: f.string() },
        writes: [write.create(Team, "name")],
      }),
    ],
  }),
);

const A = "00000000-0000-7000-8000-00000000000a";
const B = "00000000-0000-7000-8000-00000000000b";
const T = "00000000-0000-7000-8000-0000000000aa";
const AT = "2026-01-01T00:00:00.000Z";

function setup() {
  assert.deepEqual(validate(doc).errors, []);
  const db = new DatabaseSync(":memory:");
  const logged: string[] = [];
  const hooks: { probe?: (ctx: any) => void } = {};
  const app = createApp({
    doc,
    db,
    authenticate: (req) => JSON.parse(req.headers.actor!),
    log: (entry) =>
      logged.push(String((entry.error as Error | undefined)?.message ?? entry.reason)),
    now: () => "2026-02-02T00:00:00.000Z",
    handlers: {
      "user.remove": (ctx: any) => ctx.tx.User.delete(ctx.target.id),
      "team.remove": (ctx: any) => ctx.tx.Team.delete(ctx.target.id),
      "note.badEvent": (ctx: any) => ctx.emit("Noted", { note_id: "not a uuid" }),
      "note.probe": (ctx: any) => hooks.probe?.(ctx),
      "note.free": () => {},
      "team.add": (ctx: any) => void ctx.tx.Team.create({ name: ctx.input.name }),
    },
  });
  const system = `"created_at", "updated_at", "version"`;
  for (const id of [A, B]) {
    db.prepare(
      `INSERT INTO "User" ("id", ${system}, "name", "email") VALUES (?, ?, ?, 1, ?, ?)`,
    ).run(id, AT, AT, id, `${id}@example.com`);
  }
  db.prepare(`INSERT INTO "Team" ("id", ${system}, "name") VALUES (?, ?, ?, 1, 't')`).run(
    T,
    AT,
    AT,
  );
  const note = (
    id: string,
    text: string,
    owner: string | null,
    team: string | null,
    parent: string | null = null,
  ) =>
    db
      .prepare(
        `INSERT INTO "Note" ("id", ${system}, "text", "owner_id", "team_id", "parent_id") VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
      )
      .run(id, AT, AT, text, owner, team, parent);
  const post = async (
    actor: string,
    path: string,
    body: unknown = {},
    headers: Record<string, string> = {},
  ) => {
    const reply = await app.call({
      method: "POST",
      path,
      headers: {
        "content-type": "application/json",
        actor: JSON.stringify({ client: "web", id: actor, role: "member" }),
        ...headers,
      },
      body: Buffer.from(JSON.stringify(body)),
    });
    return { status: reply.status, json: reply.json as any };
  };
  return { db, note, post, logged, hooks, app };
}

test("an unknown forbid forbids", async () => {
  const s = setup();
  s.note("00000000-0000-7000-8000-000000000001", "mine", A, null);
  s.note("00000000-0000-7000-8000-000000000002", "nobody's", null, T);
  s.note("00000000-0000-7000-8000-000000000003", "bo's", B, null);
  const { json } = await s.post(A, "/views/note.list");
  assert.deepEqual(
    json.items.map((i: any) => i.text),
    ["mine"],
  );
});

test("set_null is a change of the row, and its invariants still hold", async () => {
  const s = setup();
  // A note that only has an owner cannot lose it.
  s.note("00000000-0000-7000-8000-000000000002", "needs owner", A, null);
  const stopped = await s.post(B, "/commands/user.remove", { user_id: A });
  assert.deepEqual([stopped.status, stopped.json.code], [422, "InvariantViolation"]);
  assert.equal(s.db.prepare(`SELECT count(*) AS n FROM "User"`).get()!.n, 2);

  s.note("00000000-0000-7000-8000-000000000001", "kept", B, T);
  const removed = await s.post(A, "/commands/user.remove", { user_id: B });
  assert.equal(removed.status, 200);
  const row = s.db.prepare(`SELECT * FROM "Note" WHERE "text" = 'kept'`).get()!;
  assert.deepEqual(
    [row.owner_id, row.version, row.updated_at],
    [null, 2, "2026-02-02T00:00:00.000Z"],
  );
});

test("a row that loses several references at once is changed once", async () => {
  const s = setup();
  s.note("00000000-0000-7000-8000-000000000001", "both", B, T);
  s.db.prepare(`UPDATE "Note" SET "reviewer_id" = ?`).run(B);
  assert.equal((await s.post(A, "/commands/user.remove", { user_id: B })).status, 200);
  const row = s.db.prepare(`SELECT * FROM "Note"`).get()!;
  assert.deepEqual([row.owner_id, row.reviewer_id, row.version], [null, null, 2]);
});

test("a command with idempotency none ignores the key, whatever it looks like", async () => {
  const s = setup();
  const key = { "idempotency-key": "a b" };
  assert.equal((await s.post(A, "/commands/note.free", {}, key)).status, 200);
  const wrong = await s.post(A, "/commands/team.add", { name: "x" }, key);
  assert.deepEqual([wrong.status, wrong.json.code], [400, "InvalidIdempotencyKey"]);
});

test("ids are made in an order that lasts, also within one millisecond", () => {
  const ids = Array.from({ length: 5000 }, () => uuidv7());
  assert.deepEqual([...ids].sort(), ids);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids.slice(0, 50)) {
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
});

test("decimals are added and multiplied without floats", () => {
  assert.equal(decimal.add("0.10", "0.20"), "0.30");
  assert.equal(decimal.add("2.5", "0.25", 1), "3.75");
  assert.equal(decimal.sub("1.00", "2.50"), "-1.50");
  assert.equal(decimal.sum([]), "0");
  assert.equal(decimal.sum(["19.99", "0.01", "-5.00"]), "15.00");
  assert.equal(decimal.mul("19.99", 3, 2), "59.97");
  assert.equal(decimal.mul("2.345", "1", 2), "2.35");
  assert.equal(decimal.mul("-2.345", "1", 2), "-2.35");
  assert.equal(decimal.mul("0.10", "0.25", 4), "0.0250");
  assert.equal(decimal.round("2", 2), "2.00");
  assert.equal(decimal.round("-0.004", 2), "0.00");
  assert.equal(
    decimal.round("123456789012345678901234567890.125", 2),
    "123456789012345678901234567890.13",
  );
  assert.equal(decimal.compare("2.50", "2.5"), 0);
  assert.equal(decimal.compare("-1", "0.5"), -1);
  assert.throws(() => decimal.add("1e3", "1"), /is not a decimal/);
  assert.throws(() => decimal.add(0.1, "1"), /not a whole number/);
});

test("cascade follows rows that refer to each other", async () => {
  const s = setup();
  s.note("00000000-0000-7000-8000-000000000001", "first", A, T);
  s.note(
    "00000000-0000-7000-8000-000000000002",
    "reply",
    A,
    null,
    "00000000-0000-7000-8000-000000000001",
  );
  s.note(
    "00000000-0000-7000-8000-000000000003",
    "reply to reply",
    A,
    null,
    "00000000-0000-7000-8000-000000000002",
  );
  assert.equal((await s.post(A, "/commands/team.remove", { team_id: T })).status, 200);
  assert.equal(s.db.prepare(`SELECT count(*) AS n FROM "Note"`).get()!.n, 0);
});

test("a wrong event from a handler is a mistake in the service, not in the request", async () => {
  const s = setup();
  const reply = await s.post(A, "/commands/note.badEvent");
  assert.deepEqual([reply.status, reply.json.code], [500, "InternalError"]);
  assert.equal(JSON.stringify(reply.json).includes("uuid"), false);
  assert.match(s.logged.join("\n"), /wrong payload/);
  assert.equal(s.db.prepare(`SELECT count(*) AS n FROM "_vard_events"`).get()!.n, 0);
});

test("Hono adapter enforces prefix, 404, 405, 415 and 413 body limits", async () => {
  const db = new DatabaseSync(":memory:");
  const app = createStaffApp({
    db,
    prefix: "/api",
    authenticate: () => null,
    log: () => {},
  });

  // Uten prefix -> 404 UnknownOperation.
  const noPrefix = await app.hono.fetch(
    new Request("http://vard.local/views/employee.list", { method: "POST" }),
  );
  assert.equal(noPrefix.status, 404);
  assert.equal(((await noPrefix.json()) as any).code, "UnknownOperation");

  // Feil metode -> 405 MethodNotAllowed.
  const wrongMethod = await app.hono.fetch(
    new Request("http://vard.local/api/views/employee.list", { method: "GET" }),
  );
  assert.equal(wrongMethod.status, 405);
  assert.equal(((await wrongMethod.json()) as any).code, "MethodNotAllowed");

  // HEAD has the type of an answer and no body. call() must not try to read one.
  const head = await app.call({ method: "HEAD", path: "/views/employee.list", headers: {} });
  assert.equal(head.status, 405);
  assert.equal(head.json, undefined);

  // What is wrong with the body of a view is named without a dot at the end, and as it is.
  let caller = A;
  const signedIn = createStaffApp({
    db: new DatabaseSync(":memory:"),
    authenticate: () => ({ client: "web", id: caller, role: "hr" }),
    log: () => {},
  });
  const person = { name: "A", email: "a@example.com" };
  caller = (await signedIn.system((tx) => tx.User.create(person))).id;
  const post = (body: unknown) =>
    signedIn.call({
      method: "POST",
      path: "/views/employee.list",
      headers: { "content-type": "application/json", "vard-client": "web" },
      body: Buffer.from(JSON.stringify(body)),
    });
  for (const [body, field, message, rule] of [
    [{ params: null }, "params", "Must be an object.", "type"],
    [{ count: "true" }, "count", "Must be true or false.", "type"],
  ] as const) {
    const reply = await post(body);
    assert.equal(reply.status, 422, JSON.stringify(reply.json));
    assert.deepEqual((reply.json as any).errors, [{ field, message, rule }]);
  }

  // Feil Content-Type -> 415 UnsupportedMediaType.
  const wrongType = await app.hono.fetch(
    new Request("http://vard.local/api/views/employee.list", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    }),
  );
  assert.equal(wrongType.status, 415);
  assert.equal(((await wrongType.json()) as any).code, "UnsupportedMediaType");

  // For stor JSON-body -> 413 PayloadTooLarge (krever gyldig innlogging først for at parse() kalles).
  const huge = new Uint8Array(1_048_577);
  huge.fill(0x20);
  const authedApp = createStaffApp({
    db: new DatabaseSync(":memory:"),
    prefix: "/api",
    authenticate: () => ({ client: "web", id: caller, role: "hr" }),
    log: () => {},
  });
  caller = (await authedApp.system((tx) => tx.User.create(person))).id;
  const tooBig = await authedApp.hono.fetch(
    new Request("http://vard.local/api/views/employee.list", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: huge,
    }),
  );
  assert.equal(tooBig.status, 413);
  // The rest of the body was not read, so the client must not send the next request here.
  assert.equal(tooBig.headers.get("connection"), "close");
  assert.equal(((await tooBig.json()) as any).code, "PayloadTooLarge");

  db.close();
  authedApp.runtime.db.close();
});

test("a handler finds rows by comparison, in an order, and counts them", async () => {
  const s = setup();
  const id = (n: number) => `00000000-0000-7000-8000-00000000000${n}`;
  s.note(id(1), "b", A, null);
  s.note(id(2), "c", A, T);
  s.note(id(3), "a", B, null);
  s.note(id(4), "loose", null, null);
  const seen: Record<string, unknown> = {};
  s.hooks.probe = ({ tx }) => {
    const texts = (rows: any[]) => rows.map((r) => r.text);
    seen.equal = texts(tx.Note.find({ owner_id: A }));
    seen.last = texts(tx.Note.find({}, { sort_by: [{ field: "text", dir: "desc" }], limit: 1 }));
    seen.range = texts(tx.Note.find({ text: { gte: "b", lt: "d" } }));
    seen.among = texts(
      tx.Note.find({ text: { in: ["a", "c", "x"] } }, { sort_by: [{ field: "text" }] }),
    );
    seen.none = texts(tx.Note.find({ text: { in: [] } }));
    seen.other = texts(tx.Note.find({ owner_id: { ne: A } }));
    seen.owned = tx.Note.count({ owner_id: { ne: null } });
    seen.nullsLast = texts(tx.Note.find({}, { sort_by: [{ field: "team_id" }] }));
    seen.count = [tx.Note.count(), tx.Note.count({ owner_id: null })];
  };
  assert.equal((await s.post(A, "/commands/note.probe")).status, 200);
  assert.deepEqual(seen, {
    equal: ["b", "c"],
    last: ["loose"],
    range: ["b", "c"],
    among: ["a", "c"],
    none: [],
    other: ["a", "loose"],
    owned: 3,
    nullsLast: ["c", "b", "a", "loose"],
    count: [4, 1],
  });

  // A time is compared as the time it is, whatever zone it is written in, and a decimal by value.
  s.db
    .prepare(`UPDATE "Note" SET "due_at" = ?, "cost" = ?, "kind" = 'memo' WHERE "text" = 'b'`)
    .run("2027-03-01T09:00:00.000Z", "2.50");
  s.db.prepare(`UPDATE "Note" SET "cost" = '10.00' WHERE "text" = 'c'`).run();
  const found: Record<string, unknown> = {};
  s.hooks.probe = ({ tx }) => {
    found.noMillis = tx.Note.count({ due_at: "2027-03-01T09:00:00Z" });
    found.from = tx.Note.count({ due_at: { gte: "2027-03-01T09:00:00Z" } });
    found.otherZone = tx.Note.count({ due_at: { lt: "2027-03-01T09:30:00+01:00" } });
    found.sameInstant = tx.Note.count({ due_at: "2027-03-01T10:00:00+01:00" });
    found.decimal = tx.Note.count({ cost: { gte: "2.5" } });
    found.sum = [tx.Note.sum("cost"), tx.Note.sum("cost", { text: "a" }), tx.Note.sum("version")];
    found.kind = tx.Note.count({ kind: "memo" });
  };
  assert.equal((await s.post(A, "/commands/note.probe")).status, 200, s.logged.join("\n"));
  assert.deepEqual(found, {
    noMillis: 1,
    from: 1,
    otherZone: 0,
    sameInstant: 1,
    decimal: 2,
    sum: ["12.50", "0.00", 4],
    kind: 1,
  });
  // A value that is not of the type of the field is a mistake, and never a comparison of texts.
  for (const [match, said] of [
    [{ due_at: { lt: "soon" } }, /got "soon" for due_at/],
    [{ due_at: "2027-03-01T09:00:00" }, /got "2027-03-01T09:00:00" for due_at/],
    [{ kind: "letter" }, /got "letter" for kind/],
    [{ cost: 2.5 }, /got 2.5 for cost/],
  ] as const) {
    s.hooks.probe = ({ tx }) => tx.Note.find(match);
    assert.equal((await s.post(A, "/commands/note.probe")).status, 500);
    assert.match(s.logged.join("\n"), said);
  }
  s.hooks.probe = ({ tx }) => tx.Note.sum("text");
  assert.equal((await s.post(A, "/commands/note.probe")).status, 500);
  assert.match(s.logged.join("\n"), /Note.text is not a number/);

  // A value that is undefined would match every row if it were left out, so it is a mistake.
  s.hooks.probe = ({ tx }) => tx.Note.find({ owner_id: undefined });
  assert.equal((await s.post(A, "/commands/note.probe")).status, 500);
  assert.match(s.logged.join("\n"), /got undefined for owner_id/);
  s.hooks.probe = ({ tx }) => tx.Note.find({ text: { like: "a" } });
  assert.equal((await s.post(A, "/commands/note.probe")).status, 500);
  s.hooks.probe = ({ tx }) => tx.Team.count();
  assert.equal((await s.post(A, "/commands/note.probe")).status, 500);
  assert.match(s.logged.join("\n"), /note.probe cannot read Team/);
});

test("a caller who is not a stored User is nobody, for a view as for a command", async () => {
  const s = setup();
  const stranger = "00000000-0000-7000-8000-0000000000ff";
  for (const [path, body] of [
    ["/commands/team.add", { name: "new" }],
    ["/views/note.list", {}],
  ] as const) {
    const reply = await s.post(stranger, path, body);
    assert.deepEqual([reply.status, reply.json.code], [401, "Unauthorized"]);
    // The answer does not say why. The log does.
    assert.equal(reply.json.detail, "Unknown caller.");
  }
  assert.match(s.logged.join("\n"), /is not a row in User/);
  assert.equal((await s.post(A, "/commands/team.add", { name: "new" })).status, 200);
  // A user who is deleted is no caller any more, though the credentials are as before.
  assert.equal((await s.post(A, "/commands/user.remove", { user_id: B })).status, 200);
  assert.equal((await s.post(B, "/views/note.list")).status, 401);
});

test("the log says which part of what authenticate returned the service does not have", async () => {
  const said: string[] = [];
  const ask = async (credentials: unknown) => {
    const app = createApp({
      doc,
      db: new DatabaseSync(":memory:"),
      authenticate: () => credentials as never,
      log: (entry) => said.push(`${entry.level} ${entry.event}: ${entry.reason}`),
      handlers: {},
    });
    const reply = await app.call({
      method: "POST",
      path: "/views/note.list",
      headers: { "content-type": "application/json" },
      body: Buffer.from("{}"),
    });
    assert.deepEqual([reply.status, (reply.json as any).detail], [401, "Unknown caller."]);
    return said.at(-1);
  };
  assert.match(
    (await ask({ client: "wep", id: A, role: "member" }))!,
    /error unknown_caller: .*the client "wep". The service has: web\./,
  );
  assert.match(
    (await ask({ client: "web", id: A, role: "boss" }))!,
    /the role "boss". The service has: member\./,
  );
  assert.match((await ask({ client: "web", id: "7", role: "member" }))!, /the id "7"/);
  assert.match(
    (await ask({ client: "web", id: A, role: "member" }))!,
    /info unknown_caller: .*not a row in User/,
  );
});

test("the application reads and writes stored rows itself, all or nothing", async () => {
  const s = setup();
  const team = await s.app.system((tx) => tx.Team.create({ name: "made at start" }));
  assert.equal(team.version, 1);
  assert.equal(await s.app.system((tx) => tx.Team.count()), 2);
  // What is stored is checked as for a handler, and a failure leaves nothing behind.
  await assert.rejects(
    s.app.system((tx) => {
      tx.Team.create({ name: "gone again" });
      tx.Team.create({ name: 5 });
    }),
    /name: Must be a text\./,
  );
  assert.equal(await s.app.system((tx) => tx.Team.count()), 2);
  await assert.rejects(
    s.app.system((tx) => tx.Team.create({ nam: "x" })),
    /Team has no field nam/,
  );
  await assert.rejects(
    s.app.system(async () => {}),
    /must not be async/,
  );
});

test("authenticate can read stored rows, and cannot write them", async () => {
  const db = new DatabaseSync(":memory:");
  let tried: unknown;
  const app = createApp({
    doc,
    db,
    authenticate: async (_req, read) => {
      const user = await read((tx) => tx.User.find({ email: "a@example.com" })[0]);
      try {
        await read((tx) => tx.User.delete(user.id));
      } catch (err) {
        tried = err;
      }
      return { client: "web", id: user.id, role: "member" };
    },
    log: () => {},
    handlers: {},
  });
  await app.system((tx) => tx.User.create({ name: "A", email: "a@example.com" }));
  const reply = await app.call({
    method: "POST",
    path: "/views/note.list",
    headers: { "content-type": "application/json" },
    body: Buffer.from("{}"),
  });
  assert.equal(reply.status, 200);
  assert.match(String(tried), /authenticate cannot delete User/);
});

test("a clock that gives something else than a time with a zone is a mistake", async () => {
  for (const [given, stored] of [
    ["2027-03-01T08:00:00Z", "2027-03-01T08:00:00.000Z"],
    ["2027-03-01T09:00:00+01:00", "2027-03-01T08:00:00.000Z"],
  ] as const) {
    const app = createApp({
      doc,
      db: new DatabaseSync(":memory:"),
      authenticate: () => null,
      now: () => given,
      handlers: {},
    });
    assert.equal((await app.system((tx) => tx.Team.create({ name: "t" }))).created_at, stored);
  }
  const app = createApp({
    doc,
    db: new DatabaseSync(":memory:"),
    authenticate: () => null,
    now: () => "yesterday",
    handlers: {},
  });
  await assert.rejects(
    app.system((tx) => tx.Team.count()),
    /The clock "now" gave "yesterday"/,
  );
});

test("a port that is not set up is found when the application starts", () => {
  const withPort = {
    ...doc,
    ports: { Mail: { methods: { send: { input: {}, output: {} } } } },
  };
  const start = (ports?: Record<string, Record<string, () => void>>) =>
    createApp({
      doc: withPort,
      db: new DatabaseSync(":memory:"),
      authenticate: () => null,
      handlers: {},
      ports,
    });
  assert.throws(() => start(), /The port Mail\.send is not set up/);
  assert.throws(() => start({ Mail: {} }), /The port Mail\.send is not set up/);
  start({ Mail: { send() {} } });
});

test("a unique conflict names the field to the developer", async () => {
  const s = setup();
  await assert.rejects(
    s.app.system((tx) => tx.User.create({ name: "again", email: `${A}@example.com` })),
    (err: any) => {
      assert.equal(err.code, "UniqueConflict");
      // `detail` can be sent to anyone, and `message` is for the one who wrote the code.
      assert.equal(err.detail, "A value that must be unique is already in use.");
      assert.match(err.message, /User\.email: Is already in use\./);
      return true;
    },
  );
});

test("what authenticate returns is checked", async () => {
  for (const credentials of [
    "web",
    5,
    ["web"],
    { client: "web", id: "not a uuid", role: "member" },
  ]) {
    const app = createApp({
      doc,
      db: new DatabaseSync(":memory:"),
      authenticate: () => credentials as never,
      log: () => {},
      handlers: {},
    });
    const reply = await app.call({
      method: "POST",
      path: "/views/note.list",
      headers: { "content-type": "application/json" },
      body: Buffer.from("{}"),
    });
    assert.deepEqual([reply.status, (reply.json as any).code], [401, "Unauthorized"]);
  }
});

test("a database from another version of the document is refused, with what differs", () => {
  const start = (db: DatabaseSync) =>
    createApp({ doc, db, authenticate: () => null, log: () => {}, handlers: {} });
  const db = new DatabaseSync(":memory:");
  start(db);
  // The same database again is fine. One that has lost a table is not: that is no new table.
  start(db);
  db.exec(`DROP TABLE "Note"`);
  assert.throws(() => start(db), /had a table for Note, and it is not there now/);

  // One that nothing is recorded in, from before the record was there.
  db.exec(`DROP TABLE "Team"; DROP TABLE "_vard_schema";
    CREATE TABLE "Team" ("id" TEXT PRIMARY KEY, "name" INTEGER, "color" TEXT) STRICT;`);
  assert.throws(
    () => start(db),
    (err: Error) => {
      assert.match(err.message, /has no record of its service, and fits neither this service nor/);
      assert.match(err.message, /Team\.name is INTEGER in the database, and TEXT in the service\./);
      assert.match(err.message, /Team\.created_at is not in the database\./);
      assert.match(err.message, /Team\.color is in the database, and not in the service\./);
      return true;
    },
  );
  // Nothing was made on the way: the tables are as they were found.
  assert.equal(
    db
      .prepare(`SELECT count(*) AS n FROM sqlite_master WHERE name IN ('Note', '_vard_schema')`)
      .get()?.n,
    0,
  );
});

test("a row with a value that its enum no longer has stops the start, and is named", () => {
  const db = new DatabaseSync(":memory:");
  const start = () => createApp({ doc, db, authenticate: () => null, log: () => {}, handlers: {} });
  start();
  db.exec(`INSERT INTO "Note" ("id", "created_at", "updated_at", "version", "text", "kind")
    VALUES ('1', '${AT}', '${AT}', 1, 'loose', 'letter'), ('2', '${AT}', '${AT}', 1, 'loose', 'letter'),
           ('3', '${AT}', '${AT}', 1, 'loose', 'memo'), ('4', '${AT}', '${AT}', 1, 'loose', NULL)`);
  assert.throws(start, /Note\.kind is "letter" in 2 row\(s\), and Kind has no such value\./);
  db.exec(`UPDATE "Note" SET "kind" = 'draft' WHERE "kind" = 'letter'`);
  start();
});

test("a database that was changed by hand is one the service starts on, when it fits", () => {
  const service = (job: Record<string, any>) =>
    compile(
      defineService({
        service: { id: "jobs", name: "Jobs", version: "1.0.0" },
        clients: {
          web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        },
        roles: ["member"],
        entities: [
          entity("Job", {
            fields: job,
            visibility: { row: allow.authenticated(), open: ["title"] },
          }),
          entity("Part", {
            fields: { job_id: f.ref("Job") },
            visibility: { row: allow.authenticated(), open: ["job_id"] },
          }),
        ],
        views: [],
        commands: [],
      }),
    );
  const before = service({
    title: f.string(),
    note: f.string().nullable(),
    level: f.int().nullable(),
  });
  // A new field that must have a value, a field that is gone, and one that may no longer be null.
  const after = service({ title: f.string(), priority: f.int(), level: f.int() });
  const db = new DatabaseSync(":memory:");
  const start = (doc: typeof before) =>
    createApp({ doc, db, authenticate: () => null, log: () => {}, handlers: {} });
  start(before);
  db.exec(`INSERT INTO "Job" ("id", "created_at", "updated_at", "version", "title", "note", "level")
      VALUES ('j1', '${AT}', '${AT}', 1, 'One', 'old', NULL), ('j2', '${AT}', '${AT}', 1, 'Two', NULL, 3);
    INSERT INTO "Part" ("id", "created_at", "updated_at", "version", "job_id")
      VALUES ('p1', '${AT}', '${AT}', 1, 'j1')`);
  assert.throws(() => start(after), /Job\.priority must have a value, and 2 rows have none/);

  db.exec(`ALTER TABLE "Job" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE "Job" DROP COLUMN "note";`);
  assert.throws(
    () => start(after),
    (err: Error) => {
      assert.match(err.message, /Job\.level must have a value, and 1 row has none/);
      assert.doesNotMatch(err.message, /priority|note/);
      return true;
    },
  );

  // The table is made again under another name, and given its name last.
  const created = db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'Job'`).get()?.sql;
  const wanted = String(created)
    .replace(`"Job"`, `"Job_new"`)
    .replace(`"level" INTEGER`, `"level" INTEGER NOT NULL`);
  db.exec(`PRAGMA foreign_keys = OFF;
    BEGIN;
    ${wanted};
    INSERT INTO "Job_new" ("id", "created_at", "updated_at", "version", "created_by_id", "title", "priority", "level")
      SELECT "id", "created_at", "updated_at", "version", "created_by_id", "title", "priority", COALESCE("level", 1)
      FROM "Job";
    DROP TABLE "Job";
    ALTER TABLE "Job_new" RENAME TO "Job";`);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.exec(`COMMIT; PRAGMA foreign_keys = ON;`);

  start(after);
  const jobs = db.prepare(`SELECT "id", "priority", "level" FROM "Job" ORDER BY "id"`).all();
  assert.deepEqual(
    jobs.map((job) => ({ ...job })),
    [
      { id: "j1", priority: 0, level: 1 },
      { id: "j2", priority: 0, level: 3 },
    ],
  );
  // The rows that refer to the table still do, and to nothing else.
  assert.throws(
    () =>
      db.exec(`INSERT INTO "Part" ("id", "created_at", "updated_at", "version", "job_id")
        VALUES ('p2', '${AT}', '${AT}', 1, 'no such job')`),
    /FOREIGN KEY/,
  );
  db.exec(`INSERT INTO "Part" ("id", "created_at", "updated_at", "version", "job_id")
    VALUES ('p3', '${AT}', '${AT}', 1, 'j2')`);
});

test("a reference that points at nothing is named to the developer by its field", async () => {
  const db = new DatabaseSync(":memory:");
  const app = createApp({
    doc,
    db,
    authenticate: () => null,
    log: () => {},
    handlers: {},
  });
  const told = async (work: () => unknown) => {
    try {
      await work();
    } catch (err) {
      return (err as Error).message;
    }
    return "nothing was refused";
  };
  const made = await app.system((tx) => tx.Note.create({ text: "loose" }));
  assert.match(
    await told(() => app.system((tx) => tx.Note.create({ text: "loose", team_id: uuidv7() }))),
    /Note\.team_id: Points to nothing\./,
  );
  assert.match(
    await told(() => app.system((tx) => tx.Note.update(made.id, { parent_id: uuidv7() }))),
    /Note\.parent_id: Points to nothing\./,
  );
});

test("the input of a handler is an object as any other, also when a field is left out", async () => {
  const given = structuredClone(doc) as any;
  given.commands["team.add"].input.note = { type: "string", optional: true };
  const seen: unknown[] = [];
  let id = "";
  const app = createApp({
    doc: given,
    db: new DatabaseSync(":memory:"),
    handlers: {
      "team.add": (ctx: any) => {
        // biome-ignore lint/suspicious/noPrototypeBuiltins: a handler may ask in this way.
        seen.push(ctx.input, ctx.input.hasOwnProperty("note"));
      },
    } as any,
    authenticate: () => ({ client: "web", id, role: "member" }),
  });
  ({ id } = await app.system((tx: any) => tx.User.create({ name: "a", email: "a@example.com" })));
  for (const input of [{ name: "t", note: "x" }, { name: "t" }]) {
    const reply = await app.call({
      method: "POST",
      path: "/commands/team.add",
      headers: { "content-type": "application/json", "idempotency-key": uuidv7() },
      body: Buffer.from(JSON.stringify(input)),
    });
    assert.equal(reply.status, 200, JSON.stringify(reply.json));
  }
  assert.deepEqual(seen, [{ name: "t", note: "x" }, true, { name: "t" }, false]);
});

test("an input named constructor that is left out is not there for the handler", async () => {
  const given = structuredClone(doc) as any;
  given.commands["team.add"].input.constructor = { type: "string", optional: true };
  const seen: unknown[] = [];
  let id = "";
  const app = createApp({
    doc: given,
    db: new DatabaseSync(":memory:"),
    handlers: { "team.add": (ctx: any) => void seen.push(ctx.input.constructor) } as any,
    authenticate: () => ({ client: "web", id, role: "member" }),
  });
  ({ id } = await app.system((tx: any) => tx.User.create({ name: "a", email: "a@example.com" })));
  for (const more of [{ constructor: "Ada & Co" }, {}]) {
    const reply = await app.call({
      method: "POST",
      path: "/commands/team.add",
      headers: { "content-type": "application/json", "idempotency-key": uuidv7() },
      body: Buffer.from(JSON.stringify({ name: "t", ...more })),
    });
    assert.equal(reply.status, 200, JSON.stringify(reply.json));
  }
  assert.deepEqual(seen, ["Ada & Co", undefined]);
});

test("a field named constructor is stored, and left out when it is left out", async () => {
  const given = structuredClone(doc) as any;
  given.entities.Note.fields.constructor = { type: "string", nullable: true };
  const app = createApp({
    doc: given,
    db: new DatabaseSync(":memory:"),
    handlers: {} as any,
    authenticate: () => null,
  });
  const read = await app.system((tx: any) =>
    [{ constructor: "Ada & Co" }, {}].map(
      (more) => tx.Note.create({ text: "loose", ...more }).constructor,
    ),
  );
  assert.deepEqual(read, ["Ada & Co", null]);
  const fields = { constructor: { type: "string", optional: true } } as any;
  const now = "2027-03-01T09:00:00.000Z";
  assert.deepEqual(Object.keys(parseFields(given, fields, {}, now)), []);
  assert.equal(parseFields(given, fields, {}, now).constructor, undefined);
});
