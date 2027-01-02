// A service that changes, and the database that must follow it without losing a row.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  allow,
  command,
  compile,
  defineService,
  entity,
  event,
  f,
  port,
  view,
  write,
} from "vard-spec";
import { createApp } from "../runtime/app.ts";
import { backupDatabase } from "../runtime/backup.ts";
import {
  dataPart,
  type Migration,
  type MigrationDb,
  type MigrationFile,
  type Migrations,
  NO_MIGRATIONS,
  needs,
  todo,
} from "../runtime/changes.ts";
import {
  DatabaseRefused,
  type MigrateOptions,
  migrateDatabase,
  oldProblems,
  readRecord,
  shape,
} from "../runtime/migrate.ts";
import { addFunctions, schemaSql, unknownValues, useWal } from "../runtime/schema.ts";
import * as casework from "./conformance/casework/gen/app.ts";
import * as tasks from "./fixtures/tasks/gen/app.ts";

type Fields = Record<string, Record<string, any>>;
interface Extra {
  indexes?: { fields: string[]; unique?: boolean }[];
  invariants?: Record<string, unknown>;
  track_creator?: boolean;
}
const AT = "2027-01-01T00:00:00.000Z";
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;

/** A service with a User and a Task, and whatever else a test needs. */
function service(task: Fields, more: Record<string, Fields> = {}, extra: Extra = {}) {
  return {
    service: { id: "tasks" },
    types: {} as Record<string, { values: string[] }>,
    choice_sets: {} as Record<string, object>,
    entities: {
      User: { fields: { name: { type: "string" } } },
      Task: { fields: task, ...extra },
      ...Object.fromEntries(Object.entries(more).map(([name, fields]) => [name, { fields }])),
    } as Record<string, any>,
  };
}
type Service = ReturnType<typeof service>;
const text = { type: "string" };
const maybe = (field: object) => ({ ...field, nullable: true });

/** Files in migrations/, as readMigrations would give them. */
function folder(
  files: { name: string; before: Service; after?: Service; released?: boolean; hash?: string }[],
  release = files.length + 1,
): Migrations {
  return {
    ...NO_MIGRATIONS,
    release,
    files: files.map(
      ({ name, before, after, released = true, hash = `hash of ${name}` }): MigrationFile => ({
        name,
        hash,
        before: dataPart(before),
        after: after && dataPart(after),
        released,
      }),
    ),
  };
}

function put(db: DatabaseSync, entity: string, values: Record<string, unknown>) {
  const row = { created_at: AT, updated_at: AT, version: 1, ...values };
  const names = Object.keys(row);
  db.prepare(
    `INSERT INTO "${entity}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map((n) => `:${n}`).join(", ")})`,
  ).run(row as never);
}

const all = (db: DatabaseSync, sql: string) =>
  (db.prepare(sql).all() as Record<string, any>[]).map((row) => ({ ...row }));

/** Everything that is stored in the tables of the service, and how they are made. */
function everything(db: DatabaseSync) {
  const tables = [...shape(db).keys()].sort();
  return {
    sql: all(db, `SELECT "name", "sql" FROM sqlite_master ORDER BY "name"`),
    rows: tables.map((name) => {
      const statement = db.prepare(`SELECT * FROM "${name}"`);
      statement.setReadBigInts(true);
      return [name, statement.all()];
    }),
  };
}

/** The parts of a shape that a service decides. */
function rules(db: DatabaseSync) {
  return [...shape(db)]
    .filter(([name]) => !name.startsWith("_vard_"))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, t]) => [
      name,
      t.strict,
      [...t.columns].sort(([a], [b]) => (a < b ? -1 : 1)),
      [...t.unique].sort(),
      [...t.indexes].map(([index, { unique, columns }]) => [index, unique, columns]).sort(),
    ]);
}

function fresh(doc: Service) {
  const db = new DatabaseSync(":memory:");
  migrateDatabase(db, doc, { migrations: NO_MIGRATIONS });
  return db;
}

function temporary(work: (dir: string) => void | Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "vard-migrate-"));
  const clean = () => rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 });
  try {
    const result = work(dir);
    if (result instanceof Promise) return result.finally(clean);
    clean();
  } catch (err) {
    clean();
    throw err;
  }
}

/** A migration from one service to another, run on a database that has rows of the first. */
function change(
  db: DatabaseSync,
  before: Service,
  after: Service,
  migration: Migration,
  options: Partial<MigrateOptions> = {},
) {
  const migrations = folder([{ name: "0001-change", before, after }]);
  return migrateDatabase(db, after, {
    migrations,
    loaded: { "0001-change": migration },
    ...options,
  });
}
const decide = (before: Service, after: Service, run: (db: MigrationDb) => void): Migration => ({
  decides: needs(before, after).map((need) => need.id),
  run,
});

/** Refused, with this said, and not a byte of the database changed. */
function refused(db: DatabaseSync, run: () => unknown, ...said: RegExp[]) {
  const before = everything(db);
  assert.throws(run, (err: Error) => {
    assert.ok(err instanceof DatabaseRefused, err.stack);
    for (const pattern of said) assert.match(err.message, pattern);
    return true;
  });
  assert.deepEqual(everything(db), before);
  assert.equal(db.isTransaction, false);
  assert.deepEqual(all(db, "PRAGMA foreign_keys"), [{ foreign_keys: 1 }]);
  assert.deepEqual(all(db, "PRAGMA legacy_alter_table"), [{ legacy_alter_table: 0 }]);
}

// --- What a change needs ------------------------------------------------------------------------

test("every change that could fail on a row, or lose it, needs a decision, and no other does", () => {
  const price = (scale: number, constraints = {}) => ({ type: "decimal", scale, constraints });
  const file = (accept: string[], max_bytes: number) => ({
    type: "file",
    file: { accept, max_bytes },
  });
  const ref = (entity: string) => ({ type: "uuid", references: entity });
  const field = (a: object, b: object, types = {}) => {
    const before = { ...service({ x: a as any }, { Tag: {} }), types };
    return needs(before, { ...service({ x: b as any }, { Tag: {} }), types }).map((n) => n.id);
  };
  const cases: [object, object, string[]][] = [
    [text, maybe(text), []],
    [maybe(text), text, ["require Task.x"]],
    [text, { type: "int" }, ["convert Task.x"]],
    [maybe(text), { type: "int" }, ["convert Task.x", "require Task.x"]],
    [price(2), price(4), ["fit Task.x"]],
    [price(4), price(2), ["convert Task.x"]],
    [price(2, { max: "10.00" }), price(2, { max: "9.00" }), ["fit Task.x"]],
    [price(2, { max: "9.00" }), price(2, { max: "10.00" }), []],
    [text, { ...text, unique: true }, ["unique Task.x"]],
    [{ ...text, unique: true }, text, []],
    [text, { ...text, default: "a" }, []],
    [text, { ...text, constraints: { max_len: 5 } }, ["fit Task.x"]],
    [{ ...text, constraints: { max_len: 5 } }, { ...text, constraints: { max_len: 9 } }, []],
    [{ ...text, constraints: { max_len: 5 } }, text, []],
    [text, { ...text, constraints: { pattern: "[a-z]+" } }, ["fit Task.x"]],
    [{ type: "int" }, { type: "int", constraints: { min: 1 } }, ["fit Task.x"]],
    [file(["*/*"], 9), file(["image/png"], 9), ["fit Task.x"]],
    [file(["image/png"], 9), file(["*/*"], 9), []],
    [file(["image/png"], 9), file(["image/png"], 8), ["fit Task.x"]],
    [ref("User"), ref("Tag"), ["refer Task.x"]],
    [ref("User"), { type: "uuid" }, []],
    [ref("User"), { ...ref("User"), on_delete: "cascade" }, []],
    [{ type: "uuid", choice_set: "a" }, { type: "uuid", choice_set: "b" }, ["refer Task.x"]],
  ];
  for (const [a, b, wanted] of cases) {
    assert.deepEqual(field(a, b), wanted, `${JSON.stringify(a)} to ${JSON.stringify(b)}`);
  }

  const values = (a: string[], b: string[], type = "Kind") =>
    needs(
      { ...service({ x: { type: "Kind" } }), types: { Kind: { values: a } } },
      { ...service({ x: { type } }), types: { [type]: { values: b } } },
    ).map((n) => n.id);
  assert.deepEqual(values(["a"], ["a", "b"]), []);
  assert.deepEqual(values(["a"], ["a"], "Sort"), []);
  assert.deepEqual(values(["a", "b"], ["a"]), ["values Task.x"]);

  const row = (a: Fields, b: Fields, before: Extra = {}, after: Extra = {}) =>
    needs(service(a, {}, before), service(b, {}, after)).map((n) => n.id);
  const two = { a: text, b: text };
  assert.deepEqual(row(two, { a: text }), ["drop Task.b"]);
  assert.deepEqual(row({ a: text }, two), ["fill Task.b"]);
  assert.deepEqual(row({ a: text }, { a: text, b: maybe(text) }), []);
  assert.deepEqual(row({ a: text }, { a: text, b: { ...text, default: "x" } }), []);
  assert.deepEqual(row({ a: text }, { a: text, b: { ...text, default: "x", unique: true } }), [
    "fill Task.b",
  ]);
  assert.deepEqual(row(two, two, {}, { track_creator: false }), ["drop Task.created_by_id"]);
  assert.deepEqual(row(two, two, { track_creator: false }, {}), []);
  const index = (unique: boolean) => ({ indexes: [{ fields: ["a", "b"], unique }] });
  assert.deepEqual(row(two, two, {}, index(true)), ["unique Task.a+b"]);
  assert.deepEqual(row(two, two, {}, index(false)), []);
  assert.deepEqual(row(two, two, index(true), {}), []);
  const rule = (value: string) => ({
    invariants: { ok: { op: "neq", left: { var: "row.a" }, right: { lit: value } } },
  });
  assert.deepEqual(row(two, two, {}, rule("x")), ["hold Task.ok"]);
  assert.deepEqual(row(two, two, rule("x"), rule("y")), ["hold Task.ok"]);
  assert.deepEqual(row(two, two, rule("x"), rule("x")), []);
  assert.deepEqual(row(two, two, rule("x"), {}), []);

  const draft = service({}, { Draft: { a: text } });
  assert.deepEqual(
    needs(draft, service({})).map((n) => n.id),
    ["drop Draft"],
  );
  assert.deepEqual(needs(service({}), draft), []);
  const other = { ...service({}), service: { id: "jobs" } };
  assert.deepEqual(
    needs(service({}), other).map((n) => n.id),
    ["service tasks"],
  );
});

// --- Without a migration ------------------------------------------------------------------------

test("a change that loses nothing is made by itself, and the tables are then as in a new database", () =>
  temporary((dir) => {
    const before: Service = {
      ...service(
        {
          title: { ...text, constraints: { max_len: 9 } },
          code: { ...text, unique: true },
          cost: { type: "decimal", scale: 2 },
          kind: { type: "Kind" },
          owner_id: { type: "uuid", references: "User" },
        },
        {},
        { track_creator: false, indexes: [{ fields: ["title"] }] },
      ),
      types: { Kind: { values: ["a"] } },
    };
    const after: Service = {
      ...service(
        {
          title: text,
          code: maybe(text),
          cost: { type: "decimal", scale: 4 },
          kind: { type: "Kind", default: "b" },
          owner_id: { type: "uuid", references: "User", on_delete: "cascade" },
          due_on: maybe({ type: "date", default: "2027-01-01" }),
          done: { type: "bool", default: false },
        },
        { Tag: { task_id: { type: "uuid", references: "Task" } } },
        { indexes: [{ fields: ["code"] }] },
      ),
      types: { Kind: { values: ["a", "b"] } },
    };
    const path = join(dir, "a.db");
    const db = new DatabaseSync(path);
    useWal(db);
    migrateDatabase(db, before, { migrations: NO_MIGRATIONS });
    put(db, "User", { id: id(1), name: "Ada" });
    const row = { title: "One", code: "A", cost: "9.00", kind: "a", owner_id: id(1) };
    put(db, "Task", { id: id(2), ...row });
    const done = migrateDatabase(db, after, { migrations: NO_MIGRATIONS });
    assert.equal(done.number, 2);
    assert.deepEqual(rules(db), rules(fresh(after)));
    assert.deepEqual(all(db, `SELECT * FROM "Task"`), [
      {
        ...{ id: id(2), created_at: AT, updated_at: AT, version: 1, created_by_id: null },
        ...row,
        cost: "9.0000",
        // A field that may be empty is empty in an old row: a default is for a new one.
        due_on: null,
        done: 0,
      },
    ]);
    // The backup is the database as it was, with its record.
    const old = new DatabaseSync(done.backup!, { readOnly: true });
    assert.deepEqual(rules(old), rules(fresh(before)));
    assert.equal(all(old, `SELECT "cost" FROM "Task"`)[0]!.cost, "9.00");
    assert.equal(readRecord(old)?.generation, 1);
    old.close();
    const record = readRecord(db)!;
    assert.equal(record.kind, "changed");
    assert.equal(record.backup, done.backup);
    assert.equal(migrateDatabase(db, after, { migrations: NO_MIGRATIONS }).kind, "same");
    db.close();
  }));

test("a change that needs a decision is made when the rows show that nothing is lost, and refused when not", () => {
  const ref = (to: string) => ({ type: "uuid", references: to });
  const more = { Tag: { name: text } };
  const good: [Fields, Fields, Record<string, unknown>, Record<string, unknown>, RegExp][] = [
    [
      { x: maybe(text) },
      { x: text },
      { x: "a" },
      { x: null },
      /Task\.x must have a value, and 1 row has none/,
    ],
    [
      { x: maybe(text) },
      { x: maybe({ type: "int" }) },
      { x: null },
      { x: "a" },
      /Task\.x has another type now\. 1 row has a value/,
    ],
    [
      { x: text },
      { x: { ...text, constraints: { max_len: 2 } } },
      { x: "ab" },
      { x: "abc" },
      /Task\.x does not fit in 1 row, such as 0/,
    ],
    [
      { x: { type: "decimal", scale: 2 } },
      { x: { type: "decimal", scale: 4 } },
      { x: "1.00" },
      { x: "1234567890123456.00" },
      /Task\.x does not fit in 1 row/,
    ],
    [
      { x: ref("User") },
      { x: ref("Tag") },
      { x: id(8) },
      { x: id(1) },
      /Task\.x refers to a Tag that is not there in 1 row/,
    ],
  ];
  for (const [a, b, fine, bad, why] of good) {
    const [before, after] = [service(a, more), service(b, more)];
    const start = (row: Record<string, unknown>) => {
      const db = fresh(before);
      put(db, "User", { id: id(1), name: "Ada" });
      put(db, "User", { id: id(8), name: "Bo" });
      put(db, "Tag", { id: id(8), name: "a" });
      put(db, "Task", { id: id(2), ...row });
      return db;
    };
    const db = start(fine);
    migrateDatabase(db, after, { migrations: NO_MIGRATIONS });
    assert.deepEqual(rules(db), rules(fresh(after)));
    const other = start(bad);
    refused(other, () => migrateDatabase(other, after, { migrations: NO_MIGRATIONS }), why);
  }

  // Two rows that are the same, one field gone, one that must have a value, and a whole entity.
  const before = service({ code: text, note: maybe(text) }, { Draft: { a: text } });
  const after = service({ code: { ...text, unique: true }, level: { type: "int" } });
  const db = fresh(before);
  put(db, "Task", { id: id(1), code: "A1", note: "x" });
  put(db, "Task", { id: id(2), code: "A1", note: null });
  refused(
    db,
    () => migrateDatabase(db, after, { migrations: NO_MIGRATIONS }),
    /does not fit the service, and nothing was changed/,
    /Task\.note is removed from the service\. 1 row has a value in it\./,
    /Draft is removed from the service\. It has 0 rows\./,
    /Task\.level must have a value, and 2 rows have none\./,
    /Task\.code must be different in every row, and 1 value is in more than one, such as "A1"\./,
    /npx vard-app migration <name>/,
  );
});

test("what a server in production says when it is refused has no value that somebody wrote", () => {
  const db = fresh(service({ code: text }));
  for (const n of [1, 2]) put(db, "Task", { id: id(n), code: "Kari Nordmann" });
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const after = service({ code: { ...text, unique: true } });
    assert.throws(
      () => migrateDatabase(db, after, { migrations: NO_MIGRATIONS }),
      (err: Error) => {
        assert.ok(!err.message.includes("Kari"), err.message);
        assert.ok(err.message.includes(`such as in the rows ${id(1)} and ${id(2)}.`), err.message);
        return true;
      },
    );
    // A database from before vard-app kept a record can have a text where there is an enum now.
    const level = service({ code: { type: "Level" } });
    level.types = { Level: { kind: "enum", values: ["low"] } };
    assert.deepEqual(unknownValues(db, level), [
      `Task.code has a value that Level does not have in 2 row(s), such as ${id(1)}. Give the rows another value.`,
    ]);
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
});

test("a server that is refused again and again leaves no backup", () =>
  temporary((dir) => {
    const db = new DatabaseSync(join(dir, "a.db"));
    migrateDatabase(db, service({ a: text }), { migrations: NO_MIGRATIONS });
    for (let i = 0; i < 20; i++) {
      assert.throws(() => migrateDatabase(db, service({}), { migrations: NO_MIGRATIONS }));
    }
    db.close();
    assert.deepEqual(readdirSync(dir), ["a.db"]);
  }));

// --- A migration --------------------------------------------------------------------------------

test("a migration fills, converts, renames, drops, and turns an enum into options, in one go", () => {
  const before: Service = {
    ...service(
      {
        name: text,
        cost: text,
        status: { type: "Status" },
        kind: { type: "Kind" },
        owner_id: { type: "uuid", references: "Person" },
        must: text,
        gone: text,
      },
      { Person: { full: text } },
    ),
    types: { Status: { values: ["open", "old"] }, Kind: { values: ["memo", "bill"] } },
  };
  const after: Service = {
    ...service(
      {
        title: { ...text, unique: true },
        cost: { type: "int" },
        status: { type: "Status" },
        kind_id: { type: "uuid", choice_set: "kinds" },
        owner_id: { type: "uuid", references: "Member" },
        must: maybe(text),
        priority: { type: "int" },
        state: { ...text, default: "new" },
      },
      { Member: { full: text } },
    ),
    types: { Status: { values: ["open"] } },
    choice_sets: { kinds: {} },
  };
  const db = fresh(before);
  put(db, "Person", { id: id(1), full: "Ada" });
  const row = { owner_id: id(1), must: "x", gone: "y" };
  put(db, "Task", { id: id(2), name: "A", cost: "12", status: "old", kind: "memo", ...row });
  put(db, "Task", { id: id(3), name: "B", cost: "7", status: "open", kind: "bill", ...row });
  const wanted = needs(before, after).map((need) => need.id);
  assert.deepEqual(wanted, [
    "convert Task.cost",
    "drop Person",
    "drop Task.gone",
    "drop Task.kind",
    "drop Task.name",
    "fill Task.kind_id",
    "fill Task.priority",
    "fill Task.title",
    "refer Task.owner_id",
    "values Task.status",
  ]);
  const done = change(
    db,
    before,
    after,
    decide(before, after, (m) => {
      m.run(`UPDATE "Task" SET "title" = "name", "priority" = :p, "must" = NULL`, { p: 1 });
      m.run(`UPDATE "Task" SET "_new_cost" = CAST("cost" AS INTEGER)`);
      m.run(`UPDATE "Task" SET "status" = 'open' WHERE "status" = 'old'`);
      m.run(`INSERT INTO "Member" SELECT * FROM "Person"`);
      for (const key of ["memo", "bill"]) {
        const option = m.newId();
        m.run(
          `INSERT INTO "_vard_options" ("id", "set_name", "key", "label") VALUES (:option, 'kinds', :key, :key)`,
          { option, key },
        );
        m.run(`UPDATE "Task" SET "kind_id" = :option WHERE "kind" = :key`, { option, key });
      }
      // A row without the field that is removed, which the old table says it must have.
      m.run(
        `INSERT INTO "Task" ("id", "created_at", "updated_at", "version", "title", "_new_cost", "status", "kind_id", "owner_id", "priority")
           SELECT :id, :now, :now, 1, 'C', 0, 'open', "id", :owner, 2 FROM "_vard_options" LIMIT 1`,
        { id: id(4), now: m.now, owner: id(1) },
      );
    }),
  );
  assert.deepEqual(rules(db), rules(fresh(after)));
  assert.deepEqual(
    all(
      db,
      `SELECT t."title", t."cost", t."status", o."key", t."must", t."priority", t."state", t."version" FROM "Task" AS t JOIN "_vard_options" AS o ON o."id" = t."kind_id" ORDER BY t."title"`,
    ),
    [
      // "status" and "must" had a value before, and have another one now.
      {
        title: "A",
        cost: 12,
        status: "open",
        key: "memo",
        must: null,
        priority: 1,
        state: "new",
        version: 2,
      },
      {
        title: "B",
        cost: 7,
        status: "open",
        key: "bill",
        must: null,
        priority: 1,
        state: "new",
        version: 2,
      },
      {
        title: "C",
        cost: 0,
        status: "open",
        key: "memo",
        must: null,
        priority: 2,
        state: "new",
        version: 1,
      },
    ],
  );
  assert.deepEqual(all(db, "PRAGMA foreign_key_check"), []);
  assert.ok(done.lines.includes("Task.gone removed, with 2 values"), done.lines.join("\n"));
  assert.ok(done.lines.includes("Person removed, with 1 row"));
  assert.ok(done.lines.includes("Task.state got its default in 3 rows"));
  assert.equal(all(db, `SELECT * FROM sqlite_temp_master`).length, 0);
});

test("a value that is lost in a new type is refused, unless it was said that it can go", () => {
  const before = service({ cost: maybe(text) });
  const after = service({ cost: maybe({ type: "int" }) });
  const db = fresh(before);
  put(db, "Task", { id: id(1), cost: "12" });
  put(db, "Task", { id: id(2), cost: "much" });
  const run = (m: MigrationDb) => {
    m.run(`UPDATE "Task" SET "_new_cost" = CAST("cost" AS INTEGER) WHERE "cost" = '12'`);
  };
  refused(
    db,
    () => change(db, before, after, decide(before, after, run)),
    /0001-change left rows that do not fit/,
    /Task\.cost had a value in 1 row where "_new_cost" has none\. .*"drop Task\.cost"/,
  );
  change(db, before, after, { decides: ["convert Task.cost", "drop Task.cost"], run });
  assert.deepEqual(all(db, `SELECT "cost" FROM "Task" ORDER BY "id"`), [
    { cost: 12 },
    { cost: null },
  ]);
});

test("rows that a migration leaves wrong are refused, by field and id, and nothing of it is stored", () => {
  const picture = { type: "file", file: { accept: ["image/png"], max_bytes: 10 } };
  const fields: Fields = {
    title: { ...text, constraints: { max_len: 5 } },
    code: maybe({ ...text, unique: true }),
    cost: maybe({ type: "decimal", scale: 2 }),
    done: maybe({ type: "bool" }),
    kind_id: maybe({ type: "uuid", choice_set: "kinds" }),
    owner_id: maybe({ type: "uuid", references: "User" }),
    image: maybe(picture),
    other: maybe(picture),
  };
  const rule = {
    invariants: { not_bad: { op: "neq", left: { var: "row.title" }, right: { lit: "bad" } } },
  };
  const before: Service = { ...service(fields, {}, rule), choice_sets: { kinds: {}, sorts: {} } };
  const after = structuredClone(before);
  after.entities.Task.fields.level = { type: "int" };
  const db = fresh(before);
  put(db, "User", { id: id(1), name: "Ada" });
  const option = `INSERT INTO "_vard_options" ("id", "set_name", "key", "label") VALUES`;
  db.exec(`${option} ('${id(5)}', 'sorts', 'a', 'A')`);
  db.exec(
    `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "attached", "created_at") VALUES ('${id(6)}', x'00', 'a.png', 'image/png', 1, 1, '${AT}'), ('${id(7)}', x'00', 'a.txt', 'text/plain', 1, 1, '${AT}')`,
  );
  put(db, "Task", { id: id(2), title: "One", owner_id: id(1), image: id(6) });
  put(db, "Task", { id: id(3), title: "Two" });
  const level = `"level" = 1`;
  const one = `WHERE "id" = '${id(2)}'`;
  const wrong: [string, RegExp][] = [
    [
      `UPDATE "Task" SET "title" = 'a'`,
      /Task\.level must have a value, and 2 rows have none, such as 0/,
    ],
    [`UPDATE "Task" SET ${level}, "code" = 'x'`, /UNIQUE constraint failed: Task\.code/],
    [
      `UPDATE "Task" SET ${level}, "title" = 'longer'`,
      /Task\.title does not fit in 2 rows, such as 0/,
    ],
    [
      `UPDATE "Task" SET ${level}, "cost" = '9.5'`,
      /Task\.cost .*It is not written the way it is stored/,
    ],
    [
      `UPDATE "Task" SET ${level}, "done" = 2`,
      /Task\.done .*It is not written the way it is stored/,
    ],
    [
      `UPDATE "Task" SET ${level}, "kind_id" = '${id(5)}'`,
      /Task\.kind_id is not an option of kinds in 2 rows/,
    ],
    [
      `UPDATE "Task" SET ${level}, "other" = "image"`,
      /Task\.other has the file .*which another row or field has too/,
    ],
    [`UPDATE "Task" SET ${level}, "other" = '${id(7)}'`, /Task\.other has the file/],
    [
      `UPDATE "Task" SET ${level}, "owner_id" = '${id(9)}'`,
      /Task\.owner_id refers to a row that is not there in 2 rows/,
    ],
    [
      `UPDATE "Task" SET ${level}, "title" = 'bad'`,
      /The rule not_bad of Task does not hold in 2 rows/,
    ],
  ];
  for (const [sql, why] of wrong) {
    const run = (m: MigrationDb) => void m.run(sql);
    refused(
      db,
      () => change(db, before, after, decide(before, after, run)),
      why,
      /Nothing was changed/,
    );
  }
  const removeOwner = decide(before, after, (m) => {
    m.run(`UPDATE "Task" SET ${level}`);
    m.run(`DELETE FROM "User"`);
  });
  refused(db, () => change(db, before, after, removeOwner), /Task\.owner_id refers to a row/);

  // What the file of a row was is gone with it, and a file that moved is still there.
  const move = decide(before, after, (m) => {
    m.run(`UPDATE "Task" SET ${level}`);
    m.run(`UPDATE "Task" SET "other" = "image", "image" = NULL ${one}`);
  });
  change(db, before, after, move);
  assert.equal(all(db, `SELECT "id" FROM "_vard_files"`).length, 2);
});

test("files of a field that is removed and of rows that are deleted are gone", () => {
  const picture = maybe({ type: "file", file: { accept: ["*/*"], max_bytes: 10 } });
  const before = service({ a: picture, b: picture });
  const after = service({ b: picture });
  const db = fresh(before);
  for (const n of [1, 2, 3]) {
    db.exec(
      `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "attached", "created_at") VALUES ('${id(n)}', x'00', 'a', 'text/plain', 1, 1, '${AT}')`,
    );
  }
  put(db, "Task", { id: id(11), a: id(1), b: id(2) });
  put(db, "Task", { id: id(12), b: id(3) });
  change(
    db,
    before,
    after,
    decide(before, after, (m) => void m.run(`DELETE FROM "Task" WHERE "id" = :id`, { id: id(12) })),
  );
  assert.deepEqual(all(db, `SELECT "id" FROM "_vard_files"`), [{ id: id(2) }]);
});

test("what would change rows without a word is refused, and so is everything that is no change of rows", () => {
  const before = service({ a: maybe(text) });
  const db = fresh(before);
  put(db, "Task", { id: id(1), a: "x" });
  const attempt = (run: (m: MigrationDb) => unknown, why: RegExp) =>
    refused(db, () => change(db, before, before, { decides: [], run: run as never }), why);
  const notOne = /run takes one statement that starts with/;
  attempt((m) => m.run(`DROP TABLE "Task"`), notOne);
  attempt((m) => m.run("COMMIT"), notOne);
  attempt((m) => m.run(`UPDATE OR REPLACE "Task" SET "a" = 'y'`), /OR is no table/);
  attempt((m) => m.run(`INSERT OR REPLACE INTO "Task" ("id") VALUES ('1')`), notOne);
  attempt((m) => m.run(`REPLACE INTO "Task" ("id") VALUES ('1')`), notOne);
  attempt((m) => m.run(`DELETE FROM "_vard_events"`), /_vard_events is no table of the service/);
  attempt((m) => m.run(`DELETE FROM "Task"; DELETE FROM "User"`), /one statement at a time/);
  attempt((m) => m.run(`UPDATE "Task" SET "a" = :b`), /The SQL has :b, and no value was given/);
  attempt((m) => m.run(`UPDATE "Task" SET "a" = ?`), /Give each value a name/);
  attempt(
    (m) => m.run(`UPDATE "Task" SET "a" = 'y'`, { b: 1 }),
    /given for :b, which the SQL does not/,
  );
  attempt((m) => m.all(`WITH x AS (SELECT 1) DELETE FROM "Task"`), /readonly/);
  attempt(async (m) => m.run(`UPDATE "Task" SET "a" = 'y'`), /is async, and must not be/);
  attempt(() => todo("Which one?"), /0001-change is not finished: "Which one\?"/);

  let seen: unknown;
  const fine: Migration = {
    decides: [],
    run(m) {
      seen = m.all(`SELECT "a" FROM "Task" WHERE "a" <> '12:30' AND "id" = :id`, { id: id(1) });
      assert.equal(m.run(`UPDATE "Task" SET "a" = ':b' WHERE "a" = :a; -- done`, { a: "x" }), 1);
    },
  };
  change(db, before, before, fine);
  assert.deepEqual(
    (seen as object[]).map((row) => ({ ...row })),
    [{ a: "x" }],
  );
});

test("an old row that broke a limit before stops nothing, until the migration changes it", () => {
  const a = { ...text, constraints: { max_len: 2 } };
  const before = service({ a, n: { type: "int" } });
  const after = service({ a, n: { type: "int" }, b: { type: "int" } });
  const start = () => {
    const db = fresh(before);
    put(db, "Task", { id: id(1), a: "too long", n: 1 });
    return db;
  };
  const fill = `UPDATE "Task" SET "b" = 1`;
  const db = start();
  const touch = decide(before, after, (m) => void m.run(`${fill}, "n" = 2`));
  refused(db, () => change(db, before, after, touch), /Task\.a does not fit in 1 row/);
  change(
    db,
    before,
    after,
    decide(before, after, (m) => void m.run(fill)),
  );
  assert.match(oldProblems(db, after).join("\n"), /Task\.a does not fit in 1 row/);
  const other = start();
  const more = service({ a, n: { type: "int" }, c: maybe(text) });
  assert.equal(migrateDatabase(other, more, { migrations: NO_MIGRATIONS }).kind, "changed");
});

test("the version of a row goes up once when a value that was there changed, and not when one was filled in", () => {
  const before = service({ a: text });
  const after = service({ a: text, b: { type: "int" } });
  const db = fresh(before);
  put(db, "Task", { id: id(1), a: "x", version: 4 });
  put(db, "Task", { id: id(2), a: "y", version: 7 });
  change(
    db,
    before,
    after,
    decide(before, after, (m) => {
      m.run(`UPDATE "Task" SET "b" = 1`);
      m.run(`UPDATE "Task" SET "a" = 'z' WHERE "a" = 'x'`);
      m.run(`UPDATE "Task" SET "a" = 'zz' WHERE "a" = 'z'`);
    }),
  );
  const found = all(db, `SELECT "version", "updated_at" <> '${AT}' AS "later" FROM "Task"`);
  assert.deepEqual(found, [
    { version: 5, later: 1 },
    { version: 7, later: 0 },
  ]);
});

test("a migration cannot store a wrong updated_at, or take a version back", () => {
  const before = service({ a: text, c: text });
  const after = service({ a: text, b: { type: "int" }, c: { type: "int" } });
  const db = fresh(before);
  put(db, "Task", { id: id(1), a: "x", c: "1", version: 7 });
  put(db, "Task", { id: id(2), a: "y", c: "2", version: 7 });
  put(db, "Task", { id: id(3), a: "z", c: "3", version: 7, updated_at: "yesterday" });
  change(
    db,
    before,
    after,
    decide(before, after, (m) => {
      m.run(`UPDATE "Task" SET "b" = 1, "updated_at" = datetime('now'), "version" = 1`);
      m.run(`UPDATE "Task" SET "_new_c" = "c" + 10`);
      m.run(`UPDATE "Task" SET "a" = 'yy' WHERE "a" = 'y'`);
    }),
  );
  const found = all(db, `SELECT "version", "updated_at" AS "at" FROM "Task" ORDER BY "id"`);
  assert.deepEqual(
    found.map((row) => row.version),
    [8, 8, 8],
  );
  assert.deepEqual(oldProblems(db, after), []);

  // Only a new field is written, so each row is as it was, and one that was wrong is put right.
  const more = service({ a: text, b: { type: "int" }, c: { type: "int" }, d: { type: "int" } });
  db.exec(`UPDATE "Task" SET "updated_at" = '${AT}', "version" = 7;
    UPDATE "Task" SET "updated_at" = 'yesterday' WHERE "id" = '${id(3)}'`);
  const next = decide(after, more, (m) => {
    m.run(`UPDATE "Task" SET "d" = 1, "updated_at" = datetime('now'), "version" = 1`);
    m.run(`UPDATE "Task" SET "updated_at" = 'later', "version" = 2`);
  });
  migrateDatabase(db, more, {
    migrations: folder([
      { name: "0001-change", before, after },
      { name: "0002-more", before: after, after: more },
    ]),
    loaded: { "0002-more": next },
  });
  assert.deepEqual(all(db, `SELECT DISTINCT "version" FROM "Task"`), [{ version: 7 }]);
  assert.deepEqual(
    all(db, `SELECT "id" FROM "Task" WHERE "updated_at" = '${AT}'`),
    [1, 2].map((n) => ({ id: id(n) })),
  );
  assert.deepEqual(oldProblems(db, more), []);
});

test("an option that moves to another set leaves no row behind in the old one", () => {
  const one = service({ state: { type: "uuid", choice_set: "s1", nullable: true } });
  one.choice_sets = { s1: {}, s2: {} };
  const start = (n: number | null) => {
    const db = fresh(one);
    for (const [i, set] of ["s1", "s1", "s2"].entries()) {
      db.prepare(
        `INSERT INTO "_vard_options" ("id", "set_name", "key", "label") VALUES (?, ?, ?, 'x')`,
      ).run(id(i + 1), set, `k${i}`);
    }
    put(db, "Task", { id: id(9), state: n && id(n) });
    return db;
  };
  const move = decide(
    one,
    one,
    (m) =>
      void m.run(`UPDATE "_vard_options" SET "set_name" = 's2' WHERE "id" = :id`, { id: id(1) }),
  );
  const used = start(1);
  refused(used, () => change(used, one, one, move), /Task\.state is not an option of s1 in 1 row/);
  change(start(2), one, one, move);
  // What was wrong before this is not what it is about.
  const wrong = start(3);
  change(wrong, one, one, move);
  assert.match(oldProblems(wrong, one).join(), /Task\.state is not an option of s1/);
});

test("a row whose value became another one in a new type has a new version, and one that did not has not", () => {
  const limited = { ...text, constraints: { max_len: 2 } };
  const before = service({ state: maybe(text), note: limited });
  const after = service({ state: maybe({ type: "State" }), note: limited, n: { type: "int" } });
  after.types = { State: { values: ["open", "closed"] } };
  const db = fresh(before);
  const states = ["open", "closed", null, null, "gone", "shut"];
  // A limit that an old row broke before is not what the conversion is about.
  states.forEach((state, i) => {
    put(db, "Task", { id: id(i), state, note: "too long", version: 3 });
  });
  const migration = decide(before, after, (m) => {
    m.run(`UPDATE "Task" SET "n" = 1`);
    m.run(`UPDATE "Task" SET "state" = 'closed' WHERE "state" = 'shut'`);
    m.run(
      `UPDATE "Task" SET "_new_state" = 'closed' WHERE "state" IN ('open', 'closed') OR "id" = :id`,
      { id: id(3) },
    );
  });
  migration.decides.push("drop Task.state");
  change(db, before, after, migration);
  const found = all(
    db,
    `SELECT "state", "version", "updated_at" <> '${AT}' AS "later" FROM "Task"`,
  );
  assert.deepEqual(found, [
    { state: "closed", version: 4, later: 1 },
    { state: "closed", version: 3, later: 0 },
    { state: null, version: 3, later: 0 },
    { state: "closed", version: 4, later: 1 },
    { state: null, version: 4, later: 1 },
    { state: "closed", version: 4, later: 1 },
  ]);

  // The same number in another way of storing it is the same value.
  const number = service({ a: { type: "int" } });
  const decimal = service({ a: { type: "decimal", scale: 2 } });
  const other = fresh(number);
  put(other, "Task", { id: id(1), a: 5, version: 3 });
  change(
    other,
    number,
    decimal,
    decide(number, decimal, (m) => void m.run(`UPDATE "Task" SET "_new_a" = "a" || '.00'`)),
  );
  assert.deepEqual(all(other, `SELECT "a", "version" FROM "Task"`), [{ a: "5.00", version: 3 }]);
});

test("what people made by hand is still there after a table was made again", () => {
  const before = service({ a: text }, { Part: { task_id: { type: "uuid", references: "Task" } } });
  const after = structuredClone(before);
  after.entities.Task.fields.b = { type: "int" };
  after.entities.User.fields.name = maybe(text);
  const db = fresh(before);
  put(db, "User", { id: id(1), name: "Ada" });
  put(db, "Task", { id: id(2), a: "x", created_by_id: id(1) });
  put(db, "Part", { id: id(3), task_id: id(2) });
  db.exec(`CREATE TABLE "sessions" ("token" TEXT PRIMARY KEY, "user_id" TEXT REFERENCES "User" ("id"));
    INSERT INTO "sessions" VALUES ('t', '${id(1)}');
    CREATE TABLE "log" ("a" TEXT);
    CREATE INDEX "mine" ON "Task" ("a" DESC);
    CREATE VIEW "seen" AS SELECT "a" FROM "Task";
    CREATE TRIGGER "on_task" AFTER UPDATE ON "Task" BEGIN INSERT INTO "log" VALUES (NEW."a"); END;
    CREATE TRIGGER "on_part" AFTER INSERT ON "Part" BEGIN INSERT INTO "log" SELECT "a" FROM "Task"; END;`);
  change(
    db,
    before,
    after,
    decide(before, after, (m) => void m.run(`UPDATE "Task" SET "b" = 1`)),
  );
  const names = all(
    db,
    `SELECT "name" FROM sqlite_master WHERE "name" IN ('mine', 'seen', 'on_task', 'on_part')`,
  );
  assert.equal(names.length, 4);
  put(db, "Part", { id: id(4), task_id: id(2) });
  assert.deepEqual(all(db, `SELECT * FROM "log"`), [{ a: "x" }, { a: "x" }]);
  assert.deepEqual(all(db, "PRAGMA foreign_key_check"), []);
  assert.throws(() => put(db, "Part", { id: id(5), task_id: id(9) }), /FOREIGN KEY/);
  assert.throws(() => db.exec(`DELETE FROM "User"`), /FOREIGN KEY/);

  // An index by hand on a field that goes cannot be made again, and is not lost without a word.
  const fewer = structuredClone(after);
  delete fewer.entities.Task.fields.a;
  refused(
    db,
    () =>
      migrateDatabase(db, fewer, {
        migrations: folder([
          { name: "0001-change", before, after },
          { name: "0002-fewer", before: after, after: fewer },
        ]),
        loaded: {
          "0001-change": { decides: [], run() {} },
          "0002-fewer": { decides: ["drop Task.a"], run() {} },
        },
      }),
    /mine on Task was made by hand, and cannot be made again/,
  );
});

test("everybody can still sign in after the table of the users was made again", () => {
  const before = service({ a: text });
  const after = structuredClone(before);
  // A new rule on a column makes SQLite make the table again, which drops the old one.
  after.entities.User.fields.name = maybe(text);
  after.entities.User.fields.role = { type: "string" };
  const db = fresh(before);
  put(db, "User", { id: id(1), name: "Ada" });
  db.exec(`INSERT INTO "_vard_auth_accounts" VALUES ('${id(1)}', 'ada', 'a hash', NULL, '${AT}', '${AT}');
    INSERT INTO "_vard_auth_sessions" VALUES ('s', '${id(1)}', 'password', '${AT}', '${AT}', '${AT}');
    INSERT INTO "_vard_auth_links" VALUES ('${id(1)}', 'l', '${AT}', '${AT}')`);
  const auth = () =>
    ["accounts", "sessions", "links"].map((t) => all(db, `SELECT * FROM "_vard_auth_${t}"`));
  const was = auth();
  change(
    db,
    before,
    after,
    decide(before, after, (m) => void m.run(`UPDATE "User" SET "role" = 'member'`)),
  );
  assert.deepEqual(all(db, `SELECT "name", "role" FROM "User"`), [{ name: "Ada", role: "member" }]);
  assert.deepEqual(auth(), was);
  // And an account still goes with its user.
  db.exec(`DELETE FROM "User"`);
  assert.deepEqual(auth(), [[], [], []]);
});

test("the account of a user goes with a user that a migration deletes, and no other account does", () => {
  const before = service({ a: text });
  const after = structuredClone(before);
  after.entities.User.fields.team = { type: "string" };
  const start = () => {
    const db = fresh(before);
    for (const n of [1, 2, 3]) {
      put(db, "User", { id: id(n), name: `user ${n}` });
      if (n === 3) continue;
      db.exec(`INSERT INTO "_vard_auth_accounts" VALUES ('${id(n)}', 'u${n}', 'a hash', NULL, '${AT}', '${AT}');
        INSERT INTO "_vard_auth_sessions" VALUES ('s${n}', '${id(n)}', 'password', '${AT}', '${AT}', '${AT}');
        INSERT INTO "_vard_auth_links" VALUES ('${id(n)}', 'l${n}', '${AT}', '${AT}')`);
    }
    return db;
  };
  const left = (db: DatabaseSync) =>
    ["accounts", "sessions", "links"].map((t) =>
      all(db, `SELECT "user_id" AS "id" FROM "_vard_auth_${t}"`),
    );
  const fill = `UPDATE "User" SET "team" = 'a'`;
  const db = start();
  const remove = decide(before, after, (m) => {
    m.run(`DELETE FROM "User" WHERE "name" <> 'user 1'`);
    m.run(fill);
  });
  const done = change(db, before, after, remove);
  assert.deepEqual(left(db), Array(3).fill([{ id: id(1) }]));
  assert.ok(
    done.lines.includes(
      "1 account went with the users that were deleted, and 1 session and 1 link",
    ),
    done.lines.join("\n"),
  );
  // A user who only got another id was not deleted, and nobody has said what becomes of the account.
  const other = start();
  const renamed = decide(before, after, (m) => {
    m.run(`UPDATE "User" SET "id" = :id WHERE "name" = 'user 1'`, { id: id(7) });
    m.run(fill);
  });
  refused(
    other,
    () => change(other, before, after, renamed),
    /_vard_auth_accounts\.user_id refers to a row that is not there in 1 row/,
  );
});

test("a field with a name that every object has is a field like any other", () => {
  const field = maybe(text);
  const had = service({ a: text, constructor: field } as any);
  const without = service({ a: text });
  assert.deepEqual(
    needs(had, without).map((need) => need.id),
    ["drop Task.constructor"],
  );
  assert.deepEqual(
    needs(without, service({ a: text, constructor: text } as any)).map((need) => need.id),
    ["fill Task.constructor"],
  );
  const ruled = service({ a: text }, {}, { invariants: { constructor: { lit: true } } as any });
  assert.match(needs(without, ruled)[0]!.ask, /The rule constructor of Task is new/);
  const db = fresh(had);
  put(db, "Task", { id: id(1), a: "x", constructor: "Ada & Co" });
  refused(
    db,
    () => migrateDatabase(db, without, { migrations: NO_MIGRATIONS }),
    /Task\.constructor is removed from the service\. 1 row has a value in it/,
  );
  const other = fresh(without);
  put(other, "Task", { id: id(1), a: "x" });
  const filled = service({ a: text, constructor: { ...text, default: "none" } } as any);
  migrateDatabase(other, filled, { migrations: NO_MIGRATIONS });
  assert.deepEqual(all(other, `SELECT "constructor" AS "c" FROM "Task"`), [{ c: "none" }]);
});

// --- Several releases ---------------------------------------------------------------------------

test("a database that skips releases ends as a new one, and a field that was dropped comes back empty", () => {
  const first = service({ a: text, secret: maybe(text) });
  const second = service({ a: text });
  const third = service({ a: text, secret: maybe(text), n: { type: "int", default: 3 } });
  const fourth = service({ a: text, secret: maybe(text), n: { ...text } });
  const releases = [first, second, third, fourth];
  const files = [
    { name: "0001-drop", before: first, after: second },
    { name: "0002-text", before: third, after: fourth },
  ];
  const loaded: Record<string, Migration> = {
    "0001-drop": { decides: ["drop Task.secret"], run() {} },
    "0002-text": {
      decides: ["convert Task.n"],
      run(m) {
        m.run(`UPDATE "Task" SET "_new_n" = CAST("n" AS TEXT)`);
      },
    },
  };
  const at = (release: number): Migrations =>
    folder(files.slice(0, release < 2 ? 0 : release < 4 ? 1 : 2), release);
  for (let from = 1; from <= 4; from++) {
    for (let to = from; to <= 4; to++) {
      const db = new DatabaseSync(":memory:");
      migrateDatabase(db, releases[from - 1]!, { migrations: at(from) });
      const old = releases[from - 1]!.entities.Task.fields;
      put(db, "Task", {
        id: id(1),
        a: "x",
        ...(old.secret ? { secret: "hidden" } : {}),
        ...(old.n ? { n: old.n.type === "int" ? 5 : "5" } : {}),
      });
      migrateDatabase(db, releases[to - 1]!, { migrations: at(to), loaded });
      assert.deepEqual(rules(db), rules(fresh(releases[to - 1]!)), `${from} to ${to}`);
      const [row] = all(db, `SELECT * FROM "Task"`);
      if (from === 1 && to > 2) assert.equal(row!.secret, null, `${from} to ${to}`);
      if (from > 2) assert.equal(row!.secret, "hidden");
      if (to === 4) assert.equal(row!.n, from > 2 ? "5" : "3");
      assert.equal(readRecord(db)!.release, to);
    }
  }
});

test("older code is refused after a release that changed the data, and only then", () => {
  const one = service({ a: text });
  const two = service({ a: text, b: maybe(text) });
  const db = new DatabaseSync(":memory:");
  const start = (doc: Service, release: number) =>
    migrateDatabase(db, doc, { migrations: folder([], release) });
  start(one, 1);
  start(two, 2);
  refused(
    db,
    () => start(one, 1),
    /changed by a newer version of this app \(release 2, .*\)\. This one is release 1/,
  );
  // A view that changed is the same release: nothing about the rows is different.
  start({ ...two, views: { anything: {} } } as never, 2);

  // An index that came and went looks like older code, and is not.
  const index = service({ a: text, b: maybe(text) }, {}, { indexes: [{ fields: ["a"] }] });
  start(index, 3);
  start(two, 4);
  const other = service({ a: { ...text, default: "x" }, b: maybe(text) });
  start(other, 5);
  start(two, 6);
  assert.deepEqual(rules(db), rules(fresh(two)));
});

test("an applied migration that changed, went away or came too late is refused", () => {
  const one = service({ a: text });
  const two = service({ a: text, b: { type: "int" } });
  const fill: Migration = decide(one, two, (m) => void m.run(`UPDATE "Task" SET "b" = 1`));
  const db = fresh(one);
  put(db, "Task", { id: id(1), a: "x" });
  const second = { name: "0002-fill", before: one, after: two };
  const run = (files: Parameters<typeof folder>[0], more: Partial<MigrateOptions> = {}) =>
    migrateDatabase(db, two, { migrations: folder(files, 2), ...more });
  const loaded = { "0002-fill": fill, "0001-late": { decides: [], run() {} } };

  refused(
    db,
    () => run([second]),
    /waits for 1 migration, and the server does not run on it:\n {2}0002-fill\n/,
    /run: node gen\/migrate\.ts\n/,
  );
  const draft = { ...second, released: false };
  refused(db, () => run([draft], { loaded }), /0002-fill is not released, so it can still change/);
  refused(
    db,
    () => run([second], { loaded: { "0002-fill": { ...fill, decides: [] } } }),
    /0002-fill does not decide: fill Task\.b/,
  );
  run([draft], { loaded, unreleased: true });
  assert.equal(run([second]).kind, "same");
  refused(
    db,
    () => run([{ ...second, hash: "other" }]),
    /0002-fill was applied to .*, and the file is another one now/,
  );
  refused(db, () => run([]), /0002-fill is done in .*, and migrations\/ does not have it/);
  const late = { name: "0001-late", before: one, after: one };
  refused(db, () => run([late, second], { loaded }), /0001-late comes before 0002-fill/);
});

test("a table or a column that the record has and the database lacks is a loss, and is not made again", () => {
  const doc = service({ a: text, b: maybe(text) });
  const start = (db: DatabaseSync) => migrateDatabase(db, doc, { migrations: NO_MIGRATIONS });
  const table = fresh(doc);
  table.exec(`DROP TABLE "Task"`);
  refused(
    table,
    () => start(table),
    /had a table for Task, and it is not there now\. Is this the right file/,
  );
  const column = fresh(doc);
  column.exec(`ALTER TABLE "Task" DROP COLUMN "b"`);
  refused(column, () => start(column), /had Task\.b, and it is not there now/);
  const more = fresh(doc);
  more.exec(`ALTER TABLE "Task" ADD COLUMN "c" TEXT`);
  refused(more, () => start(more), /Task\.c is in the database, and not in the service/);
});

test("a table with the name of a new entity is used when it fits, and is never thrown away", () => {
  const doc = service({});
  const more = service({}, { Tag: { name: { ...text, constraints: { max_len: 3 } } } });
  const made = all(fresh(more), `SELECT "sql" FROM sqlite_master WHERE "name" = 'Tag'`)[0]!.sql;
  const start = (sql: string) => {
    const db = fresh(doc);
    db.exec(sql);
    return db;
  };
  const other = start(`CREATE TABLE "Tag" ("name" TEXT); INSERT INTO "Tag" VALUES ('mine')`);
  const run = (db: DatabaseSync) => migrateDatabase(db, more, { migrations: NO_MIGRATIONS });
  refused(other, () => run(other), /There is already a table named Tag/);
  const long = start(made);
  put(long, "Tag", { id: id(1), name: "long" });
  refused(long, () => run(long), /Tag\.name does not fit in 1 row/);
  const fine = start(made);
  put(fine, "Tag", { id: id(1), name: "abc" });
  run(fine);
  assert.equal(all(fine, `SELECT * FROM "Tag"`).length, 1);
});

test("a name that differs only in upper and lower case is refused in words, and has a way", () => {
  const before = service({}, { TodoItem: { n: text } });
  const after = service({}, { Todoitem: { n: text } });
  const why = /TodoItem and Todoitem are the same name to the database.*in one release/;
  const db = fresh(before);
  put(db, "TodoItem", { id: id(1), n: "x" });
  refused(db, () => migrateDatabase(db, after, { migrations: NO_MIGRATIONS }), why, /Nothing was/);
  refused(
    db,
    () =>
      change(
        db,
        before,
        after,
        decide(before, after, () => {}),
      ),
    why,
  );
  const both = new DatabaseSync(":memory:");
  const twice = service({}, { TodoItem: { n: text }, Todoitem: { n: text } });
  refused(both, () => migrateDatabase(both, twice, { migrations: NO_MIGRATIONS }), why);
  const byHand = fresh(service({}));
  byHand.exec(`CREATE TABLE "todoitem" ("a" TEXT)`);
  refused(
    byHand,
    () => migrateDatabase(byHand, after, { migrations: NO_MIGRATIONS }),
    /todoitem and Todoitem are the same name/,
  );

  // By way of another name, also in one go.
  const between = service({}, { Item: { n: text } });
  const copy = (to: string, from: string) => (m: MigrationDb) =>
    void m.run(`INSERT INTO "${to}" SELECT * FROM "${from}"`);
  migrateDatabase(db, after, {
    migrations: folder([
      { name: "0001-item", before, after: between },
      { name: "0002-todo", before: between, after },
    ]),
    loaded: {
      "0001-item": decide(before, between, copy("Item", "TodoItem")),
      "0002-todo": decide(between, after, copy("Todoitem", "Item")),
    },
  });
  assert.equal(all(db, `SELECT * FROM "Todoitem"`).length, 1);
});

// --- A database without a record ----------------------------------------------------------------

/** What an earlier vard-app left: the tables, and nothing that says what they were made from. */
function unrecorded(doc: Service, edit = (sql: string) => sql) {
  const db = new DatabaseSync(":memory:");
  db.exec(edit(schemaSql(doc)));
  db.exec(`DROP TABLE "_vard_schema"`);
  return db;
}

test("a database without a record is taken over where it fits, and is given one", () => {
  const one = service({ a: { ...text, constraints: { max_len: 2 } }, old: maybe(text) });
  const two = service({ a: text, b: { type: "int" } });
  const three = service({ a: text, b: { type: "int" }, c: maybe(text) }, { Tag: { n: text } });
  const migrations = folder([{ name: "0001-b", before: one, after: two }], 3);
  const loaded = {
    "0001-b": decide(one, two, (m) => void m.run(`UPDATE "Task" SET "b" = 1`)),
  };

  const same = unrecorded(three);
  put(same, "Task", { id: id(1), a: "x", b: 2 });
  const adopted = migrateDatabase(same, three, { migrations });
  assert.equal(adopted.kind, "adopted");
  assert.deepEqual(readRecord(same)!.migrations, [{ name: "0001-b", hash: null }]);

  // Behind by what loses nothing. The rows are not checked against a limit they were stored with.
  const behind = unrecorded(two);
  put(behind, "Task", { id: id(1), a: "x", b: 2 });
  migrateDatabase(behind, three, { migrations });
  assert.deepEqual(rules(behind), rules(fresh(three)));

  const older = unrecorded(one);
  put(older, "Task", { id: id(1), a: "too long", old: "y" });
  refused(older, () => migrateDatabase(older, three, { migrations }), /waits for 1 migration/);
  migrateDatabase(older, three, { migrations, loaded });
  assert.deepEqual(rules(older), rules(fresh(three)));
  assert.deepEqual(readRecord(older)!.migrations, [{ name: "0001-b", hash: "hash of 0001-b" }]);

  const neither = unrecorded(service({ a: { type: "int" }, z: text }));
  refused(
    neither,
    () => migrateDatabase(neither, three, { migrations }),
    /has no record of its service, and fits neither this service nor any file in migrations\//,
    /Task\.a is INTEGER in the database, and TEXT in the service\./,
    /Task\.z is in the database, and not in the service\./,
    /npx vard-app release --from/,
  );
});

test("a migration does the same to a database without a record as to one with, also past releases without one", () => {
  const source = { ...text, default: "unknown" };
  const first = service({ a: text });
  // What needed no migration: a default, an empty field, a list and an entity.
  const second = service(
    { a: text, source, chance: maybe({ type: "int" }), tags: { ...text, array: true } },
    { Tag: { n: text } },
  );
  const third = service(
    {
      a: text,
      source,
      chance: { type: "decimal", scale: 1 },
      tags: { ...text, array: true },
      tier: text,
    },
    { Tag: { n: text } },
  );
  const migrations = folder([{ name: "0001-tier", before: second, after: third }], 3);
  const loaded = {
    "0001-tier": decide(second, third, (m) => {
      m.run(
        `UPDATE "Task" SET "tier" = CASE WHEN "source" = 'unknown' THEN 'basic' ELSE 'known' END`,
      );
      m.run(`UPDATE "Task" SET "_new_chance" = COALESCE("chance", 0) || '.5'`);
      m.run(
        `INSERT INTO "Tag" ("id", "created_at", "updated_at", "version", "n") SELECT "id", "created_at", "updated_at", 1, "tags" FROM "Task"`,
      );
    }),
  };
  const results = [unrecorded(first), fresh(first), unrecorded(second), fresh(second)].map((db) => {
    const has = shape(db).get("Task")!.columns.has("source");
    put(db, "Task", { id: id(1), a: "x", ...(has ? { source: "unknown" } : {}) });
    migrateDatabase(db, third, { migrations, loaded });
    assert.deepEqual(rules(db), rules(fresh(third)));
    const { updated_at, ...task } = all(db, `SELECT * FROM "Task"`)[0]!;
    return { task, tags: all(db, `SELECT "n" FROM "Tag"`) };
  });
  assert.deepEqual(
    [results[0]!.task.source, results[0]!.task.tier, results[0]!.task.chance],
    ["unknown", "basic", "0.5"],
  );
  for (const result of results.slice(1)) assert.deepEqual(result, results[0]);
});

test("a rule that came with a field an unrecorded database lacks is checked when the migration is done", () => {
  const extra = (ok: string): Extra => ({
    invariants: { known: { op: "eq", left: { var: "row.source" }, right: { lit: ok } } },
  });
  const source = { ...text, default: "unknown" };
  const first = service({ a: text });
  const second = service({ a: text, source }, {}, extra("known"));
  const third = service({ a: text, source, n: maybe(text) }, {}, extra("known"));
  const migrations = folder([{ name: "0001-known", before: second, after: third }], 3);
  const start = () => {
    const db = unrecorded(first);
    put(db, "Task", { id: id(1), a: "x" });
    return db;
  };
  const left = start();
  refused(
    left,
    () =>
      migrateDatabase(left, third, {
        migrations,
        adopt: "start",
        loaded: { "0001-known": { decides: [], run() {} } },
      }),
    /The rule known of Task does not hold in 1 row/,
  );
  // The rows break the rule before the migration, and it is what mends them.
  const mended = start();
  migrateDatabase(mended, third, {
    migrations,
    adopt: "start",
    loaded: {
      "0001-known": {
        decides: [],
        run(m) {
          m.run(`UPDATE "Task" SET "source" = 'known'`);
        },
      },
    },
  });
  assert.deepEqual(rules(mended), rules(fresh(third)));
});

test("a database without a record is refused when it has rows of an entity that nothing here knows", () => {
  const before = service({ a: text }, { Ledger: { n: text } });
  const start = (rows: number) => {
    const db = unrecorded(before);
    for (let i = 1; i <= rows; i++) put(db, "Ledger", { id: id(i), n: "x" });
    return db;
  };
  const renamed = service({ a: text }, { Journal: { n: text } });
  const removed = service({ a: text });
  const run = (db: DatabaseSync, doc: Service, more: Partial<MigrateOptions> = {}) =>
    migrateDatabase(db, doc, { migrations: NO_MIGRATIONS, ...more });
  const said = [
    /Ledger is in the database with 2 rows, and not in the service\./,
    /npx vard-app release --from/,
  ];
  for (const doc of [renamed, removed]) {
    const db = start(2);
    refused(db, () => run(db, doc), ...said);
    refused(db, () => run(db, doc, { adopt: "start" }), ...said);
  }
  // The database of another service, which shares no more than User with this one.
  const foreign = unrecorded(service({}, { Invoice: { n: text } }));
  foreign.exec(`DROP TABLE "Task"`);
  put(foreign, "Invoice", { id: id(1), n: "x" });
  refused(foreign, () => run(foreign, removed), /Invoice is in the database with 1 row, and not/);
  foreign.exec(`DROP TABLE "User"; DROP TABLE "_vard_options"`);
  refused(foreign, () => run(foreign, removed), /Invoice is in the database with 1 row, and not/);

  // With what is in use written down, a migration takes the rows along.
  const moved = start(2);
  const migrations = folder([{ name: "0001-journal", before, after: renamed }]);
  const copy = decide(before, renamed, (m) => {
    m.run(`INSERT INTO "Journal" SELECT * FROM "Ledger"`);
  });
  run(moved, renamed, { migrations, loaded: { "0001-journal": copy } });
  assert.equal(all(moved, `SELECT * FROM "Journal"`).length, 2);

  // An empty one has nothing to miss, and a table that is no entity is nobody's business.
  const empty = start(0);
  empty.exec(`CREATE TABLE "Plain" ("a" TEXT); INSERT INTO "Plain" VALUES ('x');
    CREATE TABLE "sessions" ("id" TEXT, "created_at" TEXT, "updated_at" TEXT, "version" INTEGER);
    INSERT INTO "sessions" VALUES ('x', 'x', 'x', 1);`);
  const done = run(empty, removed);
  assert.equal(done.kind, "adopted");
  assert.match(done.lines.join("\n"), /the table Ledger is empty and not in the service/);
  assert.equal(run(empty, removed).kind, "same");
});

test("a database that fits both before and after a migration is not guessed about", () => {
  const doc = service({ code: text });
  const migrations = folder([{ name: "0001-codes", before: doc, after: doc }]);
  let ran = 0;
  const loaded = {
    "0001-codes": {
      decides: [],
      run() {
        ran += 1;
      },
    },
  };
  const db = unrecorded(doc);
  refused(
    db,
    () => migrateDatabase(db, doc, { migrations, loaded }),
    /none of them: node gen\/migrate\.ts --adopt start/,
    /0001-codes: node gen\/migrate\.ts --adopt 0001-codes/,
  );
  refused(
    db,
    () => migrateDatabase(db, doc, { migrations, loaded, adopt: "0009-x" }),
    /is not as it is after 0009-x/,
  );
  migrateDatabase(db, doc, { migrations, loaded, adopt: "start" });
  assert.equal(ran, 1);
  const done = unrecorded(doc);
  migrateDatabase(done, doc, { migrations, loaded, adopt: "0001-codes" });
  assert.equal(ran, 1);
});

test("a rule that a table changed by hand lacks is put in place, and never over rows that break it", () => {
  const doc = service({
    code: { ...text, unique: true },
    owner_id: maybe({ type: "uuid", references: "User" }),
  });
  const loosen = (sql: string) =>
    sql
      .replace(`"code" TEXT NOT NULL UNIQUE`, `"code" TEXT NOT NULL`)
      .replace(`"owner_id" TEXT REFERENCES "User" ("id")`, `"owner_id" TEXT`)
      .replace(/(CREATE TABLE IF NOT EXISTS "Task"[\s\S]*?\)) STRICT/, "$1");
  const fine = unrecorded(doc, loosen);
  assert.notDeepEqual(rules(fine), rules(fresh(doc)));
  put(fine, "Task", { id: id(1), code: "A" });
  migrateDatabase(fine, doc, { migrations: NO_MIGRATIONS });
  assert.deepEqual(rules(fine), rules(fresh(doc)));

  const db = unrecorded(doc, loosen);
  db.exec("PRAGMA foreign_keys = OFF");
  put(db, "Task", { id: id(1), code: "A", owner_id: id(9) });
  put(db, "Task", { id: id(2), code: "A" });
  db.exec("PRAGMA foreign_keys = ON");
  refused(
    db,
    () => migrateDatabase(db, doc, { migrations: NO_MIGRATIONS }),
    /Task\.code must be different in every row, and 1 value is in more than one, such as "A"/,
    /Task\.owner_id refers to a User that is not there in 1 row/,
  );
  // The way out is a migration that only changes rows.
  migrateDatabase(db, doc, {
    migrations: folder([{ name: "0001-codes", before: doc, after: doc }]),
    adopt: "start",
    loaded: {
      "0001-codes": {
        decides: [],
        run(m) {
          m.run(`UPDATE "Task" SET "code" = 'B' WHERE "id" = :id`, { id: id(2) });
          m.run(`UPDATE "Task" SET "owner_id" = NULL`);
        },
      },
    },
  });
  assert.deepEqual(rules(db), rules(fresh(doc)));
});

// --- Backup -------------------------------------------------------------------------------------

test("when the backup cannot be written nothing is changed, and a backup never replaces a file", () =>
  temporary((dir) => {
    const path = join(dir, "a.db");
    const db = new DatabaseSync(path);
    migrateDatabase(db, service({ a: text }), { migrations: NO_MIGRATIONS });
    put(db, "Task", { id: id(1), a: "x" });
    const target = join(dir, "copy.db");
    writeFileSync(target, "mine");
    assert.throws(() => backupDatabase(path, target), /is already there/);
    const before = everything(db);
    // A folder with the name of the half written backup: it can be neither removed nor written.
    const real = Date;
    const time = new Date("2027-01-02T03:04:05.000Z");
    mkdirSync(join(dir, "a.db.before-2-20270102T030405Z.db.partial"));
    globalThis.Date = class extends real {
      constructor() {
        super(time);
      }
    } as never;
    Object.assign(globalThis.Date, { now: () => time.getTime() });
    try {
      assert.throws(
        () => migrateDatabase(db, service({ a: maybe(text) }), { migrations: NO_MIGRATIONS }),
        /The backup could not be written \(.*\), so nothing was changed/,
      );
    } finally {
      globalThis.Date = real;
    }
    assert.deepEqual(everything(db), before);
    if (process.platform !== "win32") {
      const mode = statSync(path).mode & 0o777;
      backupDatabase(path, join(dir, "other.db"));
      assert.equal(statSync(join(dir, "other.db")).mode & 0o777, mode);
    }
    db.close();
    assert.equal(existsSync(join(dir, "copy.db.partial")), false);
  }));

test("a large whole number in a row is told about, and does not stop the reading", () => {
  const before = service({ n: { type: "int" } });
  const after = service({ n: { type: "int", constraints: { max: 10 } } });
  const db = fresh(before);
  addFunctions(db);
  db.exec(
    `INSERT INTO "Task" ("id", "created_at", "updated_at", "version", "n") VALUES ('${id(1)}', '${AT}', '${AT}', 1, 9223372036854775807)`,
  );
  refused(
    db,
    () => migrateDatabase(db, after, { migrations: NO_MIGRATIONS }),
    /Task\.n does not fit in 1 row/,
  );
});

// --- More than one process ----------------------------------------------------------------------

const child = fileURLToPath(new URL("migrate-child.ts", import.meta.url));
const node = (...args: string[]) => ["--disable-warning=ExperimentalWarning", child, ...args];
const runs = (...args: string[]) =>
  spawnSync(process.execPath, node(...args), { encoding: "utf8" });
const starts = (...args: string[]) =>
  new Promise<{ status: number | null; out: string }>((done) => {
    const started = spawn(process.execPath, node(...args));
    let out = "";
    started.stdout.on("data", (data) => {
      out += data;
    });
    started.stderr.on("data", (data) => {
      out += data;
    });
    started.on("close", (status) => done({ status, out }));
  });

test("a process that is stopped in the middle changes nothing, and the next one does all of it", () =>
  temporary((dir) => {
    for (const point of ["before", "ran", "backup", "commit"]) {
      const path = join(dir, `${point}.db`);
      assert.equal(runs("make", path).status, 0);
      const stopped = runs("migrate", path, point);
      assert.notEqual(stopped.status, 0, point);
      const db = new DatabaseSync(path);
      assert.equal(readRecord(db)!.generation, 1, point);
      assert.equal(shape(db).get("Task")!.columns.has("b"), false, point);
      db.close();
      const next = runs("migrate", path, "never");
      assert.deepEqual([next.status, next.stdout.trim()], [0, "changed"], next.stderr);
      const after = new DatabaseSync(path);
      assert.equal(readRecord(after)!.generation, 2);
      assert.equal(all(after, `SELECT COUNT(*) AS n FROM "Task" WHERE "b" = 1`)[0]!.n, 2000);
      after.close();
    }
  }));

test("two that change a database at once: one does it, and the other finds nothing to do", () =>
  temporary(async (dir) => {
    const path = join(dir, "a.db");
    assert.equal(runs("make", path).status, 0);
    const both = await Promise.all([starts("migrate", path), starts("migrate", path)]);
    assert.deepEqual(both.map(({ status, out }) => `${status} ${out.trim()}`).sort(), [
      "0 changed",
      "0 same",
    ]);
    const db = new DatabaseSync(path);
    assert.equal(all(db, `SELECT * FROM "_vard_schema"`).length, 2);
    db.close();
    assert.equal(readdirSync(dir).filter((name) => name.includes(".before-")).length, 1);
  }));

test("two servers that start at once on a new database both start", () =>
  temporary(async (dir) => {
    for (let round = 0; round < 20; round++) {
      const path = join(dir, `${round}.db`);
      const both = await Promise.all([starts("serve", path), starts("serve", path)]);
      for (const { status, out } of both) assert.equal(status, 0, out);
    }
  }));

// --- A server that is running -------------------------------------------------------------------

test("a server whose tables were changed under it answers 503 to everything, and stores nothing", () =>
  temporary(async (dir) => {
    const path = join(dir, "a.db");
    const db = casework.openDatabase(path);
    const logged: string[] = [];
    const app = casework.createApp({
      db,
      authenticate: async (request, read) => {
        const given = JSON.parse(request.headers.actor!);
        if (given.asks) await read((tx) => tx.User.count());
        return given;
      },
      log: (entry) => void logged.push(entry.event),
    });
    const ada = await app.system((tx) => tx.User.create({ name: "Ada" }));
    const actor = { id: ada.id, role: "caseworker", client: "web" };
    const call = (path: string, body: unknown, headers: Record<string, string> = {}, as = actor) =>
      app.call({
        method: path.split("/").length > 4 ? "GET" : "POST",
        path,
        headers: { "content-type": "application/json", actor: JSON.stringify(as), ...headers },
        body: typeof body === "string" ? Buffer.from(body) : Buffer.from(JSON.stringify(body)),
      });
    assert.equal((await call("/commands/case.report", { title: "One" })).status, 200);
    const [found] = all(db, `SELECT "id" FROM "Case"`);
    assert.equal(app.databaseFits(), true);

    // Another process puts a newer version of the app in place.
    const newer = structuredClone(casework.doc);
    newer.entities.Case.fields.due_on = { type: "date", nullable: true };
    const other = new DatabaseSync(path);
    migrateDatabase(other, newer, { migrations: NO_MIGRATIONS });
    const before = everything(other);

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("latin1");
    const replies = [
      await call("/views/case.list", {}),
      await call("/commands/case.report", { title: "Two" }),
      await call("/options/case_category", {}),
      await call("/options/case_category/create", { key: "a", label: "A" }),
      await call("/files/case.addPhoto/image", jpeg, {
        "content-type": "image/jpeg",
        "vard-filename": "a.jpg",
      }),
      await call(`/files/CasePhoto/${found!.id}/image`, ""),
      await call("/views/case.list", {}, {}, { ...actor, asks: true } as never),
    ];
    for (const reply of replies) {
      assert.deepEqual([reply.status, (reply.json as any).code], [503, "DatabaseChanged"]);
    }
    await assert.rejects(
      app.system((tx) => tx.User.create({ name: "Bo" })),
      (err: any) => err.code === "DatabaseChanged",
    );
    assert.equal(app.databaseFits(), false);
    assert.deepEqual(everything(other), before);
    assert.equal(logged.filter((entry) => entry === "database_changed").length, 1);
    other.close();
    db.close();
  }));

test("an event is marked as sent while a command waits for a port, and the mark outlives that command", async () => {
  const Made = event("Made", { payload: { name: f.string() } });
  const Slow = port("Slow", { methods: { wait: { input: {}, output: {} } } });
  const Thing = entity("Thing", {
    fields: { name: f.string() },
    visibility: { row: allow.authenticated(), open: ["name"] },
  });
  const doc = compile(
    defineService({
      service: { id: "things", name: "Things", version: "1.0.0" },
      clients: {
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
      },
      roles: ["member"],
      entities: [Thing],
      events: [Made],
      ports: [Slow],
      views: [view("thing.list", { from: Thing, fields: ["id", "name"] })],
      commands: [
        command("thing.make", {
          access: allow.authenticated(),
          idempotency: "optional",
          input: { name: f.string() },
          writes: [write.create(Thing, "name")],
          emits: [Made],
        }),
        command("thing.wait", { access: allow.authenticated(), uses_ports: [Slow] }),
      ],
    }),
  );
  const db = new DatabaseSync(":memory:");
  const later = () => {
    let done = () => {};
    let fail = (_: Error) => {};
    const promise = new Promise<void>((resolve, reject) => {
      done = resolve;
      fail = reject;
    });
    return { promise, done, fail };
  };
  const [slow, sending] = [later(), later()];
  const events: string[] = [];
  const logged: string[] = [];
  const app = createApp({
    doc,
    db,
    authenticate: (request) => JSON.parse(request.headers.actor!),
    log: (entry) => void logged.push(entry.event),
    ports: { Slow: { wait: () => slow.promise } },
    onEvent: async (e) => {
      events.push(e.payload.name);
      if (e.payload.name === "one") await sending.promise;
    },
    handlers: {
      "thing.make": (ctx) => {
        ctx.tx.Thing.create({ name: ctx.input.name });
        ctx.emit("Made", { name: ctx.input.name });
      },
      "thing.wait": (ctx) => ctx.ports.Slow.wait({}),
    },
  });
  const user = await app.system((tx) => tx.User.create({ name: "Ada", email: "a@example.com" }));
  const call = (name: string, input: object, key?: string) =>
    app.call({
      method: "POST",
      path: `/commands/${name}`,
      headers: {
        "content-type": "application/json",
        actor: JSON.stringify({ id: user.id, role: "member", client: "web" }),
        ...(key ? { "idempotency-key": key } : {}),
      },
      body: Buffer.from(JSON.stringify(input)),
    });
  const turn = () => new Promise((done) => setTimeout(done, 20));
  assert.equal((await call("thing.make", { name: "one" }, "k")).status, 200);
  await turn();
  assert.deepEqual(events, ["one"]);
  const waiting = call("thing.wait", {});
  await turn();
  sending.done();
  await turn();
  slow.fail(new Error("The port is down."));
  assert.equal((await waiting).status, 500);
  await turn();
  assert.deepEqual(all(db, `SELECT "delivered_at" IS NULL AS "waits" FROM "_vard_events"`), [
    { waits: 0 },
  ]);
  // Two that come close after each other are both sent, and each once.
  await Promise.all([call("thing.make", { name: "two" }), call("thing.make", { name: "three" })]);
  await turn();
  assert.deepEqual(events, ["one", "two", "three"]);
  assert.deepEqual(logged, ["internal_error"]);

  // An answer that is remembered is not given by a server that must start again.
  assert.equal(
    (await call("thing.make", { name: "one" }, "k")).headers["Idempotent-Replayed"],
    "true",
  );
  db.exec(`UPDATE "_vard_schema" SET "applied_at" = '2027-05-05T00:00:00.000Z'`);
  assert.equal((await call("thing.make", { name: "one" }, "k")).status, 503);
});

// --- An app that was made before this -----------------------------------------------------------

test("a database made by vard-app 0.1.2 starts as it is, and is left alone when it does not fit", () =>
  temporary((dir) => {
    const path = join(dir, "data", "tasks.db");
    const start = () => {
      const db = tasks.openDatabase(path);
      const logged: string[] = [];
      try {
        tasks.createApp({ db, authenticate: () => null, log: (e) => void logged.push(e.event) });
        return { rows: everything(db), logged };
      } finally {
        db.close();
      }
    };
    const old = fileURLToPath(new URL("fixtures/databases/v0.1.2.db", import.meta.url));
    tasks.openDatabase(path).close();
    copyFileSync(old, path);
    const before = new DatabaseSync(path);
    const was = everything(before);
    const fewer = structuredClone(tasks.doc);
    delete fewer.entities.Task.fields.cost;
    refused(
      before,
      () => migrateDatabase(before, fewer, { migrations: NO_MIGRATIONS }),
      /has no record of its service/,
    );
    before.close();
    const { rows, logged } = start();
    // What the runtime has for itself is added, and is empty.
    const added = (name: unknown) =>
      /^(sqlite_autoindex_)?_vard_(schema|meta|schedule|auth_|events_waiting)/.test(String(name));
    const own = ([name]: unknown[]) => !added(name);
    assert.deepEqual(rows.rows.filter(own), was.rows);
    // A table it had got a column that is empty in every row.
    const [client, rest] = [', "client" TEXT) STRICT', ") STRICT"];
    assert.equal(rows.sql.filter((item) => String(item.sql).endsWith(client)).length, 1);
    assert.deepEqual(
      rows.sql
        .filter((item) => !added(item.name))
        .map((item) => ({ ...item, sql: item.sql && String(item.sql).replace(client, rest) })),
      was.sql.map((item) => ({ ...item })),
    );
    for (const name of ["_vard_schedule", "_vard_auth_accounts", "_vard_events_waiting"]) {
      assert.ok(
        rows.sql.some((item) => item.name === name),
        name,
      );
    }
    assert.deepEqual(logged, ["database_migrated"]);
    // Only a record was added, which takes nothing from anyone: no backup.
    assert.deepEqual(readdirSync(join(dir, "data")), ["tasks.db"]);
    assert.deepEqual(start().logged, []);
  }));
