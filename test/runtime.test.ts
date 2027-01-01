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
  event,
  f,
  forbid,
  view,
  write,
} from "vard-spec";
import { createApp } from "../runtime/app.ts";
import { createApp as createStaffApp } from "./conformance/staff/gen/app.ts";

const Team = entity("Team", {
  fields: { name: f.string() },
  visibility: { row: allow.authenticated(), open: ["name"] },
});
const Note = entity("Note", {
  fields: {
    text: f.string(),
    owner_id: f.ref("User").nullable().onDelete("set_null"),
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
  const post = async (actor: string, path: string, body: unknown = {}) => {
    const reply = await app.call({
      method: "POST",
      path,
      headers: {
        "content-type": "application/json",
        actor: JSON.stringify({ client: "web", id: actor, role: "member" }),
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
  s.note("00000000-0000-7000-8000-000000000001", "kept", B, T);
  const removed = await s.post(A, "/commands/user.remove", { user_id: B });
  assert.equal(removed.status, 200);
  const row = s.db.prepare(`SELECT * FROM "Note"`).get()!;
  assert.deepEqual(
    [row.owner_id, row.version, row.updated_at],
    [null, 2, "2026-02-02T00:00:00.000Z"],
  );

  // A note that only has an owner cannot lose it.
  s.note("00000000-0000-7000-8000-000000000002", "needs owner", A, null);
  const stopped = await s.post(B, "/commands/user.remove", { user_id: A });
  assert.deepEqual([stopped.status, stopped.json.code], [422, "InvariantViolation"]);
  assert.equal(s.db.prepare(`SELECT count(*) AS n FROM "User"`).get()!.n, 1);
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
  const signedIn = createStaffApp({
    db: new DatabaseSync(":memory:"),
    authenticate: () => ({ client: "web", id: A, role: "hr" }),
    log: () => {},
  });
  const post = (body: unknown) =>
    signedIn.call({
      method: "POST",
      path: "/views/employee.list",
      headers: { "content-type": "application/json", "vard-client": "web" },
      body: Buffer.from(JSON.stringify(body)),
    });
  for (const [body, field, message] of [
    [{ params: null }, "params", "Must be an object."],
    [{ count: "true" }, "count", "Must be true or false."],
  ] as const) {
    const reply = await post(body);
    assert.equal(reply.status, 422, JSON.stringify(reply.json));
    assert.deepEqual((reply.json as any).errors, [{ field, message }]);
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
    authenticate: () => ({ client: "web", id: A, role: "hr" }),
    log: () => {},
  });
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

test("a caller who is not a stored User is told so, and the log says why", async () => {
  const s = setup();
  const stranger = "00000000-0000-7000-8000-0000000000ff";
  const reply = await s.post(stranger, "/commands/team.add", { name: "new" });
  assert.deepEqual([reply.status, reply.json.code], [422, "ReferenceViolation"]);
  assert.equal(reply.json.detail, "The caller is not a stored user.");
  assert.match(s.logged.join("\n"), /is not a row in User/);
  assert.equal((await s.post(A, "/commands/team.add", { name: "new" })).status, 200);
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
  // The same database again is fine, and so is one where a table is not made yet.
  start(db);
  db.exec(`DROP TABLE "Note"`);
  start(db);

  db.exec(`DROP TABLE "Note"; DROP TABLE "Team";
    CREATE TABLE "Team" ("id" TEXT PRIMARY KEY, "name" INTEGER, "color" TEXT) STRICT;`);
  assert.throws(
    () => start(db),
    (err: Error) => {
      assert.match(err.message, /made from another version of the document/);
      assert.match(
        err.message,
        /Team\.name is INTEGER in the database, and TEXT in the document\./,
      );
      assert.match(err.message, /Team\.name can be empty in the database, and cannot in the/);
      assert.match(err.message, /Team\.created_at is not in the database\./);
      assert.match(err.message, /Team\.color is in the database, and not in the document\./);
      return true;
    },
  );
  // Nothing was made on the way: the tables are as they were found.
  assert.equal(
    db.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE name = 'Note'`).get()?.n,
    0,
  );
});
