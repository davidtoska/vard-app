// What version 1 of the standard added to a service, and what a migration must know of it: stored
// lists, totals, defaults that are the day or the time, options a choice set starts with, and the
// tables that the runtime has for itself.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { dataPart, type Migration, NO_MIGRATIONS, needs, sameData } from "../runtime/changes.ts";
import { DatabaseRefused, type MigrateOptions, migrateDatabase } from "../runtime/migrate.ts";

type Doc = any;
const AT = "2027-01-01T00:00:00.000Z";
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const text = { type: "string" };
const list = { type: "string", array: true };
const maybe = (field: object) => ({ ...field, nullable: true });

function service(fields: object, more: object = {}): Doc {
  return {
    service: { id: "tasks", time_zone: "Pacific/Auckland" },
    types: {},
    choice_sets: {},
    entities: { User: { fields: { name: text } }, Task: { fields } },
    ...more,
  };
}
const all = (db: DatabaseSync, sql: string) =>
  (db.prepare(sql).all() as Record<string, any>[]).map((row) => ({ ...row }));
const column = (db: DatabaseSync, name: string) =>
  all(db, `SELECT "${name}" AS "v" FROM "Task" ORDER BY "id"`).map((row) => row.v);

/** A database of the service with a row for each of these. */
function filled(doc: Doc, rows: Record<string, unknown>[]) {
  const db = new DatabaseSync(":memory:");
  migrateDatabase(db, doc, { migrations: NO_MIGRATIONS });
  rows.forEach((values, i) => {
    const row = { id: id(i + 1), created_at: AT, updated_at: AT, version: 1, ...values };
    const names = Object.keys(row);
    db.prepare(
      `INSERT INTO "Task" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map((n) => `:${n}`).join(", ")})`,
    ).run(row as never);
  });
  return db;
}
const alone = (db: DatabaseSync, doc: Doc, options: Partial<MigrateOptions> = {}) =>
  migrateDatabase(db, doc, { migrations: NO_MIGRATIONS, ...options });
/** With a migration that decides everything, and does this. */
function moved(db: DatabaseSync, before: Doc, after: Doc, run: Migration["run"]) {
  const decides = needs(before, after).map((need) => need.id);
  return migrateDatabase(db, after, {
    migrations: released(before, after),
    loaded: { "0001-x": { decides, run } },
  });
}
const released = (before: Doc, after: Doc) => {
  const file = { name: "0001-x", hash: "x", before: dataPart(before), after: dataPart(after) };
  return { ...NO_MIGRATIONS, release: 2, files: [{ ...file, released: true }] };
};
const ids = (before: Doc, after: Doc) => needs(before, after).map((need) => need.id);

test("a new list is empty in the rows that are there, and nobody is asked", () => {
  const [before, after] = [service({ title: text }), service({ title: text, tags: list })];
  assert.deepEqual(ids(before, after), []);
  const db = filled(before, [{ title: "a" }, { title: "b" }]);
  alone(db, after);
  assert.deepEqual(column(db, "tags"), ["[]", "[]"]);
  // It is then like one that was always there: the next start finds nothing to do.
  assert.equal(alone(db, after).kind, "same");
});

test("one value becomes a list and the other way around, as the draft says it", () => {
  const [one, many] = [service({ tag: maybe(text) }), service({ tag: list })];
  const rows = [{ tag: "a" }, { tag: null }];
  assert.deepEqual(ids(one, many), ["convert Task.tag"]);
  const db = filled(one, rows);
  assert.throws(
    () => alone(db, many),
    /Task\.tag is one value in the database, and a list in the service\. 1 row has a value in it/,
  );
  const example = (before: Doc, after: Doc) => needs(before, after)[0]!.example!;
  moved(db, one, many, (m) => void m.run(example(one, many)));
  assert.deepEqual(column(db, "tag"), ['["a"]', "[]"]);
  // A row that got a value in another form was changed, so a form from before is refused.
  assert.deepEqual(column(db, "version")[0], 2);

  const back = filled(many, [{ tag: '["a","b"]' }, { tag: "[]" }]);
  assert.throws(
    () => alone(back, one),
    /Task\.tag is a list in the database, and one value in the service\. 1 row has a value in it/,
  );
  moved(back, many, one, (m) => void m.run(example(many, one)));
  assert.deepEqual(column(back, "tag"), ["a", null]);
});

test("rows with no value, or an empty list, follow without a migration", () => {
  const [one, many] = [service({ tag: maybe(text) }), service({ tag: list })];
  const db = filled(one, [{ tag: null }]);
  alone(db, many);
  assert.deepEqual(column(db, "tag"), ["[]"]);
  alone(db, one);
  assert.deepEqual(column(db, "tag"), [null]);
});

test("a value that an enum no longer has is found inside a list, and the rows are counted", () => {
  const of = (...values: string[]) =>
    service({ steps: { type: "Step", array: true } }, { types: { Step: { values } } });
  const [before, after] = [of("draft", "sent", "gone"), of("draft", "sent")];
  assert.deepEqual(ids(before, after), ["values Task.steps"]);
  const rows = [{ steps: '["gone","sent","gone"]' }, { steps: '["sent"]' }, { steps: "[]" }];
  const db = filled(before, rows);
  assert.throws(
    () => alone(db, after),
    /Task\.steps is "gone" in 1 row\(s\), and Step has no such value/,
  );
  moved(db, before, after, (m) => void m.run(needs(before, after)[0]!.example!));
  assert.deepEqual(column(db, "steps"), ['["sent"]', '["sent"]', "[]"]);
});

test("what a migration writes in a list is checked as what people write", () => {
  const before = service({ title: text });
  const after = service({ title: text, tags: { ...list, constraints: { max_len: 3 } } });
  for (const [value, said] of [
    ['["abcd"]', /Task\.tags does not fit in 1 row/],
    ["abc", /Task\.tags does not fit in 1 row/],
    ["{}", /Task\.tags does not fit in 1 row/],
  ] as const) {
    const db = filled(before, [{ title: "a" }]);
    const run: Migration["run"] = (m) => void m.run(`UPDATE "Task" SET "tags" = :value`, { value });
    assert.throws(() => moved(db, before, after, run), said);
    assert.equal(
      all(db, `PRAGMA table_info("Task")`).some((c) => c.name === "tags"),
      false,
    );
  }
});

test("a default that is the day or the time is filled in, in the zone of the service, and said", (t) => {
  const day = { type: "date", default: { var: "request.today" } };
  const later = { type: "date", default: { var: "request.today", days: 7 } };
  const time = { type: "timestamp", default: { var: "request.now" } };
  const before = service({ title: text });
  const after = service({ title: text, day, later, time });
  assert.deepEqual(ids(before, after), []);
  const db = filled(before, [{ title: "a" }]);
  // In the evening in UTC it is the day after in Auckland.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-03-01T20:00:00.000Z") });
  const done = alone(db, after);
  assert.deepEqual(
    ["day", "later", "time"].map((name) => column(db, name)[0]),
    ["2027-03-02", "2027-03-09", "2027-03-01T20:00:00.000Z"],
  );
  const said = JSON.stringify(done);
  assert.match(said, /Task\.day got its default, 2027-03-02, in 1 row/);
  assert.match(said, /Task\.time got its default, 2027-03-01T20:00:00\.000Z, in 1 row/);
});

test("options that a set starts with are added, can be used by the migration, and are never changed", () => {
  const kind = { type: "uuid", choice_set: "kind" };
  const sets = (...options: [string, string][]) => ({
    choice_sets: { kind: { options: options.map(([key, label]) => ({ key, label })) } },
  });
  const before = service({ title: text, kind: maybe(kind) }, sets(["road", "Road"]));
  const after = service({ title: text, kind }, sets(["road", "Way"], ["sea", "Sea"]));
  const db = filled(before, [{ title: "a", kind: null }]);
  db.exec(`UPDATE "_vard_options" SET "label" = 'Street' WHERE "key" = 'road'`);
  assert.deepEqual(ids(before, after), ["require Task.kind"]);
  moved(db, before, after, (m) => {
    const [sea] = m.all(`SELECT "id" FROM "_vard_options" WHERE "key" = 'sea'`);
    m.run(`UPDATE "Task" SET "kind" = :id`, { id: sea!.id });
  });
  assert.deepEqual(
    all(db, `SELECT o."key" FROM "Task" t JOIN "_vard_options" o ON o."id" = t."kind"`),
    [{ key: "sea" }],
  );
  assert.deepEqual(
    all(db, `SELECT "key", "label" FROM "_vard_options" ORDER BY "key"`).map((o) => o.label),
    ["Street", "Sea"],
  );
  // Another label is nothing for a database, and an option that is new is.
  const migrations = released(before, after);
  const label = structuredClone(after);
  label.choice_sets.kind.options[1].label = "Ocean";
  assert.equal(sameData(after, label), true);
  assert.equal(alone(db, label, { migrations }).kind, "same");
  label.choice_sets.kind.options.push({ key: "air", label: "Air" });
  assert.equal(sameData(after, label), false);
  alone(db, label, { migrations });
  assert.equal(all(db, `SELECT "key" FROM "_vard_options"`).length, 3);
});

test("totals are of a view, so the database has nothing to follow", () => {
  const before = service({ title: text, cost: { type: "decimal", scale: 2 } });
  const after = structuredClone(before);
  after.views = {
    "task.sums": { from: "Task", fields: [], totals: { all: { op: "sum", field: "cost" } } },
  };
  assert.deepEqual(ids(before, after), []);
  assert.equal(sameData(before, after), true);
  const db = filled(before, [{ title: "a", cost: "1.00" }]);
  assert.equal(alone(db, after).kind, "same");
});

test("the tables of the runtime follow a migration: what waits, what has run and who signs in", () => {
  const before = service({ title: text });
  const db = filled(before, [{ title: "a" }]);
  const user = id(9);
  db.exec(`INSERT INTO "User" ("id", "created_at", "updated_at", "version", "name") VALUES ('${user}', '${AT}', '${AT}', 1, 'Ada');
    INSERT INTO "_vard_schedule" ("name", "plan", "slot") VALUES ('night', 'at 02:00 UTC', '${AT}');
    INSERT INTO "_vard_events" ("name", "payload", "created_at") VALUES ('Noted', '{}', '${AT}');`);
  const accounts = all(db, `PRAGMA table_info("_vard_auth_accounts")`);
  const values = accounts.map((c) =>
    c.name === "user_id"
      ? user
      : c.name.endsWith("_at")
        ? c.notnull
          ? AT
          : null
        : c.notnull
          ? "x"
          : null,
  );
  db.prepare(
    `INSERT INTO "_vard_auth_accounts" VALUES (${accounts.map(() => "?").join(", ")})`,
  ).run(...(values as string[]));
  const own = () =>
    ["_vard_schedule", "_vard_events", "_vard_auth_accounts"].map((name) =>
      all(db, `SELECT * FROM "${name}"`),
    );
  const was = own();
  // User is made again, which would take the accounts with it if a table were just dropped.
  const after = service({ title: { ...text, unique: true } });
  after.entities.User.fields = { name: { ...text, unique: true }, role: maybe(text) };
  moved(db, before, after, () => {});
  assert.deepEqual(own(), was);
  assert.equal(was[2]!.length, 1);
});

test("a column that a newer runtime needs is added to its own table, whatever else waits", () => {
  const doc = service({ title: text });
  const db = filled(doc, [{ title: "a" }]);
  db.exec(`ALTER TABLE "_vard_files" DROP COLUMN "client"; DROP TABLE "_vard_schedule"`);
  // A change that must be decided leaves all of it as it was.
  assert.throws(() => alone(db, service({ title: text, n: { type: "int" } })), DatabaseRefused);
  const columns = () => all(db, `PRAGMA table_info("_vard_files")`).map((c) => c.name);
  assert.equal(columns().includes("client"), false);
  alone(db, doc);
  assert.equal(columns().includes("client"), true);
  assert.deepEqual(all(db, `SELECT * FROM "_vard_schedule"`), []);
});
