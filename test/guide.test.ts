// What the AGENTS.md of an app says in "Easy to guess wrong" is what the runtime does. Each of
// these fails without an error when it is guessed wrong, so the guide must stay true.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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
  f,
  forbid,
  hasMany,
  view,
  write,
} from "vard-spec";
import { createApp } from "../runtime/app.ts";
import { appGuide } from "../src/guide.ts";

const Severity = enumType("Severity", ["low", "medium", "high", "critical"]);
const Person = entity("Person", {
  fields: { name: f.string(), boss: f.string().nullable() },
  visibility: { row: allow.authenticated(), open: ["name"], fields: { boss: allow.role("hr") } },
});
const Case = entity("Case", {
  fields: { severity: f.enum(Severity), person_id: f.ref(Person), closed: f.bool().default(false) },
  visibility: {
    // Over the hidden field of the person: a policy reads the stored row.
    row: allow.where(e.exists("row.person", "p", (p) => e.eq(p.boss, "Anna"))),
    open: ["severity", "closed"],
  },
});
const doc = compile(
  defineService({
    service: { id: "guide", name: "Guide", version: "1.0.0" },
    clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
    roles: ["member", "hr"],
    types: [Severity],
    entities: [Person, Case],
    views: [
      view("person.list", { from: Person, fields: ["id", "name", "boss"] }),
      view("person.mine", { from: Person, fields: ["id"], where: e.eq("row.boss", "Anna") }),
      view("case.list", { from: Case, fields: ["severity"], sort_by: ["severity"] }),
    ],
    commands: [
      command("case.close", {
        access: {
          permit: allow.authenticated(),
          forbid: forbid.where(e.eq("target.closed", true)),
        },
        input: { case_id: f.ref(Case) },
        target: { entity: Case, by: "case_id" },
      }),
    ],
  }),
);

/** Whether the guide has this row: the guess, and a part of what is true. */
function says(guess: string, truth: string) {
  const row = appGuide("x")
    .split("\n")
    .find((line) => line.startsWith(`| ${guess}`));
  assert.ok(row, `the guide has no row for: ${guess}`);
  assert.ok(row.includes(truth), `${row} does not say: ${truth}`);
}

test("the guide says what a guess gets wrong without an error", async () => {
  let id = "";
  let role = "member";
  const app = createApp({
    doc,
    db: new DatabaseSync(":memory:"),
    authenticate: () => ({ client: "web", id, role }),
    handlers: { "case.close": () => {} },
    log: () => {},
  });
  const post = async (path: string, body: unknown = {}) => {
    const headers = { "content-type": "application/json" };
    const bytes = Buffer.from(JSON.stringify(body));
    return (await app.call({ method: "POST", path, headers, body: bytes })).json as any;
  };
  const closed = await app.system((tx) => {
    id = tx.User.create({ name: "Anna", email: "anna@example.com" }).id;
    const person = tx.Person.create({ name: "Bo", boss: "Anna" });
    for (const severity of ["low", "medium", "high", "critical"]) {
      tx.Case.create({ severity, person_id: person.id });
    }
    return tx.Case.create({ severity: "low", person_id: person.id, closed: true });
  });

  const [hidden] = (await post("/views/person.list")).items;
  assert.equal("boss" in hidden, false);
  says("A field the caller may not read comes as `null`", "It is missing from the row");

  // The same question: in a policy it finds the rows, and in a view it finds nothing.
  assert.equal((await post("/views/case.list")).items.length, 5);
  assert.deepEqual((await post("/views/person.mine")).items, []);
  role = "hr";
  assert.equal((await post("/views/person.mine")).items.length, 1);
  says("The `where` of a view reads every row", "the list is empty without a word");

  const sorted = await post("/views/case.list", { sort_by: [{ field: "severity", dir: "asc" }] });
  assert.deepEqual(
    sorted.items.map((item: any) => item.severity),
    ["low", "low", "medium", "high", "critical"],
  );
  says("An enum is sorted as a text", "from the lowest to the highest");

  assert.equal((await post("/views/case.list", { sort_by: [{ field: "severity" }] })).status, 422);
  says('`sort_by: [{ field: "name" }]` sorts a view', "A request must say `dir` too");

  const refused = await post("/commands/case.close", { case_id: closed.id });
  assert.deepEqual([refused.code, refused.detail], ["Forbidden", "You cannot do this."]);
  says("`forbid` can say why", "one fixed text");

  const wrong = defineService({
    service: { id: "wrong", name: "Wrong", version: "1.0.0" },
    clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
    roles: ["member"],
    entities: [
      entity("Line", {
        fields: { total: f.decimal(2).min("0").default("0") },
        visibility: { row: allow.authenticated(), open: ["total"] },
      }),
    ],
    views: [],
    commands: [],
  });
  const problems = validate(compile(wrong)).errors.map((error) => error.message);
  assert.deepEqual(problems, ['Write it as "0.00".']);
  says('`f.decimal(2).default("0")`', "A default has all its decimals");
});

test("the guide says what a guess about totals, days and conditions gets wrong", async () => {
  const Status = enumType("JobStatus", ["planned", "started", "done"]);
  const Van = entity("Van", {
    fields: { name: f.string() },
    relations: {
      jobs: hasMany("Job", "van_id"),
      // The same rows once more, for another count of them.
      open_jobs: hasMany("Job", "van_id"),
    },
    visibility: { row: allow.authenticated(), open: ["name"] },
  });
  const Job = entity("Job", {
    fields: {
      van_id: f.ref(Van),
      driver_id: f.ref("User"),
      status: f.enum(Status).default("planned"),
      km: f.int(),
      ends_at: f.timestamp(),
    },
    visibility: {
      row: allow.any(allow.owner("driver_id"), allow.role("boss")),
      open: ["van_id", "status", "km"],
    },
  });
  const totals = { jobs: { op: "count" }, km_sum: { op: "sum", field: "km" } } as const;
  const service = (extra: object = totals) =>
    compile(
      defineService({
        service: { id: "vans", name: "Vans", version: "1.0.0", time_zone: "Europe/Oslo" },
        clients: {
          web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        },
        roles: ["driver", "boss"],
        types: [Status],
        entities: [Van, Job],
        views: [
          view("job.totals", { from: Job, fields: ["status"], totals: extra as typeof totals }),
          view("van.list", {
            from: Van,
            fields: ["name"],
            include: {
              jobs: { fields: [], totals },
              open_jobs: {
                fields: [],
                totals: { number_open: { op: "count" } },
                where: e.neq("row.status", "done"),
              },
            },
          }),
        ],
        commands: [
          command("job.start", {
            access: allow.authenticated(),
            input: { job_id: f.ref(Job), before: f.date().optional() },
            target: { entity: Job, by: "job_id" },
            output: { day: f.date() },
            errors: {
              WrongStatus: { status: 409, when: e.neq("target.status", "planned") },
              VanBusy: {
                status: 409,
                when: e.exists("target.van.jobs", "j", (j) => e.eq(j.status, "started")),
              },
              // Without e.notNull, which is the mistake.
              TooLate: { status: 422, when: e.lt("input.before", "request.today") },
            },
            writes: [write.update(Job, "status")],
          }),
        ],
      }),
    );
  const actor = { client: "web", id: "", role: "boss" };
  const app = createApp({
    doc: service(),
    db: new DatabaseSync(":memory:"),
    authenticate: () => actor,
    // Half past midnight in Norway, and the day before in UTC.
    now: () => "2027-06-30T22:30:00.000Z",
    handlers: { "job.start": (ctx: any) => ({ day: ctx.dayOf(ctx.target.ends_at) }) },
    log: () => {},
  });
  const post = async (path: string, body: unknown = {}) => {
    const headers = { "content-type": "application/json" };
    const bytes = Buffer.from(JSON.stringify(body));
    return (await app.call({ method: "POST", path, headers, body: bytes })).json as any;
  };
  const { anna, started, planned } = await app.system((tx) => {
    const user = (name: string) => tx.User.create({ name, email: `${name}@example.com` }).id;
    const [anna, bo] = [user("anna"), user("bo")];
    const van = tx.Van.create({ name: "One" }).id;
    tx.Van.create({ name: "Two" });
    const ends_at = "2027-07-31T22:30:00.000Z";
    const job = (driver_id: string, status: string, km: number, van_id = van) =>
      tx.Job.create({ van_id, driver_id, status, km, ends_at }).id;
    const started = job(anna, "started", 10);
    job(bo, "started", 20);
    return { anna, started, planned: job(anna, "planned", 1, tx.Van.create({ name: "X" }).id) };
  });
  actor.id = anna;

  // Nothing is done, so there is no group for it, and an include without rows is there all the same.
  const groups = async () =>
    (await post("/views/job.totals")).items.map((row: any) => [row.status, row.jobs, row.km_sum]);
  assert.deepEqual(await groups(), [
    ["planned", 1, 1],
    ["started", 2, 30],
  ]);
  const vans = (await post("/views/van.list")).items;
  assert.deepEqual(
    vans.find((van: any) => van.name === "Two"),
    { name: "Two", jobs: { jobs: 0, km_sum: 0 }, open_jobs: { number_open: 0 } },
  );
  says("Every group is there, also one with no rows", "is always there, with `0`");
  says("A total can have a `where`", "two relations with the same foreign key");

  actor.role = "driver";
  assert.deepEqual(await groups(), [
    ["planned", 1, 1],
    ["started", 1, 10],
  ]);
  says("A total is the same for everyone", "nothing says that it is not all");

  // The job that is started is the one that keeps the van busy, and V is before W.
  const later = { before: "2027-07-02" };
  const busy = await post("/commands/job.start", { job_id: started, ...later });
  assert.deepEqual(
    [busy.code, busy.detail],
    ["VanBusy", "This is not possible as things are now."],
  );
  says("The errors are tried in the order they are written", "first in the alphabet");
  says("An error with a `when` can say what was wrong", busy.detail);

  assert.equal((await post("/commands/job.start", { job_id: planned })).code, "TooLate");
  says("An error with a `when` stops only when", 'e.notNull("input.ends_on")');
  assert.ok(validate(service()).warnings.some((one) => one.code === "NULLABLE_IN_FORBID"));

  // The day before is over in Norway, and the job ends on the first of the next month there.
  const before = { job_id: planned, before: "2027-06-30" };
  assert.equal((await post("/commands/job.start", before)).code, "TooLate");
  const done = await post("/commands/job.start", { job_id: planned, ...later });
  assert.deepEqual(done.data, { day: "2027-08-01" });
  says("`ctx.now.slice(0, 10)` is today", "`ctx.dayOf(row.ends_at)`");

  const named = validate(service({ km: { op: "sum", field: "km" } })).errors;
  assert.deepEqual(
    named.map((error) => error.code),
    ["NAME_COLLISION"],
  );
  says("A total can have the name of the field it sums", "NAME_COLLISION");
});

test("the guide says what a guess about what comes in and is stored gets wrong", async () => {
  const Room = entity("Room", {
    fields: { name: f.string(), email: f.email().unique(), extra: f.json().nullable() },
    visibility: { row: allow.authenticated(), open: ["name"] },
  });
  const Visit = entity("Visit", {
    fields: { room_id: f.ref(Room) },
    visibility: { row: allow.authenticated(), open: [] },
  });
  const rooms = compile(
    defineService({
      service: { id: "rooms", name: "Rooms", version: "1.0.0" },
      clients: {
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
      },
      roles: ["member"],
      entities: [Room, Visit],
      views: [view("room.list", { from: Room, fields: ["id"] })],
      commands: [
        command("room.create", {
          access: allow.authenticated(),
          input: { email: f.email(), more: f.json() },
          writes: [write.create(Room, "name", "email", "extra")],
        }),
        command("visit.create", {
          access: allow.authenticated(),
          input: { room_id: f.ref(Room) },
          writes: [write.create(Visit, "room_id")],
        }),
      ],
    }),
  );
  let id = "";
  const ran: string[] = [];
  const app = createApp({
    doc: rooms,
    db: new DatabaseSync(":memory:"),
    authenticate: () => ({ client: "web", id, role: "member" }),
    handlers: {
      "room.create": ({ tx, input }: any) => {
        ran.push("room.create");
        tx.Room.create({ name: "x", email: input.email, ...input.more });
      },
      "visit.create": ({ tx, input }: any) => {
        ran.push("visit.create");
        tx.Visit.create({ room_id: input.room_id });
      },
    },
    log: () => {},
  });
  await app.system((tx) => {
    id = tx.User.create({ name: "Anna", email: "anna@example.com" }).id;
  });
  const run = async (command: string, body: unknown) => {
    const headers = { "content-type": "application/json" };
    const bytes = Buffer.from(JSON.stringify(body));
    const path = `/commands/${command}`;
    const answer = await app.call({ method: "POST", path, headers, body: bytes });
    return [answer.status, (answer.json as any).code];
  };
  assert.equal((await run("room.create", { email: "ada@example.com", more: {} }))[0], 200);
  assert.equal((await run("room.create", { email: "Ada@example.com", more: {} }))[0], 200);
  assert.deepEqual(await run("room.create", { email: "ada@example.com", more: {} }), [
    409,
    "UniqueConflict",
  ]);
  says("`.unique()` on an email sees", "ctx.input.email.toLowerCase()");

  const nowhere = "019b0000-0000-7000-8000-000000000000";
  assert.deepEqual(await run("visit.create", { room_id: nowhere }), [422, "ReferenceViolation"]);
  assert.equal(ran.at(-1), "visit.create");
  says("A reference in an input is checked", "the answer is then `ReferenceViolation`");

  const more = { no_such_field: 1 };
  assert.deepEqual(await run("room.create", { email: "b@example.com", more }), [
    500,
    "InternalError",
  ]);
  assert.equal((await run("room.create", { email: "c@example.com", more: { name: 5 } }))[0], 422);
  says("A `json` input has the shape", "`InternalError`");
});

/** The steps that people write, as a text numbers them. */
const written = (text: string) => [
  ...new Set([...text.matchAll(/\*\*Step (\d)\b/g)].map(([, step]) => step)),
];

test("the steps have the same numbers in everything that is written about them", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.deepEqual(written(appGuide("x")), ["1", "4", "5", "8"]);
  const start = read("docs/workflow.md").split("## The two languages")[0]!;
  assert.deepEqual(written(start), ["1", "4", "5", "8"]);
  const rows = [
    ...read("README.md").matchAll(/^\| (\d) \| .*`(?:service\.vard|src\/handlers|inter|web)/gm),
  ];
  assert.deepEqual(
    rows.map(([, step]) => step),
    ["1", "4", "5", "8"],
  );
  // What they point to is there.
  for (const text of [appGuide("x"), appGuide("x", true), read("README.md")]) {
    for (const [, path] of text.matchAll(
      /`node_modules\/(vard-(?:spec|ui-spec|format|ui-format)\/[\w./-]+\.md)`/g,
    )) {
      assert.ok(read(`node_modules/${path}`).length, path);
    }
  }
});

test("the guide has what an author needs in the order it is needed, and says it once", () => {
  const guide = appGuide("x");
  const headings = [...guide.matchAll(/^## (.*)$/gm)].map(([, heading]) => heading);
  assert.deepEqual(headings, [
    "The commands",
    "The files",
    "The order",
    "Changing the small app into yours",
    "How to write",
    "Signing in, and calling the service",
    "Easy to guess wrong",
    "Before others use the app",
    "When the app is in use",
    "Rules",
  ]);
  const sentences = guide
    .split("\n")
    .flatMap((line) => line.split(/(?<=[.:|]) /))
    .map((sentence) => sentence.replace(/^[-\d.|\s]+/, ""))
    .filter((sentence) => sentence.length > 50);
  const twice = sentences.filter((sentence, i) => sentences.indexOf(sentence) !== i);
  assert.deepEqual(twice, []);
  // What is gone from the code is gone from what people read.
  const docs = new URL("../docs/", import.meta.url);
  const read = (path: URL) => readFileSync(path, "utf8");
  for (const [name, text] of [
    ["AGENTS.md of an app", guide],
    ["README.md", read(new URL("../README.md", import.meta.url))],
    ...readdirSync(docs)
      .filter((name) => !/lessons|roadmap/.test(name))
      .map((name) => [name, read(new URL(name, docs))]),
  ] as [string, string][]) {
    assert.doesNotMatch(text, /commandTimeout|unhandled_rejection|prepareDatabase/, name);
  }
});

test("every event that the page on running an app names is one that the log has", () => {
  const page = readFileSync(new URL("../docs/production.md", import.meta.url), "utf8");
  const table = page.slice(page.indexOf("| Event | What it means"));
  const rows = table.slice(0, table.indexOf("\n\n")).split("\n").slice(2);
  const named = rows.flatMap((row) =>
    [...row.split("|")[1]!.matchAll(/`(\w+)`/g)].map(([, name]) => name!),
  );
  assert.ok(named.length > 10);
  const code = ["../runtime/", "../src/"]
    .flatMap((folder) =>
      readdirSync(new URL(folder, import.meta.url)).map((name) =>
        readFileSync(new URL(folder + name, import.meta.url), "utf8"),
      ),
    )
    .join("\n")
    .replace(/^\s*(\*|\/\/).*$/gm, "");
  for (const name of named) assert.ok(code.includes(`"${name}"`), name);
});

test("every component that the guide names is there, and so are the pages it points to", () => {
  const guide = appGuide("x");
  const part = guide.slice(guide.indexOf("### Which component"), guide.indexOf("### Ports"));
  const [of, own] = part.split("What the interface cannot say");
  const lib = readFileSync(new URL("../ui-react/components.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../docs/components.md", import.meta.url), "utf8");
  const names = [...own!.matchAll(/`((?:use)?[A-Z]\w+)`/g)].map(([, name]) => name!);
  assert.ok(names.length > 15);
  // `App` is the generated one.
  for (const name of names.filter((name) => name !== "App")) {
    assert.match(lib, new RegExp(`\\b${name}\\b`), name);
    assert.match(page, new RegExp(`\\b${name}\\b`), name);
  }
  const spec = readFileSync(
    new URL("../node_modules/vard-ui-spec/api.txt", import.meta.url),
    "utf8",
  );
  const words = [...of!.matchAll(/`ui\.(\w+)`/g)].map(([, name]) => name!);
  assert.deepEqual(words, ["list", "detail", "form", "action", "choiceSet"]);
  for (const word of [...words, "me", "today", "group"]) {
    assert.match(spec, new RegExp(`\\b${word}\\b`), word);
  }
  for (const [, file] of part.matchAll(/node_modules\/vard-app\/docs\/([\w-]+\.md)/g)) {
    assert.ok(readFileSync(new URL(`../docs/${file}`, import.meta.url), "utf8").length > 0);
  }
});
