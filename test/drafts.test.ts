// The drafts of handlers and tests, from a service with the rules that real apps have. Where the
// document says everything, the draft of the test passes as it is written, so the test here runs
// them without the mark that lets them fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  allow,
  choiceSet,
  command,
  compile,
  defineService,
  e,
  entity,
  enumType,
  f,
  forbid,
  hasMany,
  write,
} from "vard-spec";
import { handlerNotes, writeApp } from "../src/cli.ts";
import { handlerDraft } from "../src/drafts.ts";
import { generate, handlerPath, testPath } from "../src/generate.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

const UserRole = enumType("UserRole", ["tenant", "manager", "owner"]);
const Status = enumType("Status", ["open", "closed"]);
const tag = choiceSet("tag", { managed_by_roles: ["owner"] });
const staff = allow.role("manager", "owner");

const User = entity("User", {
  fields: {
    name: f.string(),
    email: f.email().unique(),
    role: f.enum(UserRole).default("tenant"),
    leader_id: f.ref("User").nullable(),
  },
  visibility: { row: allow.authenticated(), open: ["name"] },
});
const Property = entity("Property", {
  fields: {
    name: f.string(),
    manager_id: f.ref("User").nullable(),
    closed: f.bool().default(true),
  },
  relations: { members: hasMany("Member", "property_id") },
  visibility: {
    row: allow.any(allow.role("owner"), allow.owner("manager_id")),
    open: ["name"],
  },
});
const Member = entity("Member", {
  fields: { property_id: f.ref(Property), user_id: f.ref("User"), active: f.bool().default(false) },
  visibility: { row: allow.authenticated(), open: [] },
});
const Unit = entity("Unit", {
  fields: { property_id: f.ref(Property).nullable(), number: f.string() },
  visibility: { row: allow.authenticated(), open: ["number"] },
});
const Case = entity("Case", {
  fields: {
    unit_id: f.ref(Unit),
    title: f.string(),
    status: f.enum(Status).default("closed"),
    handler_id: f.ref("User").nullable(),
  },
  visibility: {
    // Through two relations, as in an app where a manager sees the cases of their properties.
    row: allow.any(
      allow.owner(),
      allow.all(
        allow.role("manager"),
        allow.where(
          e.exists("row.unit.property", "p", (p) =>
            e.and(e.eq(p.manager_id, "actor.id"), e.eq(p.closed, false)),
          ),
        ),
      ),
    ),
    open: ["version", "title"],
  },
});
const Ticket = entity("Ticket", {
  fields: { code: f.string().length(16, 16).unique(), used: f.bool().default(false) },
  visibility: { row: allow.authenticated(), open: ["used"] },
});
const Label = entity("Label", {
  fields: { ticket_id: f.ref(Ticket), tag_id: f.choice(tag) },
  visibility: { row: allow.authenticated(), open: [] },
});
const MenuPlan = entity("MenuPlan", {
  fields: { title: f.string(), starts_on: f.date() },
  visibility: { row: allow.authenticated(), open: ["title"] },
});
const Booking = entity("Booking", {
  fields: {
    title: f.string(),
    status: f.enum(Status).default("closed"),
    from_on: f.date(),
    to_on: f.date(),
    seats: f.int().min(1).max(8),
    paid_at: f.timestamp().nullable(),
  },
  relations: { tickets: hasMany("Seat", "booking_id") },
  invariants: { ends_after: e.gt("row.to_on", "row.from_on") },
  visibility: { row: allow.authenticated(), open: ["title"] },
});
const Seat = entity("Seat", {
  fields: { booking_id: f.ref(Booking), taken: f.bool().default(true) },
  visibility: { row: allow.authenticated(), open: [] },
});

const Slot = entity("Slot", {
  fields: { starts_at: f.timestamp(), ends_at: f.timestamp(), closes_at: f.timestamp().nullable() },
  invariants: {
    ends_after: e.gt("row.ends_at", "row.starts_at"),
    closes_after: e.gt("row.closes_at", "row.ends_at"),
  },
  visibility: { row: allow.authenticated(), open: [] },
});

const viaProperty = (path: "target.unit.property") =>
  allow.where(e.exists(path, "p", (p) => e.eq("actor.id", p.manager_id)));

const doc = compile(
  defineService({
    service: { id: "drafts", name: "Drafts", version: "0.1.0", time_zone: "Europe/Oslo" },
    clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
    roles: ["tenant", "manager", "owner"],
    types: [UserRole, Status],
    choice_sets: [tag],
    entities: [User, Property, Member, Unit, Case, Ticket, Label, MenuPlan, Booking, Seat, Slot],
    views: [],
    commands: [
      // The manager of the property of the unit of the case.
      command("case.rename", {
        access: {
          permit: allow.all(allow.role("manager"), viaProperty("target.unit.property")),
          forbid: forbid.where(e.neq("target.status", "open")),
        },
        input: { case_id: f.ref(Case), title: f.string() },
        target: { entity: Case, by: "case_id" },
        writes: [write.update(Case, "title")],
      }),
      // Not one's own: the row is made by someone else.
      command("case.approve", {
        access: { permit: staff, forbid: forbid.owner() },
        input: { case_id: f.ref(Case), status: f.enum(Status) },
        target: { entity: Case, by: "case_id" },
        writes: [write.update(Case, "status")],
      }),
      // The same, with a field that can be empty: an empty one refuses too.
      command("case.close", {
        access: { permit: allow.role("manager"), forbid: forbid.owner("handler_id") },
        input: { case_id: f.ref(Case), status: f.enum(Status) },
        target: { entity: Case, by: "case_id", allow_hidden: true },
        writes: [write.update(Case, "status")],
      }),
      // One who is an active member, which is a row of its own.
      command("property.rename", {
        access: allow.where(
          e.exists("target.members", "m", (m) =>
            e.and(e.eq(m.user_id, "actor.id"), e.eq(m.active, true)),
          ),
        ),
        input: { property_id: f.ref(Property), name: f.string() },
        target: { entity: Property, by: "property_id" },
        writes: [write.update(Property, "name")],
      }),
      // The one who leads the user, who is then not the user.
      command("user.rename", {
        access: allow.owner("leader_id"),
        input: { user_id: f.ref(User), name: f.string() },
        target: { entity: User, by: "user_id" },
        writes: [write.update(User, "name")],
      }),
      command("user.promote", {
        access: { permit: allow.role("owner"), forbid: forbid.self() },
        input: { user_id: f.ref(User), role: f.enum(UserRole) },
        target: { entity: User, by: "user_id" },
        writes: [write.update(User, "role")],
      }),
      command("ticket.checkIn", {
        access: staff,
        input: { code: f.string(), used: f.bool() },
        target: { entity: Ticket, by: "code", field: "code" },
        writes: [write.update(Ticket, "used")],
      }),
      command("ticket.setTags", {
        access: staff,
        input: { ticket_id: f.ref(Ticket), tag_ids: f.choice(tag).array() },
        target: { entity: Ticket, by: "ticket_id" },
        writes: [write.create(Label, "ticket_id", "tag_id")],
      }),
      command("plan.create", {
        access: staff,
        input: { title: f.string(), starts_on: f.date() },
        output: { plan_id: f.uuid() },
        writes: [write.create(MenuPlan, "title", "starts_on")],
      }),
      // Stopped by the state of the row, by the day, and by what is sent.
      command("booking.move", {
        access: staff,
        input: {
          booking_id: f.ref(Booking),
          from_on: f.date(),
          to_on: f.date(),
          seats: f.int().min(1).max(8),
        },
        target: { entity: Booking, by: "booking_id" },
        errors: {
          Begun: { status: 409, when: e.lte("target.from_on", "request.today") },
          Closed: { status: 409, when: e.neq("target.status", "open") },
          Paid: { status: 409, when: e.notNull("target.paid_at") },
          TooSoon: { status: 422, when: e.lt("input.from_on", e.today(7)) },
          TooLate: { status: 422, when: e.gt("input.to_on", e.today(30)) },
          WrongOrder: { status: 422, when: e.lte("input.to_on", "input.from_on") },
          Fewer: { status: 409, when: e.lte("input.seats", "target.seats") },
          Taken: {
            status: 409,
            when: e.exists("target.tickets", "s", (s) => e.eq(s.taken, true)),
          },
        },
        writes: [write.update(Booking, "from_on", "to_on", "seats")],
      }),
      command("booking.expire", {
        clients: [],
        access: allow.authenticated(),
        input: { booking_id: f.ref(Booking), status: f.enum(Status) },
        target: { entity: Booking, by: "booking_id" },
        errors: {
          NotDue: {
            status: 409,
            when: e.or(e.isNull("target.paid_at"), e.gt("target.paid_at", "request.now")),
          },
        },
        writes: [write.update(Booking, "status")],
      }),
      // An invariant that compares two inputs, and one input with what is stored.
      command("slot.create", {
        access: staff,
        input: { starts_at: f.timestamp(), ends_at: f.timestamp() },
        output: { slot_id: f.uuid() },
        writes: [write.create(Slot, "starts_at", "ends_at")],
      }),
      command("slot.extend", {
        access: staff,
        input: { slot_id: f.ref(Slot), ends_at: f.timestamp(), closes_at: f.timestamp() },
        target: { entity: Slot, by: "slot_id" },
        writes: [write.update(Slot, "ends_at", "closes_at")],
      }),
      // One output that is known, and one that is not.
      command("plan.count", {
        access: staff,
        input: { title: f.string(), starts_on: f.date() },
        output: { total: f.int(), plan_id: f.uuid() },
        writes: [write.create(MenuPlan, "title", "starts_on")],
      }),
      // The id of something else, which nothing in the command gives.
      command("plan.copy", {
        access: staff,
        input: { title: f.string(), starts_on: f.date() },
        output: { ticket_id: f.uuid() },
        writes: [write.create(MenuPlan, "title", "starts_on")],
      }),
    ],
  }),
);

test("a plain create is a whole handler, also when its output has a name of its own", () => {
  const { once } = generate(doc);
  const create = once[handlerPath("plan.create")]!;
  assert.match(create, /const menuPlanRow = ctx\.tx\.MenuPlan\.create\(/);
  assert.match(create, /return \{\n {4}plan_id: menuPlanRow\.id,\n/);
  // The name of another entity is never taken for the one that is made.
  assert.match(
    once[handlerPath("plan.copy")]!,
    /nothing says where the output ticket_id comes from/,
  );
});

test("an output that nothing gives leaves the rest of the handler as it was worked out", () => {
  const draft = handlerDraft(doc, "plan.count");
  assert.match(draft, /\n {2}const menuPlanRow = ctx\.tx\.MenuPlan\.create\(\{\n {4}title: ctx/);
  // Only the output that is not known is named, and the one that is has its value.
  assert.match(draft, /nothing says where the output total comes from\./);
  assert.match(draft, /\/\/ {3}total: \.\.\.,\n {2}\/\/ {3}plan_id: menuPlanRow\.id,\n/);
  // It cannot be taken for a handler that is done: "vard-app production" looks for these words.
  assert.match(
    draft,
    /\n {2}throw new Error\("The output total of plan\.count is not written yet\."\);/,
  );
});

test("the draft of a test reads the rules, the target and the options of its command", () => {
  const { alongside } = generate(doc, { scaffold: true });
  const draft = (name: string) => alongside[testPath(name)]!.text;
  const rename = draft("case.rename");
  assert.match(rename, /t\.seed\("User", \{[^}]*role: "manager",/);
  assert.match(rename, /t\.seed\("Property", \{[^}]*manager_id: userRow\.id,/);
  assert.match(rename, /t\.seed\("Unit", \{[^}]*property_id: propertyRow\.id,/);
  assert.match(rename, /t\.seed\("Case", \{[^}]*status: "open",/);
  assert.match(rename, /role: "manager", client: "web"/);
  assert.match(draft("case.approve"), /t\.seed\("Case", \{[^}]*created_by_id: otherUserRow\.id,/);
  assert.match(draft("case.close"), /t\.seed\("Case", \{[^}]*handler_id: otherUserRow\.id,/);
  assert.match(draft("ticket.checkIn"), /\n {6}code: ticketRow\.code,\n/);
  assert.match(draft("ticket.setTags"), /\n {6}tag_ids: \[tagOption\],\n/);
  // A rule that is not read is said, and only then.
  assert.doesNotMatch(rename, /could not be read in full/);
  const unread = structuredClone(doc);
  unread.commands["case.rename"]!.access.forbid = [
    { op: "lt", left: { var: "target.created_at" }, right: { var: "request.now" } },
  ];
  assert.match(
    generate(unread, { scaffold: true }).alongside[testPath("case.rename")]!.text,
    /could not be read in full/,
  );
});

test("the draft of a test gives rows and input that no error with a condition stops", () => {
  const { alongside } = generate(doc, { scaffold: true });
  const move = alongside[testPath("booking.move")]!.text;
  assert.match(move, /createTestApp\(\{ now: \(\) => "2026-01-01T12:00:00\.000Z" \}\)/);
  assert.match(
    move,
    /t\.seed\("Booking", \{[^}]*status: "open",[^}]*from_on: "2026-01-02",[^}]*to_on: "2026-01-03",/,
  );
  assert.doesNotMatch(move, /could not be read in full/);
  assert.doesNotMatch(alongside[testPath("plan.create")]!.text, /now:/);
  // Two that can never both be false are left to the person, and the rules of access are still read.
  const never = structuredClone(doc);
  never.commands["booking.move"]!.errors!.Open = {
    status: 409,
    when: { op: "eq", left: { var: "target.status" }, right: { lit: "open" } },
  };
  const draft = generate(never, { scaffold: true }).alongside[testPath("booking.move")]!.text;
  assert.match(draft, /could not be read in full/);
  assert.match(draft, /role: "manager", client: "web"/);
});

test("the drafts compile, and pass as they are when the document says everything", () => {
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-"));
  try {
    writeApp(out, generate(doc, { scaffold: true }));
    const tsc = spawnSync(
      process.execPath,
      [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", out],
      { encoding: "utf8" },
    );
    assert.equal(tsc.status, 0, tsc.stdout);

    const files = readdirSync(join(out, "test")).map((file) => join(out, "test", file));
    for (const file of files) {
      writeFileSync(file, readFileSync(file, "utf8").replace(/\{ todo: "[^"]*" \}, /, ""));
    }
    const run = spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", "--test", "--test-reporter=tap", ...files],
      { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
    );
    const passed = [...run.stdout.matchAll(/^ok \d+ - (\w+\.\w+)$/gm)].map(([, name]) => name);
    // Three have handlers that are not finished, since nothing says what they do.
    const unfinished = ["plan.copy", "plan.count", "ticket.setTags"];
    const finished = Object.keys(doc.commands).filter((name) => !unfinished.includes(name));
    assert.deepEqual(passed.sort(), finished.sort(), run.stdout);
  } finally {
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("an error with a condition is the work of the service, and not of the draft", () => {
  const at = join(root, "test/conformance/planner");
  const doc = JSON.parse(readFileSync(join(at, "vard.json"), "utf8"));
  const close = handlerDraft(doc, "project.close");
  assert.match(close, /fails with HasOpenTasks/);
  assert.match(close, /So is what HasOpenTasks is about: the service stops with it by itself\./);
  assert.doesNotMatch(close, /ctx\.fail/);
  // One that only the handler can stop with is still a line to finish.
  assert.match(handlerDraft(doc, "probe.outside"), /ctx\.fail\("OutsideDown"/);
  // A list that may be left out does not keep the draft from being written.
  assert.match(handlerDraft(doc, "task.create"), /tags: ctx\.input\.tags/);
  // And nobody is told that a handler never uses such an error.
  assert.deepEqual(handlerNotes(at, doc), []);
});
