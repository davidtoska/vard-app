// What the AGENTS.md of an app says in "Easy to guess wrong" is what the runtime does. Each of
// these fails without an error when it is guessed wrong, so the guide must stay true.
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
  f,
  forbid,
  view,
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
    ["critical", "high", "low", "low", "medium"],
  );
  says("An enum is sorted in the order it is declared", "critical, high, low, medium");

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
