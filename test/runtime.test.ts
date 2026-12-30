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
  return { db, note, post, logged };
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
