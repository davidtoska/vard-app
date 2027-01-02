// The database follows the service: what it was made from is recorded in it, changes that lose
// nothing are made here, and everything else waits for a migration that somebody wrote.
//
// All of it is one transaction. A change that is refused leaves the database as it was, so the
// version of the app that ran before can be started again.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseValue } from "vard-format";
import { backupDatabase } from "./backup.ts";
import {
  dataPart,
  fieldsOf,
  type Migration,
  type MigrationDb,
  type MigrationFile,
  type Migrations,
  type Need,
  needs,
  sameData,
  sameTable,
  Undecided,
  undecided,
} from "./changes.ts";
import { brokenRules } from "./conditions.ts";
import {
  addFunctions,
  addStartOptions,
  databaseFile,
  EMPTY_LIST,
  fromDb,
  isBusy,
  isForPeople,
  missingColumns,
  missingOptions,
  outsideEnum,
  q,
  schemaSql,
  sqlType,
  toDb,
  unknownValues,
  useWal,
} from "./schema.ts";
import { canonicalJson, type Doc, defaultOf, type FieldDef, onlyOwn, uuidv7 } from "./util.ts";

type Row = Record<string, any>;

/** The database and the service do not fit, and nothing was changed. */
export class DatabaseRefused extends Error {
  declare problems: string[];
  constructor(message: string, problems: string[] = []) {
    super(message);
    // Not listed, so that Node prints the message and nothing after it.
    Object.defineProperty(this, "name", { value: "DatabaseRefused" });
    Object.defineProperty(this, "problems", { value: problems });
    // The one who starts a server reads what to do, and not where in the runtime it was said.
    this.stack = message;
  }
}

// --- The tables that are there ------------------------------------------------------------------

interface Column {
  type: string;
  /** Whether it has a list, which its default says. */
  list: boolean;
  required: boolean;
  /** The table it refers to. */
  refers: string | null;
}
interface Index {
  unique: boolean;
  columns: (string | null)[];
  sql: string;
}
interface Table {
  sql: string;
  strict: boolean;
  columns: Map<string, Column>;
  /** Columns that SQLite works out, which only someone who changed the table by hand has made. */
  computed: string[];
  /** The columns that must be different together, and whether the table itself says so. */
  unique: Map<string, boolean>;
  indexes: Map<string, Index>;
}
type Shape = Map<string, Table>;

const keyOf = (columns: string[]) => [...columns].sort().join("+");

/** Every table of the database as it is, whoever made it. */
export function shape(db: DatabaseSync): Shape {
  const all = (sql: string) => db.prepare(sql).all() as Row[];
  const out: Shape = new Map();
  const sql = new Map(
    all(`SELECT "type" || ':' || "name" AS "key", "sql" FROM main.sqlite_master`).map((row) => [
      row.key,
      row.sql,
    ]),
  );
  for (const found of all("PRAGMA main.table_list")) {
    if (found.type !== "table" || found.name.startsWith("sqlite_")) continue;
    const table = q(found.name);
    const refers = new Map(
      all(`PRAGMA main.foreign_key_list(${table})`).map((key) => [key.from, key.table]),
    );
    const columns = new Map<string, Column>();
    const computed: string[] = [];
    for (const c of all(`PRAGMA main.table_xinfo(${table})`)) {
      if (c.hidden) computed.push(c.name);
      else {
        // A primary key has a value, whether or not the table says so.
        const required = Boolean(c.notnull) || c.pk > 0;
        const list = c.dflt_value === EMPTY_LIST;
        columns.set(c.name, { type: c.type, list, required, refers: refers.get(c.name) ?? null });
      }
    }
    const unique = new Map<string, boolean>();
    const indexes = new Map<string, Index>();
    for (const index of all(`PRAGMA main.index_list(${table})`)) {
      const names = all(`PRAGMA main.index_info(${q(index.name)})`).map((c) => c.name);
      const whole = index.unique && !index.partial && !names.includes(null);
      if (whole) {
        const key = keyOf(names);
        unique.set(key, unique.get(key) || index.origin !== "c");
      }
      if (index.origin === "c") {
        indexes.set(index.name, {
          unique: Boolean(index.unique),
          columns: names,
          sql: sql.get(`index:${index.name}`),
        });
      }
    }
    out.set(found.name, {
      sql: sql.get(`table:${found.name}`),
      strict: Boolean(found.strict),
      columns,
      computed,
      unique,
      indexes,
    });
  }
  return out;
}

/** The tables as the service wants them: those SQLite makes from its SQL. */
function wanted(doc: Doc): Shape {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(schemaSql(doc));
    return shape(db);
  } finally {
    db.close();
  }
}

const isSystem = (table: string) => table.startsWith("_vard_");
const sameIndex = (a: Index | undefined, b: Index) =>
  a !== undefined && a.unique === b.unique && a.columns.join() === b.columns.join();

/** Whether a table must be made again to become the one that is wanted. Indexes are apart. */
function differs(have: Table, want: Table): boolean {
  if (!have.strict && want.strict) return true;
  if (have.columns.size !== want.columns.size) return true;
  for (const [name, b] of want.columns) {
    const a = have.columns.get(name);
    if (!a || a.type !== b.type || a.list !== b.list) return true;
    if (a.required !== b.required || a.refers !== b.refers) return true;
  }
  for (const [key, inTable] of want.unique) if (inTable && !have.unique.has(key)) return true;
  for (const [key, inTable] of have.unique) if (inTable && !want.unique.has(key)) return true;
  return false;
}

/** Whether nothing is left to do in the tables. Tables the service does not know are not looked at. */
function fits(have: Shape, want: Shape): boolean {
  for (const [name, b] of want) {
    const a = have.get(name);
    if (!a) return false;
    if (isSystem(name)) {
      // A newer version may have added to them, and never takes anything away.
      for (const column of b.columns.keys()) if (!a.columns.has(column)) return false;
    } else if (differs(a, b)) return false;
    for (const [index, def] of b.indexes) if (!sameIndex(a.indexes.get(index), def)) return false;
  }
  return true;
}

interface NewColumn extends Column {
  name: string;
  unique: boolean;
  /** The column whose values it gets. None: it is empty. */
  from: string | null;
}

/**
 * Makes a table again with these columns, and copies its rows. What other tables say about it
 * stays as it is, and so do the indexes and the triggers that somebody made by hand.
 */
function rebuild(c: Work, table: string, columns: NewColumn[], own: Set<string>): void {
  const { db } = c;
  const lost = c.have.get(table)!.computed;
  if (lost.length) {
    throw new DatabaseRefused(
      `${table}.${lost.join(", ")} is worked out by the database, which somebody made by hand, and ${table} must be made again without it. Nothing was changed. Remove it first.`,
    );
  }
  const saved = db
    .prepare(
      `SELECT "type", "name", "sql" FROM main.sqlite_master WHERE "tbl_name" = :table AND "type" IN ('index', 'trigger') AND "sql" IS NOT NULL`,
    )
    .all({ table }) as Row[];
  const lines = columns.map((column) => {
    let line = `  ${q(column.name)} ${column.type}`;
    if (column.name === "id") line += " PRIMARY KEY";
    else if (column.required) line += " NOT NULL";
    if (column.list) line += ` DEFAULT ${EMPTY_LIST}`;
    if (column.unique && column.name !== "id") line += " UNIQUE";
    if (column.refers) line += ` REFERENCES ${q(column.refers)} ("id")`;
    return line;
  });
  const copied = columns.filter((column) => column.from !== null);
  const made = q(`_vard_new_${table}`);
  db.exec(`CREATE TABLE ${made} (\n${lines.join(",\n")}\n) STRICT;
    INSERT INTO ${made} (${copied.map((x) => q(x.name)).join(", ")})
      SELECT ${copied.map((x) => q(x.from!)).join(", ")} FROM ${q(table)} ORDER BY "id";
    DROP TABLE ${q(table)};
    ALTER TABLE ${made} RENAME TO ${q(table)};`);
  for (const item of saved) {
    if (own.has(item.name)) continue;
    try {
      db.exec(item.sql);
    } catch (err: any) {
      throw new DatabaseRefused(
        `The ${item.type} ${item.name} on ${table} was made by hand, and cannot be made again after the change: ${err.message}. Nothing was changed. Remove it or change it first.`,
      );
    }
  }
  c.changed = true;
}

// --- The record ---------------------------------------------------------------------------------

/** A migration the database is done with. Without a hash it never ran: it was not needed. */
interface Accounted {
  name: string;
  hash: string | null;
}
export interface SchemaRecord {
  generation: number;
  kind: "new" | "adopted" | "changed";
  release: number;
  service: Doc;
  migrations: Accounted[];
  steps: string[];
  backup: string | null;
  made_by: string;
  applied_at: string;
}

const hasTable = (db: DatabaseSync, name: string) =>
  db
    .prepare(`SELECT 1 FROM main.sqlite_master WHERE "type" = 'table' AND "name" = :name`)
    .get({ name }) !== undefined;

/** What the database says it was made from, or null when it says nothing. */
export function readRecord(db: DatabaseSync): SchemaRecord | null {
  if (!hasTable(db, "_vard_schema")) return null;
  const row = db.prepare(`SELECT * FROM "_vard_schema" ORDER BY "generation" DESC LIMIT 1`).get() as
    | Row
    | undefined;
  if (!row) return null;
  return {
    ...(row as SchemaRecord),
    service: JSON.parse(row.service),
    migrations: JSON.parse(row.migrations),
    steps: JSON.parse(row.steps),
  };
}

/** A text that is another one when the tables have been changed. A running server compares it. */
export function generationOf(db: DatabaseSync): string {
  try {
    const row = db
      .prepare(
        `SELECT "generation", "applied_at" FROM "_vard_schema" ORDER BY "generation" DESC LIMIT 1`,
      )
      .get() as Row | undefined;
    return row ? `${row.generation} ${row.applied_at}` : "";
  } catch (err: any) {
    // The table is gone, so this is another database. Anything else is a real error.
    if (err?.errcode === 1) return "";
    throw err;
  }
}

// --- One change of the service ------------------------------------------------------------------

interface Work {
  db: DatabaseSync;
  now: string;
  /** Where the service is: its day is the default of a field that says today. */
  zone: string;
  have: Shape;
  /** True when a table of the service was changed, so that the database before is worth keeping. */
  changed: boolean;
  lines: string[];
}

interface Running {
  file: MigrationFile;
  migration: Migration;
}

const count = (db: DatabaseSync, sql: string, params: Row = {}) =>
  Number((db.prepare(sql).get(params as never) as Row).n);
const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
const have = (n: number) => `${rows(n)} ${n === 1 ? "has" : "have"}`;
const converted = (field: string) => `_new_${field}`;

/**
 * Takes the database from one service to the next. What a migration does comes between two
 * halves: first everything is made as loose as both services need, and last as strict as the new
 * one is, when the rows are checked. `late` are the fields that `fillIn` has added, which no rule
 * has been checked with yet.
 */
function step(
  c: Work,
  from: Doc,
  to: Doc,
  running?: Running,
  late: (entity: string, field: string) => boolean = () => false,
): void {
  const { db } = c;
  const want = wanted(to);
  const decides = running?.migration.decides ?? [];
  const wants = needs(from, to);
  const kindsOf = (entity: string, field: string) =>
    new Set(wants.filter((n) => n.entity === entity && n.field === field).map((n) => n.kind));
  const before = running?.file.before ?? from;
  const names = new Set([...Object.keys(before.entities), ...Object.keys(to.entities)]);
  refuseSameTable([...c.have.keys(), ...Object.keys(before.entities)], to);
  const entities = [...names];
  const own = new Set<string>();
  for (const doc of [from, to]) {
    for (const table of wanted(doc).values())
      for (const name of table.indexes.keys()) own.add(name);
  }
  const problems: string[] = [];
  const refuse = () => {
    if (problems.length) throw new DatabaseRefused(problems.join("\n"), problems);
  };

  // A table or a column that nobody has told about is left alone, and is never thrown away.
  for (const entity of Object.keys(to.entities)) {
    const table = c.have.get(entity);
    if (!table) continue;
    if (!from.entities[entity] && differs(table, want.get(entity)!)) {
      problems.push(
        `There is already a table named ${entity}, which the service has not had, and it is not like the one the service needs. Give the entity another name, or give the table one.`,
      );
      continue;
    }
    const known = onlyOwn({ ...fieldsOf(from, entity), ...fieldsOf(to, entity) });
    for (const name of table.columns.keys()) {
      if (known[name]) continue;
      problems.push(
        `${entity}.${name} is in the database, and not in the service. Add it to the service, or remove the column when nobody needs its values.`,
      );
    }
  }
  refuse();

  // Files that rows have now, to find the ones that no row has afterwards.
  const filesBefore = fileIds(db, c.have, from);
  const dangling = new Set(danglingRows(db, c.have));

  // --- Loosen ---
  const made = new Set<string>();
  const create = (source: Shape, entity: string) => {
    if (made.has(entity) || c.have.has(entity)) return;
    db.exec(source.get(entity)!.sql);
    made.add(entity);
    c.changed = true;
  };
  for (const entity of Object.keys(to.entities)) {
    if (!c.have.has(entity)) c.lines.push(`made the table ${entity}`);
    create(want, entity);
  }
  const wantedBefore = before === from ? want : wanted(before);
  for (const entity of Object.keys(before.entities)) {
    if (before !== from) create(wantedBefore, entity);
  }
  c.have = shape(db);

  /** The fields that got a column of their own for the new type, beside the old values. */
  const converting = new Map<string, Set<string>>();
  for (const entity of Object.keys(to.entities)) {
    if (made.has(entity)) continue;
    const table = c.have.get(entity)!;
    const goal = want.get(entity)!;
    const added: NewColumn[] = [];
    const add = (name: string, column: Column) => {
      added.push({ ...column, name, required: false, unique: false, from: null });
    };
    const was = fieldsOf(from, entity);
    for (const [name, column] of goal.columns) {
      const there = table.columns.get(name);
      if (!there) {
        add(name, column);
        c.lines.push(`${entity}.${name} added`);
      }
      // Somebody may have changed the table by hand already: then the values are checked instead.
      else if (kindsOf(entity, name).has("convert")) {
        const old = was[name]!;
        const byHand =
          there.type === column.type &&
          there.list === column.list &&
          (there.type !== sqlType(old) || there.list !== Boolean(old.array));
        if (byHand) continue;
        // No default, so that it is seen which rows nobody has written a value for.
        add(converted(name), { ...column, list: false });
        converting.set(entity, (converting.get(entity) ?? new Set()).add(name));
      }
    }
    if (before !== from && before.entities[entity]) {
      // The migration was written for a service with fields that this database never got.
      for (const [name, column] of wantedBefore.get(entity)!.columns) {
        if (!table.columns.has(name) && !goal.columns.has(name)) add(name, column);
      }
    }
    const single = (name: string, t: Table) => t.unique.get(name) === true;
    // The old values of a field that gets another type are on their way out: a new row has none.
    const stays = (name: string) => goal.columns.has(name) && !converting.get(entity)?.has(name);
    const loose: NewColumn[] = [...table.columns].map(([name, column]) => ({
      ...column,
      name,
      required: column.required && stays(name) && goal.columns.get(name)!.required,
      unique: single(name, table) && stays(name) && goal.unique.has(name),
      from: name,
    }));
    const tooStrict = loose.some(
      (x) =>
        x.required !== table.columns.get(x.name)!.required || x.unique !== single(x.name, table),
    );
    if (running && tooStrict) rebuild(c, entity, [...loose, ...added], own);
    else {
      for (const x of added) addColumn(c, entity, x.name, x);
    }
  }
  c.have = shape(db);
  for (const entity of Object.keys(to.entities)) {
    for (const [name, index] of c.have.get(entity)!.indexes) {
      const goal = want.get(entity)!.indexes.get(name);
      if (!own.has(name) || (goal && sameIndex(index, goal))) continue;
      db.exec(`DROP INDEX ${q(name)}`);
      c.changed = true;
    }
  }

  // A migration may point to an option that the sets start with from now on.
  const options = addStartOptions(db, to);
  if (options.length) c.lines.push(`added the options ${options.join(", ")}`);

  // --- The migration ---
  const kept = (entity: string) =>
    [...c.have.get(entity)!.columns.keys()].filter(
      (name) =>
        !["updated_at", "version"].includes(name) &&
        fieldsOf(from, entity)[name] &&
        fieldsOf(to, entity)[name] &&
        !converting.get(entity)?.has(name),
    );
  if (running) {
    const tables = entities.filter((entity) => c.have.has(entity));
    watch(db, tables, kept, (entity) => [...(converting.get(entity) ?? [])]);
    const changes = runMigration(c, running, tables);
    stopWatching(db, tables);
    c.lines.push(
      `${running.file.name}: ${changes} ${changes === 1 ? "change" : "changes"} to rows`,
    );
    c.changed = true;
    const gone = forgetAccounts(db);
    if (gone) c.lines.push(gone);
  }

  // --- What the tool fills in itself ---
  for (const entity of Object.keys(to.entities)) {
    const was = fieldsOf(from, entity);
    if (!from.entities[entity]) continue;
    for (const [name, def] of Object.entries(fieldsOf(to, entity))) {
      if (!was[name]) fillStart(c, to, entity, name, def);
      const old = was[name];
      if (def.array && converting.get(entity)?.has(name)) {
        // A row that had no value has no values.
        const [from, into] = [q(name), q(converted(name))];
        db.exec(
          `UPDATE ${q(entity)} SET ${into} = ${EMPTY_LIST} WHERE ${from} IS NULL AND ${into} IS NULL`,
        );
      }
      const rescaled = old?.type === "decimal" && def.type === "decimal" && def.scale > old.scale;
      if (rescaled && !kindsOf(entity, name).has("convert")) {
        db.function("vard_rescale", { deterministic: true }, ((value: unknown) =>
          toDb(def, canonical(to, def, fromDb(def, value)))) as never);
        db.exec(
          `UPDATE ${q(entity)} SET ${q(name)} = vard_rescale(${q(name)}) WHERE ${q(name)} IS NOT NULL`,
        );
        c.changed = true;
      }
    }
    if (running) {
      const other = [...(converting.get(entity) ?? [])]
        .map((name) => `${q(name)} IS NOT ${q(converted(name))}`)
        .join(" OR ");
      // A value that is another one in the new type, or is gone, has changed too.
      if (other) {
        db.prepare(
          `INSERT INTO temp."_vard_touched" SELECT :entity, "id", "version", "updated_at", 'converted' FROM main.${q(entity)} WHERE ${other}
            ON CONFLICT ("entity", "id") DO UPDATE SET "kind" = excluded."kind" WHERE "kind" = 'seen'`,
        ).run({ entity });
      }
      // A change of a row is a change, also when a migration made it: a form that was opened
      // before it is then told, and cannot put the old values back.
      db.prepare(
        `UPDATE ${q(entity)} SET "updated_at" = :now, "version" = 1 + (SELECT "version" FROM temp."_vard_touched" AS t WHERE t."entity" = :entity AND t."id" = ${q(entity)}."id") WHERE "id" IN (SELECT "id" FROM temp."_vard_touched" WHERE "entity" = :entity AND "kind" IN ('changed', 'converted'))`,
      ).run({ now: c.now, entity });
      putBack(c, to, entity);
    }
  }

  // --- Tighten: every problem first, in all the tables ---
  const decided = (id: string) => decides.includes(id);
  for (const need of wants) {
    if (need.kind === "service" && !decided(need.id)) {
      problems.push(
        `The database is of the service ${from.service.id}, and this is ${to.service.id}.`,
      );
    }
    if (need.kind !== "drop") continue;
    const { entity, field } = need as Need & { entity: string };
    const table = c.have.get(entity);
    if (!table || (field && !table.columns.has(field))) continue;
    const where = field ? ` WHERE ${q(field)} IS NOT NULL` : "";
    const n = count(db, `SELECT COUNT(*) AS n FROM ${q(entity)}${where}`);
    const name = field ? `${entity}.${field}` : entity;
    if (decided(need.id)) {
      c.lines.push(
        `${name} removed, with ${field ? `${n} ${n === 1 ? "value" : "values"}` : rows(n)}`,
      );
    } else {
      problems.push(
        `${name} is removed from the service. ${field ? `${have(n)} a value in it` : `It has ${rows(n)}`}.`,
      );
    }
  }
  for (const entity of Object.keys(to.entities)) {
    const table = c.have.get(entity)!;
    const goal = want.get(entity)!;
    const was = fieldsOf(from, entity);
    const is = fieldsOf(to, entity);
    const stranger = !from.entities[entity] && !made.has(entity);
    const whole = new Set<string>();
    for (const name of Object.keys(is)) {
      const there = converting.get(entity)?.has(name) ? converted(name) : name;
      const kinds = kindsOf(entity, name);
      const isNew = !made.has(entity) && !was[name];
      const changed = ["fill", "convert", "require", "refer", "values", "fit"].some((kind) =>
        kinds.has(kind as never),
      );
      if (stranger || isNew || changed) whole.add(name);
      if (there !== name) {
        // An empty list is no value that could be lost.
        const some = was[name]!.array && !is[name]!.array ? ` AND ${q(name)} <> ${EMPTY_LIST}` : "";
        const n = count(
          db,
          `SELECT COUNT(*) AS n FROM ${q(entity)} WHERE ${q(name)} IS NOT NULL${some} AND ${q(there)} IS NULL`,
        );
        const [one, many] = ["one value", "a list"];
        const other =
          Boolean(was[name]!.array) === Boolean(is[name]!.array)
            ? "has another type now"
            : `is ${is[name]!.array ? one : many} in the database, and ${is[name]!.array ? many : one} in the service`;
        if (n && decided(`drop ${entity}.${name}`)) {
          c.lines.push(`${entity}.${name} removed in ${rows(n)} where it became nothing`);
        } else if (n) {
          problems.push(
            running
              ? `${entity}.${name} had a value in ${rows(n)} where "${there}" has none. Write one, or add "drop ${entity}.${name}" to "decides" when it can go.`
              : `${entity}.${name} ${other}. ${have(n)} a value in it.`,
          );
          continue;
        }
      }
      const column = table.columns.get(there)!;
      if (goal.columns.get(name)!.required && !column.required) {
        const n = count(db, `SELECT COUNT(*) AS n FROM ${q(entity)} WHERE ${q(there)} IS NULL`);
        if (n) {
          const example = running ? `, such as ${someIds(db, entity, `${q(there)} IS NULL`)}` : "";
          problems.push(`${entity}.${name} must have a value, and ${have(n)} none${example}.`);
        }
      }
      if (!whole.has(name) && !table.strict) {
        const stored = { TEXT: "text", INTEGER: "integer", REAL: "real" }[column.type] ?? "text";
        const wrong = `${q(there)} IS NOT NULL AND typeof(${q(there)}) <> '${stored}'`;
        const n = count(db, `SELECT COUNT(*) AS n FROM ${q(entity)} WHERE ${wrong}`);
        if (n) problems.push(`${entity}.${name} is not stored as ${column.type} in ${rows(n)}.`);
      }
      const target = goal.columns.get(name)!.refers;
      // An option is looked for together with its set, where the values are checked.
      const option = target === "_vard_options" && whole.has(name);
      if (target && !option && (whole.has(name) || column.refers !== target)) {
        const lost = pointsToNothing(there, target);
        const n = count(db, `SELECT COUNT(*) AS n FROM ${q(entity)} AS t WHERE ${lost}`);
        if (n)
          problems.push(`${entity}.${name} refers to a ${target} that is not there in ${rows(n)}.`);
      }
    }
    problems.push(...repeated(db, entity, table, goal, converting.get(entity)));
    const column = (name: string) => (converting.get(entity)?.has(name) ? converted(name) : name);
    if (whole.size) problems.push(...wrongValues(db, to, entity, [...whole], column, ""));
    if (running) {
      const rest = Object.keys(is).filter((name) => !whole.has(name));
      problems.push(...wrongValues(db, to, entity, rest, column, touchedRows(entity)));
    }
  }
  /** The invariants that are new, or about a field that is, and all of them for a changed row. */
  const rules = (entity: string) => {
    const names = new Set(
      wants.filter((n) => n.kind === "hold" && n.entity === entity).map((n) => n.id.split(".")[1]!),
    );
    const was = fieldsOf(from, entity);
    for (const [rule, condition] of Object.entries(to.entities[entity].invariants ?? {})) {
      const says = JSON.stringify(condition);
      const about = Object.keys(fieldsOf(to, entity)).filter((f) => says.includes(`"row.${f}"`));
      const other = (f: string) => !was[f] || late(entity, f) || kindsOf(entity, f).size > 0;
      if (!made.has(entity) && about.some(other)) names.add(rule);
    }
    const all = names.size ? brokenInvariants(db, to, entity, [...names], "") : [];
    const touched = running ? brokenInvariants(db, to, entity, undefined, touchedRows(entity)) : [];
    const said = (line: string) => all.some((x) => x.startsWith(line.split(" does not")[0]!));
    problems.push(...all, ...touched.filter((line) => !said(line)));
  };
  // A field of another type is under its own name only when its table is made again.
  for (const entity of Object.keys(to.entities)) if (!converting.has(entity)) rules(entity);
  for (const [name, table] of c.have) {
    if (names.has(name)) continue;
    for (const [column, { refers }] of table.columns) {
      if (!refers || !from.entities[refers] || to.entities[refers]) continue;
      problems.push(
        `${name}.${column} refers to ${refers}, which is removed. ${name} was made by hand.`,
      );
    }
  }
  refuse();

  // --- Tighten: the tables ---
  for (const entity of Object.keys(to.entities)) {
    const table = c.have.get(entity)!;
    const goal = want.get(entity)!;
    if (!differs(table, goal)) continue;
    const columns = [...goal.columns].map(([name, column]) => ({
      ...column,
      name,
      unique: goal.unique.get(name) === true,
      from: converting.get(entity)?.has(name) ? converted(name) : name,
    }));
    rebuild(c, entity, columns, own);
    c.lines.push(`made the table ${entity} again, with the rules it has now`);
  }
  for (const entity of Object.keys(from.entities)) {
    if (to.entities[entity] || !c.have.has(entity)) continue;
    db.exec(`DROP TABLE ${q(entity)}`);
    c.changed = true;
  }
  if (before !== from) {
    for (const entity of made) if (!to.entities[entity]) db.exec(`DROP TABLE ${q(entity)}`);
  }
  c.have = shape(db);
  for (const entity of Object.keys(to.entities)) {
    for (const [name, index] of want.get(entity)!.indexes) {
      if (c.have.get(entity)!.indexes.has(name)) continue;
      db.exec(index.sql);
      c.changed = true;
    }
  }
  c.have = shape(db);

  // --- What can only be said of the rows as they now are ---
  for (const entity of Object.keys(to.entities)) if (converting.has(entity)) rules(entity);
  const broken = new Map<string, string[]>();
  for (const row of danglingRows(db, c.have)) {
    if (dangling.has(row)) continue;
    const [table, column, id] = row.split("\n");
    const place = `${table}.${column}`;
    broken.set(place, [...(broken.get(place) ?? []), id!]);
  }
  for (const [place, ids] of broken) {
    problems.push(
      `${place} refers to a row that is not there in ${rows(ids.length)}, such as ${ids[0]}.`,
    );
  }
  if (running) problems.push(...wrongOptions(db, to));
  const filesNow = fileIds(db, c.have, to);
  const limited = (entity: string, field: string) => kindsOf(entity, field).has("fit");
  problems.push(...wrongFiles(db, to, filesBefore, filesNow, limited));
  refuse();

  // A file that is no longer on a row must not be possible to download.
  const left = new Set(filesNow.map((use) => use.id));
  const forget = db.prepare(`DELETE FROM "_vard_files" WHERE "id" = :id`);
  for (const { id } of filesBefore) if (!left.has(id)) forget.run({ id });
  if (running) db.exec(`DROP TABLE temp."_vard_touched"; DROP TABLE temp."_vard_deleted"`);
}

/**
 * Gives a database without a record what an earlier release added, and no migration was needed for:
 * a migration is written for a database that has it, with its defaults. No rule is put in place and
 * no row is checked, since a rule that the rows break may be what the migration is for. That is
 * done after it. Gives the fields that were added.
 */
function fillIn(c: Work, to: Doc): (entity: string, field: string) => boolean {
  const { db } = c;
  const added = new Set<string>();
  refuseSameTable([...c.have.keys()], to);
  for (const [entity, goal] of wanted(to)) {
    if (!to.entities[entity]) continue;
    const table = c.have.get(entity);
    if (!table) {
      db.exec(goal.sql);
      c.changed = true;
      c.lines.push(`made the table ${entity}`);
      continue;
    }
    for (const [name, column] of goal.columns) {
      if (table.columns.has(name)) continue;
      addColumn(c, entity, name, column);
      added.add(`${entity}.${name}`);
      c.lines.push(`${entity}.${name} added`);
      const def = fieldsOf(to, entity)[name];
      if (def) fillStart(c, to, entity, name, def);
    }
  }
  const options = addStartOptions(db, to);
  if (options.length) c.lines.push(`added the options ${options.join(", ")}`);
  c.have = shape(db);
  return (entity, field) => added.has(`${entity}.${field}`);
}

/** A new column, which may be empty until every row is looked at. */
function addColumn(c: Work, entity: string, name: string, column: Column): void {
  const refers = column.refers ? ` REFERENCES ${q(column.refers)} ("id")` : "";
  const empty = column.list ? ` DEFAULT ${EMPTY_LIST}` : "";
  c.db.exec(`ALTER TABLE ${q(entity)} ADD COLUMN ${q(name)} ${column.type}${empty}${refers}`);
  c.changed = true;
}

/** Writes the default of a new field in the rows that were there before it. */
function fillStart(c: Work, to: Doc, entity: string, name: string, def: FieldDef): void {
  const start = def.nullable ? undefined : startOf(c, def);
  if (start === undefined) return;
  const sql = `UPDATE ${q(entity)} SET ${q(name)} = :value WHERE ${q(name)} IS NULL`;
  const value = toDb(def, canonical(to, def, start));
  const changes = Number(c.db.prepare(sql).run({ value }).changes);
  // The day or the time of the change is not what the old rows are from, so it is said.
  const what = start === def.default ? "its default" : `its default, ${start},`;
  if (changes) c.lines.push(`${entity}.${name} got ${what} in ${rows(changes)}`);
}

/** What a field has in the rows that were there before it, when its author has said that. */
function startOf(c: Work, def: FieldDef): unknown {
  if (def.array) return [];
  return defaultOf({ service: { time_zone: c.zone } }, def, c.now);
}

const canonical = (doc: Doc, def: FieldDef, value: unknown) => {
  const parsed = parseValue(def, value, doc.types);
  return parsed.ok ? parsed.value : value;
};

const someIds = (db: DatabaseSync, entity: string, where: string) =>
  (db.prepare(`SELECT "id" FROM ${q(entity)} WHERE ${where} LIMIT 3`).all() as Row[])
    .map((row) => row.id)
    .join(", ");

const pointsToNothing = (column: string, target: string) =>
  `t.${q(column)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${q(target)} AS o WHERE o."id" = t.${q(column)})`;

/** Every row that refers to nothing, in every table that refers to another. */
function danglingRows(db: DatabaseSync, tables: Shape): string[] {
  const out: string[] = [];
  for (const [name, table] of tables) {
    for (const [column, { refers }] of table.columns) {
      if (!refers || !tables.get(refers)?.columns.has("id")) continue;
      const id = table.columns.has("id") ? `t."id"` : `t.${q([...table.columns.keys()][0]!)}`;
      const sql = `SELECT ${id} AS "id" FROM ${q(name)} AS t WHERE ${pointsToNothing(column, refers)}`;
      for (const row of db.prepare(sql).all() as Row[]) out.push(`${name}\n${column}\n${row.id}`);
    }
  }
  return out;
}

/** The rows that are the same where they must be different, for each rule the table lacks. */
function repeated(
  db: DatabaseSync,
  entity: string,
  table: Table,
  goal: Table,
  converting: Set<string> | undefined,
): string[] {
  const out: string[] = [];
  for (const key of goal.unique.keys()) {
    const names = key.split("+");
    if (table.unique.has(key) && !names.some((name) => converting?.has(name))) continue;
    const columns = names.map((name) => q(converting?.has(name) ? converted(name) : name));
    const same = `SELECT ${columns.join(", ")} FROM ${q(entity)} WHERE ${columns.map((x) => `${x} IS NOT NULL`).join(" AND ")} GROUP BY ${columns.join(", ")} HAVING COUNT(*) > 1`;
    const n = count(db, `SELECT COUNT(*) AS n FROM (${same})`);
    if (!n) continue;
    const first = Object.values(db.prepare(`${same} LIMIT 1`).get() as Row);
    const where = columns.map((x, i) => `${x} = :v${i}`).join(" AND ");
    const values = Object.fromEntries(first.map((value, i) => [`v${i}`, value]));
    // A server that does not start writes this in its log, so the rows are named and not the value.
    const shown =
      process.env.NODE_ENV === "production"
        ? `in the rows ${db
            .prepare(`SELECT "id" FROM ${q(entity)} WHERE ${where} ORDER BY "id" LIMIT 2`)
            .all(values as Record<string, never>)
            .map((row) => row.id)
            .join(" and ")}`
        : first.map((value) => JSON.stringify(value)).join(", ");
    out.push(
      `${entity}.${names.join(" and ")} must be different in every row, and ${n} ${n === 1 ? "value is" : "values are"} in more than one, such as ${shown}.`,
    );
  }
  return out;
}

/** The values that the service could not have stored: each is read, checked and written back. */
function wrongValues(
  db: DatabaseSync,
  doc: Doc,
  entity: string,
  names: string[],
  column: (name: string) => string,
  only: string,
): string[] {
  const out: string[] = [];
  const fields = fieldsOf(doc, entity);
  const plain: string[] = [];
  const and = only ? ` AND ${only}` : "";
  for (const name of names) {
    const def = fields[name]!;
    const values: string[] | undefined = doc.types?.[def.type]?.values;
    // The values of an enum are few, so the message has them, or a row in production.
    const outside =
      values && !only ? outsideEnum(db, entity, name, column(name), def, values) : undefined;
    if (outside) out.push(...outside);
    // A list must also be one.
    if (!outside || (def.array && !outside.length)) plain.push(name);
    if (!def.choice_set) continue;
    const other = `${q(column(name))} IS NOT NULL AND ${q(column(name))} NOT IN (SELECT "id" FROM "_vard_options" WHERE "set_name" = :set)${and}`;
    const n = count(db, `SELECT COUNT(*) AS n FROM ${q(entity)} WHERE ${other}`, {
      set: def.choice_set,
    });
    if (n) out.push(`${entity}.${name} is not an option of ${def.choice_set} in ${rows(n)}.`);
  }
  if (!plain.length) return out;
  const found = new Map<string, { n: number; id: string; message: string }>();
  const picked = plain.map((name, i) => `${q(column(name))} AS "c${i}"`).join(", ");
  const statement = db.prepare(
    `SELECT "id", ${picked} FROM ${q(entity)}${only ? ` WHERE ${only}` : ""}`,
  );
  // A whole number can be larger than a number in JavaScript holds, and reading it would throw.
  statement.setReadBigInts(true);
  for (const row of statement.iterate() as Iterable<Row>) {
    plain.forEach((name, i) => {
      const def = fields[name]!;
      const raw = row[`c${i}`];
      const safe = typeof raw === "bigint" && BigInt(Number(raw)) === raw;
      const value = safe && Number.isSafeInteger(Number(raw)) ? Number(raw) : raw;
      const message = valueProblem(doc, def, value);
      if (!message) return;
      const earlier = found.get(name);
      if (earlier) earlier.n += 1;
      else found.set(name, { n: 1, id: row.id, message });
    });
  }
  for (const [name, { n, id, message }] of found) {
    // An empty value is said where the column is looked at, when the column must change.
    out.push(`${entity}.${name} does not fit in ${rows(n)}, such as ${id}: ${message}`);
  }
  return out;
}

function valueProblem(doc: Doc, def: FieldDef, stored: unknown): string | null {
  if (stored === null) return null;
  if (def.type === "file") return null;
  try {
    const parsed = parseValue(def, fromDb(def, stored), doc.types);
    if (!parsed.ok) return parsed.message;
    // JSON may be written in many ways, and so may a list. Every value has one form.
    const same = def.array
      ? canonicalJson(fromDb(def, stored)) === canonicalJson(parsed.value)
      : def.type === "json" || toDb(def, parsed.value) === stored;
    if (!same) {
      return "It is not written the way it is stored.";
    }
    return null;
  } catch {
    return "It cannot be read.";
  }
}

function brokenInvariants(
  db: DatabaseSync,
  doc: Doc,
  entity: string,
  names: string[] | undefined,
  only: string,
): string[] {
  const { rules, binder } = brokenRules(doc, entity, names);
  return rules.flatMap(({ name, sql }) => {
    const used = Object.fromEntries(
      Object.entries(binder.params).filter(([key]) => new RegExp(`:${key}\\b`).test(sql)),
    );
    const from = `FROM ${q(entity)} AS t0 WHERE ${sql}${only ? ` AND t0.${only}` : ""}`;
    const n = count(db, `SELECT COUNT(*) AS n ${from}`, used);
    if (!n) return [];
    const first = db.prepare(`SELECT t0."id" AS "id" ${from} LIMIT 1`).get(used) as Row;
    return [`The rule ${name} of ${entity} does not hold in ${rows(n)}, such as ${first.id}.`];
  });
}

interface FileUse {
  id: string;
  entity: string;
  field: string;
}

/** Every file that a row has, once for each row that has it. */
function fileIds(db: DatabaseSync, tables: Shape, doc: Doc): FileUse[] {
  return Object.keys(doc.entities).flatMap((entity) =>
    Object.entries(fieldsOf(doc, entity)).flatMap(([field, def]) => {
      if (def.type !== "file" || !tables.get(entity)?.columns.has(field)) return [];
      const sql = `SELECT ${q(field)} AS "id" FROM ${q(entity)} WHERE ${q(field)} IS NOT NULL`;
      return (db.prepare(sql).all() as Row[]).map((row) => ({ id: row.id, entity, field }));
    }),
  );
}

/** Files that a row got and could not have got in the app. Those it already had are its own. */
function wrongFiles(
  db: DatabaseSync,
  doc: Doc,
  before: FileUse[],
  now: FileUse[],
  limited: (entity: string, field: string) => boolean,
): string[] {
  const out: string[] = [];
  const use = ({ entity, field, id }: FileUse) => `${entity}.${field} ${id}`;
  const had = new Set(before.map(use));
  const known = new Set(before.map(({ id }) => id));
  const times = new Map<string, number>();
  for (const { id } of now) times.set(id, (times.get(id) ?? 0) + 1);
  const find = db.prepare(
    `SELECT "attached", "content_type", "size" FROM "_vard_files" WHERE "id" = :id`,
  );
  for (const row of now) {
    const { id, entity, field } = row;
    if (had.has(use(row)) && !limited(entity, field)) continue;
    const rule = fieldsOf(doc, entity)[field]!.file;
    const file = find.get({ id }) as Row | undefined;
    const taken = rule.accept.includes("*/*") || rule.accept.includes(file?.content_type);
    const say = (why: string) => out.push(`${entity}.${field} has the file ${id}, ${why}.`);
    if (!file) say("which is not there");
    else if (times.get(id)! > 1) say("which another row or field has too");
    else if (!file.attached && !known.has(id)) say("which no command has stored");
    else if (!taken) say("of a type that the field does not take");
    else if (file.size > rule.max_bytes) say("which is larger than the field takes");
  }
  return out;
}

/** Options that a migration made or changed in a way that no one could have in the app. */
function wrongOptions(db: DatabaseSync, doc: Doc): string[] {
  const sets = Object.keys(doc.choice_sets ?? {});
  const touched = db
    .prepare(
      `SELECT * FROM "_vard_options" WHERE ${touchedRows("_vard_options", "'new', 'seen', 'changed'")}`,
    )
    .all() as Row[];
  const wrong = touched.flatMap((option) => {
    const label = Array.from(option.label as string).length;
    if (!sets.includes(option.set_name)) {
      return [
        `The option ${option.id} is of the set ${option.set_name}, which the service does not have.`,
      ];
    }
    if (!/^[a-z][a-z0-9_]{0,59}$/.test(option.key) || label < 1 || label > 200) {
      return [`The option ${option.id} must have a key such as "in_progress", and a label.`];
    }
    return [];
  });
  // A row still points to an option that went to another set, and no other rule sees it.
  const moved = touchedRows("_vard_options", "'new', 'changed'");
  for (const entity of Object.keys(doc.entities)) {
    for (const [name, { choice_set: set }] of Object.entries(fieldsOf(doc, entity))) {
      if (!set) continue;
      const where = `${q(name)} IN (SELECT "id" FROM "_vard_options" WHERE "set_name" <> :set AND ${moved})`;
      const n = count(db, `SELECT COUNT(*) AS n FROM ${q(entity)} WHERE ${where}`, { set });
      if (n) wrong.push(`${entity}.${name} is not an option of ${set} in ${rows(n)}.`);
    }
  }
  return wrong;
}

/**
 * `version` and `updated_at` are the tool's own. A row where the migration wrote nothing else that
 * was there before is as it was, so it gets back what it had. A time that was wrong already is put
 * right, whatever the migration wrote.
 */
function putBack(c: Work, doc: Doc, entity: string): void {
  const { db } = c;
  const def = fieldsOf(doc, entity).updated_at!;
  const sql = `SELECT t."id", t."version", t."updated_at" FROM temp."_vard_touched" AS t JOIN main.${q(entity)} AS r ON r."id" = t."id"
    WHERE t."entity" = :entity AND t."kind" = 'seen' AND (r."version" IS NOT t."version" OR r."updated_at" IS NOT t."updated_at")`;
  const write = db.prepare(
    `UPDATE main.${q(entity)} SET "version" = :version, "updated_at" = :at WHERE "id" = :id`,
  );
  for (const { id, version, updated_at } of db.prepare(sql).all({ entity }) as Row[]) {
    const at = valueProblem(doc, def, updated_at) === null ? updated_at : c.now;
    write.run({ id, version, at });
  }
}

/**
 * The account of a user goes with the user, as it does in the app. References are not followed
 * while a migration runs, and it cannot reach these tables, so it is done here, and said. Only for
 * a user that the migration deleted: one who got another id must not lose the way in.
 */
function forgetAccounts(db: DatabaseSync): string | null {
  const gone = `"user_id" IN (SELECT "id" FROM temp."_vard_deleted") AND "user_id" NOT IN (SELECT "id" FROM main."User")`;
  const removed = ["account", "session", "link"].map((what) => {
    const forget = db.prepare(`DELETE FROM ${q(`_vard_auth_${what}s`)} WHERE ${gone}`);
    const n = Number(forget.run().changes);
    return `${n} ${what}${n === 1 ? "" : "s"}`;
  });
  if (removed.every((text) => text.startsWith("0 "))) return null;
  const [accounts, ...rest] = removed;
  return `${accounts} went with the users that were deleted, and ${rest.join(" and ")}`;
}

// --- Running what somebody wrote ----------------------------------------------------------------

/**
 * The rows that are new, or have another value than before. One that only got a value in a new
 * field is as it was: what it broke before is not what this migration is about. Nor is it when only
 * a field of another type was written ('converted'), which is checked in every row anyway.
 */
const touchedRows = (entity: string, kinds = `'new', 'changed'`) =>
  `"id" IN (SELECT "id" FROM temp."_vard_touched" WHERE "entity" = '${entity}' AND "kind" IN (${kinds}))`;

/**
 * Notes each row that the migration writes, with the version and the time it had, and whether what
 * was there is another one: in a field that is kept, or in the old values of one that gets another
 * type. And which users it deletes.
 */
function watch(
  db: DatabaseSync,
  entities: string[],
  kept: (entity: string) => string[],
  converting: (entity: string) => string[],
): void {
  db.exec(`CREATE TEMP TABLE "_vard_touched" (
    "entity" TEXT NOT NULL, "id" TEXT NOT NULL, "version" INTEGER, "updated_at" TEXT, "kind" TEXT NOT NULL,
    PRIMARY KEY ("entity", "id"));
    CREATE TEMP TABLE "_vard_deleted" ("id" TEXT PRIMARY KEY)`);
  for (const entity of [...entities, "_vard_options"]) {
    const row = (which: string) => `"entity" = '${entity}' AND "id" = ${which}."id"`;
    const options = entity === "_vard_options";
    const note = (kind: string, was = "NULL, NULL") =>
      `INSERT INTO "_vard_touched" SELECT '${entity}', NEW."id", ${was}, '${kind}' WHERE NOT EXISTS (SELECT 1 FROM "_vard_touched" WHERE ${row("NEW")});`;
    const on = (event: string, body: string) =>
      db.exec(
        `CREATE TEMP TRIGGER ${q(`_vard_on_${event}_${entity}`)} AFTER ${event} ON main.${q(entity)} BEGIN ${body} END`,
      );
    on("INSERT", note("new"));
    const mark = (kind: string, from: string, names: string[]) => {
      const other = names.map((name) => `OLD.${q(name)} IS NOT NEW.${q(name)}`).join(" OR ");
      return other
        ? `UPDATE "_vard_touched" SET "kind" = '${kind}' WHERE ${row("NEW")} AND "kind" IN (${from}) AND (${other});`
        : "";
    };
    const marks = options
      ? mark("changed", "'seen'", ["set_name"])
      : mark("converted", "'seen'", converting(entity)) +
        mark("changed", "'seen', 'converted'", kept(entity));
    on("UPDATE", note("seen", options ? undefined : `OLD."version", OLD."updated_at"`) + marks);
    const deleted = `INSERT OR IGNORE INTO "_vard_deleted" VALUES (OLD."id");`;
    const forgotten = `DELETE FROM "_vard_touched" WHERE ${row("OLD")};`;
    on("DELETE", forgotten + (entity === "User" ? deleted : ""));
  }
}

function stopWatching(db: DatabaseSync, entities: string[]): void {
  for (const entity of [...entities, "_vard_options"]) {
    for (const event of ["INSERT", "UPDATE", "DELETE"]) {
      db.exec(`DROP TRIGGER IF EXISTS temp.${q(`_vard_on_${event}_${entity}`)}`);
    }
  }
}

/** The SQL without its texts and comments, so that only names and words are left. */
const bare = (sql: string) =>
  sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, (found) =>
    found.startsWith('"') || found.startsWith("'") ? found[0]!.repeat(2) : " ",
  );

/** One statement with its values. What SQLite would do without a word is an error here. */
function prepared(db: DatabaseSync, sql: string, params: Record<string, unknown>) {
  const words = bare(sql);
  if (words.includes("?")) throw new Error("Give each value a name in the SQL: :value.");
  const named = new Set(Array.from(words.matchAll(/[:@$]([A-Za-z_]\w*)/g), (m) => m[1]!));
  const values: Record<string, any> = {};
  for (const name of named) {
    const value = params[name];
    // SQLite stores null for a value it was not given.
    if (value === undefined)
      throw new Error(`The SQL has :${name}, and no value was given for it.`);
    values[name] = typeof value === "boolean" ? Number(value) : value;
  }
  for (const name of Object.keys(params)) {
    if (!named.has(name))
      throw new Error(`A value was given for :${name}, which the SQL does not have.`);
  }
  const statement = db.prepare(sql);
  const rest = bare(sql.slice(sql.indexOf(statement.sourceSQL) + statement.sourceSQL.length));
  if (/[^\s;]/.test(rest)) throw new Error("Write one statement at a time.");
  return { statement, values };
}

function migrationDb(c: Work, tables: string[], counted: (n: number) => void): MigrationDb {
  const { db } = c;
  const said = <T>(sql: string, work: () => T): T => {
    try {
      return work();
    } catch (err: any) {
      throw new Error(`${err.message}\n    ${sql.trim().replace(/\s+/g, " ").slice(0, 300)}`);
    }
  };
  return {
    now: c.now,
    newId: uuidv7,
    all: (sql, params = {}) =>
      said(sql, () => {
        // "WITH ... DELETE" looks like a read, and is not one.
        db.exec("PRAGMA query_only = ON");
        try {
          const { statement, values } = prepared(db, sql, params);
          return statement.all(values) as Row[];
        } finally {
          db.exec("PRAGMA query_only = OFF");
        }
      }),
    run: (sql, params = {}) =>
      said(sql, () => {
        const start = /^\s*(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:"(\w+)"|(\w+))/i.exec(sql);
        const table = start?.[1] ?? start?.[2];
        if (!table) {
          throw new Error(
            'run takes one statement that starts with INSERT INTO "...", UPDATE "..." or DELETE FROM "...". The tool changes the tables.',
          );
        }
        if (![...tables, "_vard_options"].includes(table)) {
          throw new Error(`${table} is no table of the service before or after this migration.`);
        }
        const { statement, values } = prepared(db, sql, params);
        const changes = Number(statement.run(values).changes);
        counted(changes);
        return changes;
      }),
  };
}

function runMigration(c: Work, { file, migration }: Running, tables: string[]): number {
  let changes = 0;
  const refuse = (why: string) =>
    new DatabaseRefused(`${file.name} ${why}\nNothing was changed.`, [why]);
  let result: unknown;
  try {
    result = migration.run(
      migrationDb(c, tables, (n) => {
        changes += n;
      }),
    );
  } catch (err: any) {
    if (err instanceof Undecided) throw refuse(`is not finished: ${JSON.stringify(err.message)}`);
    throw refuse(`failed: ${err?.message ?? err}`);
  }
  if (typeof (result as any)?.then === "function") {
    (result as Promise<unknown>).then(undefined, () => {});
    throw refuse("is async, and must not be: everything it does is one transaction.");
  }
  if (!c.db.isTransaction) throw refuse("ended the transaction.");
  return changes;
}

// --- Where a database starts --------------------------------------------------------------------

function refuseSameTable(there: string[], doc: Doc): void {
  const clash = sameTable(there, Object.keys(doc.entities));
  if (clash.length) throw new DatabaseRefused([...clash, "Nothing was changed."].join("\n"));
}

/**
 * The tables that look like those of an entity, of no service that is known here, with their rows.
 * The name is as an entity has it, so a table made by hand is left out when its name is not.
 */
function strangers(db: DatabaseSync, tables: Shape, known: Set<string>): Map<string, number> {
  const system = { id: "TEXT", created_at: "TEXT", updated_at: "TEXT", version: "INTEGER" };
  const out = new Map<string, number>();
  for (const [name, { columns }] of tables) {
    if (known.has(name) || !/^[A-Z][A-Za-z0-9]*$/.test(name)) continue;
    if (!Object.entries(system).every(([key, type]) => columns.get(key)?.type === type)) continue;
    out.set(name, count(db, `SELECT COUNT(*) AS n FROM ${q(name)}`));
  }
  return out;
}

/**
 * What to do about values that no release has told about: a server makes a harmless change also
 * when nobody ran "vard-app release", and the files in migrations/ then know nothing of it.
 */
function neverReleased(from: Doc, to: Doc, known: Need[], problems: string[]): string[] {
  const told = new Set(known.map((need) => need.id));
  const found = needs(from, to).filter(
    (need) =>
      (need.kind === "drop" || need.kind === "convert") &&
      !told.has(need.id) &&
      problems.some((p) => p.startsWith(`${need.id.slice(need.kind.length + 1)} `)),
  );
  return found.map((need) => {
    const name = need.id.slice(need.kind.length + 1);
    const start = `${name} is in the database as it was in a service that "npx vard-app release" was never run for, so a draft does not ask about it.`;
    return need.kind === "drop"
      ? `${start} When its values can go, add "${need.id}" to "decides" of the migration.`
      : `${start} Put it back in the service as it was, run "npx vard-app release", and then change it with a migration.`;
  });
}

/** Why a database without a record cannot have been made from this service. Empty: it can. */
function misfits(
  tables: Shape,
  doc: Doc,
  everyEntity: Set<string>,
  unknown: Map<string, number>,
): string[] {
  const out: string[] = [];
  for (const [table, n] of unknown) {
    // An empty one has nothing that anybody could miss.
    if (n) out.push(`${table} is in the database with ${rows(n)}, and not in the service.`);
  }
  for (const entity of everyEntity) {
    if (!doc.entities[entity] && tables.has(entity)) {
      out.push(`${entity} is in the database, and not in the service.`);
    }
  }
  for (const entity of Object.keys(doc.entities)) {
    const table = tables.get(entity);
    if (!table) continue;
    const fields = fieldsOf(doc, entity);
    for (const [name, def] of Object.entries(fields)) {
      const column = table.columns.get(name);
      const type = sqlType(def);
      if (!column) {
        const safe = def.nullable || def.array || (def.default !== undefined && !def.unique);
        if (!safe) out.push(`${entity}.${name} is not in the database.`);
      } else if (column.type !== type) {
        out.push(
          `${entity}.${name} is ${column.type} in the database, and ${type} in the service.`,
        );
      } else if (column.list !== Boolean(def.array)) {
        const [is, says] = def.array ? ["one value", "a list"] : ["a list", "one value"];
        out.push(`${entity}.${name} is ${is} in the database, and ${says} in the service.`);
      } else if (!column.required && !def.nullable) {
        out.push(`${entity}.${name} can be empty in the database, and cannot in the service.`);
      }
    }
    for (const name of table.columns.keys()) {
      if (!fields[name]) out.push(`${entity}.${name} is in the database, and not in the service.`);
    }
  }
  return out;
}

/** The part of a service that the tables have, for a database that nobody has written a record in. */
function presentPart(tables: Shape, doc: Doc): Doc {
  const out = structuredClone(dataPart(doc));
  for (const [entity, def] of Object.entries<any>(out.entities)) {
    const table = tables.get(entity);
    if (!table) {
      delete out.entities[entity];
      continue;
    }
    for (const [name, field] of Object.entries<any>(def.fields)) {
      const column = table.columns.get(name);
      if (!column) delete def.fields[name];
      else if (column.required) delete field.nullable;
    }
    if (!table.columns.has("created_by_id")) def.track_creator = false;
    // A rule over fields that are not there yet is one that comes with them.
    const has = (index: any) => index.fields.every((name: string) => table.columns.has(name));
    def.indexes = (def.indexes ?? []).filter(has);
  }
  return dataPart(out);
}

/** Whether a service has everything another one has, just as it is there. */
function includes(whole: Doc, part: Doc): boolean {
  if (whole.service.id !== part.service.id) return false;
  return Object.keys(part.entities).every((entity) => {
    if (!whole.entities[entity]) return false;
    const [a, b] = [fieldsOf(whole, entity), fieldsOf(part, entity)];
    return Object.entries(b).every(
      ([name, def]) =>
        a[name] !== undefined &&
        canonicalJson(a[name]) === canonicalJson(def) &&
        canonicalJson(whole.types?.[def.type]) === canonicalJson(part.types?.[def.type]),
    );
  });
}

// --- The whole ----------------------------------------------------------------------------------

export interface MigrateOptions {
  migrations: Migrations;
  /** What a command has loaded, by name. A server never has them, and never applies one. */
  loaded?: Record<string, Migration>;
  /** Also those that are not released, for a database for development. */
  unreleased?: boolean;
  /** The last migration that a database without a record already has in it, or "start". */
  adopt?: string;
  /** False for a copy, which needs no copy of itself. */
  backup?: boolean;
  /** The file that this is a copy of, for the messages. */
  copyOf?: string;
  /** For tests: called on the way, so that one can stop the process there. */
  at?: (point: "ran" | "backup" | "commit") => void;
}

export interface Migrated {
  kind: "same" | "new" | "adopted" | "changed";
  /** Compared by a running server: see `generationOf`. */
  generation: string;
  number: number;
  release: number;
  lines: string[];
  backup: string | null;
}

/** The name of a database file the way people write it: from where they are, when it is near. */
export function shownPath(file: string | null): string {
  if (!file) return "in memory";
  const near = relative(process.cwd(), file).replaceAll("\\", "/");
  return near.startsWith("..") ? file : near;
}

/** What was done, for the one who ran the command or started the server. */
export const migratedText = (file: string | null, done: Migrated): string =>
  [
    `${shownPath(file)} is now generation ${done.number}, release ${done.release}.`,
    ...done.lines.map((line) => `  ${line}`),
    ...(done.backup ? [`  Backup of what it was: ${shownPath(done.backup)}`] : []),
  ].join("\n");

/** The database that is looked at, for what is said of it. */
interface Place {
  /** Null: in memory. */
  named: string | null;
  /** People use it, so nothing that is said may lose what is in it. */
  forPeople: boolean;
  /** What to do when its rows are not needed. Nothing is said of it where people use it. */
  again: string[];
}

function placeOf(db: DatabaseSync, named: string | null, doc: Doc, root: string): Place {
  if (isForPeople(db)) return { named, forPeople: true, again: [] };
  // Only one file is removed by a command.
  const own = named && root && resolve(named) === resolve(root, "data", `${doc.service.id}.db`);
  const what = named ? shownPath(named) : "it";
  const again = own
    ? "  A database for development: npm run db:reset removes it."
    : `  A database for development: remove ${what}, and it is made again when the server starts.`;
  return { named, forPeople: false, again: [again] };
}

/** Whether a database has nothing of a service in it yet. */
const isUnused = (tables: Shape, entities: Set<string>, unknown: Map<string, number>) =>
  !tables.has("_vard_options") &&
  ![...entities].some((entity) => tables.has(entity)) &&
  ![...unknown.values()].some((n) => n > 0);

/** Whether there is nothing to do: the record, the files and the tables are as they must be. */
export function isCurrent(db: DatabaseSync, doc: Doc, migrations: Migrations): boolean {
  const record = readRecord(db);
  if (!record || record.release !== migrations.release) return false;
  const { files } = migrations;
  if (record.migrations.length !== files.length) return false;
  const same = files.every((file) =>
    record.migrations.some(
      (m) => m.name === file.name && (m.hash === null || m.hash === file.hash),
    ),
  );
  return (
    same &&
    sameData(record.service, doc) &&
    fits(shape(db), wanted(doc)) &&
    // One that was removed by hand comes back: a handler finds an option by its key.
    missingOptions(db, doc).length === 0
  );
}

/**
 * Makes the database fit the service, or throws DatabaseRefused and changes nothing. A server
 * gives no `loaded`, and then only changes that lose nothing are made.
 */
export function migrateDatabase(db: DatabaseSync, doc: Doc, options: MigrateOptions): Migrated {
  addFunctions(db);
  db.exec("PRAGMA foreign_keys = ON;");
  const named = options.copyOf ?? databaseFile(db);
  const name = shownPath(named);
  const place = placeOf(db, named, doc, options.migrations.root);
  const checkEnums = () => {
    const wrong = unknownValues(db, doc);
    if (wrong.length) throw unfit(wrong);
  };
  const unfit: Unfit = (problems, advice = []) =>
    new DatabaseRefused(
      [
        `The database ${name} does not fit the service, and nothing was changed:`,
        ...problems.map((p) => `  ${p}`),
        "What becomes of the rows is for you to decide: write a migration.",
        "  In the project: npx vard-app migration <name>",
        ...advice.map((line) => `  ${line}`),
        ...place.again,
      ].join("\n"),
      problems,
    );

  if (isCurrent(db, doc, options.migrations)) {
    checkEnums();
    const record = readRecord(db)!;
    return {
      kind: "same",
      generation: generationOf(db),
      number: record.generation,
      release: record.release,
      lines: [],
      backup: null,
    };
  }

  const file = databaseFile(db);
  const setting = (pragma: string) =>
    Object.values(db.prepare(`PRAGMA ${pragma}`).get() as Row)[0] as number;
  const before = { synchronous: setting("synchronous"), timeout: setting("busy_timeout") };
  let large = false;
  try {
    // The copy is made beside the change, by another connection, which needs WAL mode.
    if (file) useWal(db, 30_000);
    db.exec("PRAGMA busy_timeout = 30000; PRAGMA foreign_keys = OFF; PRAGMA synchronous = FULL;");
    db.exec("BEGIN IMMEDIATE");
    db.exec("PRAGMA legacy_alter_table = ON");
    // Another process may have done all of it while this one waited.
    const done = isCurrent(db, doc, options.migrations);
    const out = done ? null : change(db, doc, options, place, unfit);
    checkEnums();
    if (!out) {
      const record = readRecord(db)!;
      db.exec("COMMIT");
      const { release, generation } = record;
      return {
        kind: "same",
        generation: generationOf(db),
        number: generation,
        release,
        lines: [],
        backup: null,
      };
    }
    const { kind, work, accounted, previous } = out;
    const number = (previous?.generation ?? 0) + 1;
    let backup: string | null = null;
    if (file && work.changed && kind !== "new" && options.backup !== false) {
      const time = work.now.replace(/[-:]|\.\d+/g, "");
      // One that was stopped after its backup may have left a file with this name.
      const free = (n = 1): string => {
        const path = `${file}.before-${number}-${time}${n > 1 ? `-${n}` : ""}.db`;
        return existsSync(path) ? free(n + 1) : path;
      };
      backup = free();
      try {
        backupDatabase(file, backup);
      } catch (err: any) {
        throw new DatabaseRefused(
          `The backup could not be written (${err.message}), so nothing was changed in ${name}.`,
        );
      }
      options.at?.("backup");
      large = true;
    }
    db.prepare(
      `INSERT INTO "_vard_schema" VALUES (:generation, :kind, :release, :service, :migrations, :steps, :backup, :made_by, :applied_at)`,
    ).run({
      generation: number,
      kind,
      release: options.migrations.release,
      service: canonicalJson(dataPart(doc)),
      migrations: JSON.stringify(accounted),
      steps: JSON.stringify(work.lines),
      backup,
      made_by: options.migrations.made_by,
      applied_at: work.now,
    });
    options.at?.("commit");
    db.exec("COMMIT");
    return {
      kind,
      generation: generationOf(db),
      number,
      release: options.migrations.release,
      lines: work.lines,
      backup,
    };
  } catch (err: any) {
    if (isBusy(err)) {
      throw new DatabaseRefused(
        `Another process has been writing to ${name} for 30 seconds. Stop the server, and run this again. Nothing was changed.`,
      );
    }
    throw err;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.exec(
      `PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON; PRAGMA synchronous = ${before.synchronous}; PRAGMA busy_timeout = ${before.timeout};`,
    );
    if (large) {
      try {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        // Somebody reads it now. It is done the next time.
      }
    }
  }
}

type Unfit = (problems: string[], advice?: string[]) => DatabaseRefused;

/** Everything inside the transaction, but the backup and the record. */
function change(db: DatabaseSync, doc: Doc, options: MigrateOptions, place: Place, unfit: Unfit) {
  const name = shownPath(place.named);
  const { migrations } = options;
  const { files, released } = migrations;
  const target = dataPart(doc);
  const record = readRecord(db);
  const now = new Date().toISOString();
  const zone = doc.service.time_zone ?? "UTC";
  const work: Work = { db, now, zone, have: shape(db), changed: false, lines: [] };
  const everyEntity = new Set([
    ...Object.keys(target.entities),
    ...files.flatMap((file) => Object.keys(file.before?.entities ?? {})),
  ]);

  const unknown = record ? new Map<string, number>() : strangers(db, work.have, everyEntity);
  if (!record && isUnused(work.have, everyEntity, unknown)) {
    refuseSameTable([...work.have.keys()], target);
    db.exec(schemaSql(target));
    addStartOptions(db, target);
    work.lines.push("made the tables of the service");
    const accounted: Accounted[] = files.map((f) => ({ name: f.name, hash: null }));
    return { kind: "new" as const, work, accounted, previous: null };
  }

  let from: Doc;
  let accounted: Accounted[];
  if (record) {
    from = record.service;
    accounted = record.migrations;
    checkRecord(work.have, doc, record, migrations, place);
  } else {
    ({ from, accounted } = startingPoint(work.have, target, options, place, everyEntity, unknown));
    work.lines.push("the database had no record of its service, and has one now");
    work.lines.push(
      "old rows were not checked against limits: --status names those that break one",
    );
    for (const table of unknown.keys()) {
      work.lines.push(`the table ${table} is empty and not in the service, and was left as it is`);
    }
  }

  const pending = files.filter((file) => !accounted.some((m) => m.name === file.name));
  if (pending.length) checkPending(doc, pending, options, place);

  // The tables of the runtime only ever get more, and never lose anything.
  const { add, cannot } = missingColumns(db);
  if (cannot.length) {
    throw new DatabaseRefused(
      `The database ${name} was not made by a version of vard-app that this one can go on from. These columns are missing, and no value for the rows that are there can be worked out: ${cannot.join(", ")}. Nothing was changed. Start the version of the app that last used the database, or begin with a new one.`,
    );
  }
  for (const sql of add) db.exec(sql);
  const system = wanted(target);
  for (const [table, want] of system) {
    if (!isSystem(table)) continue;
    const there = work.have.get(table);
    for (const [column, { type }] of there ? want.columns : []) {
      // Those it lacked are added by now.
      const found = there!.columns.get(column);
      if (found && found.type !== type) {
        throw unfit([`${table}.${column} is not as vard-app made it.`]);
      }
    }
    if (!there) db.exec(want.sql);
    for (const [index, { sql }] of want.indexes) if (!there?.indexes.has(index)) db.exec(sql);
  }
  work.have = shape(db);

  for (const file of pending) {
    const running = { file, migration: options.loaded![file.name]! };
    const after = file.released && file.after ? file.after : target;
    let late: ReturnType<typeof fillIn> | undefined;
    if (!record && file === pending[0]) {
      late = fillIn(work, file.before!);
      from = file.before!;
    } else if (!includes(from, file.before!)) {
      try {
        step(work, from, file.before!);
      } catch (err) {
        if (!(err instanceof DatabaseRefused) || !err.problems.length) throw err;
        const { problems } = err;
        throw unfit(problems, neverReleased(from, file.before!, [], problems));
      }
      from = file.before!;
    }
    try {
      step(work, from, after, running, late);
    } catch (err) {
      if (
        !(err instanceof DatabaseRefused) ||
        !err.problems.length ||
        err.message.startsWith(file.name)
      )
        throw err;
      const known = needs(file.before!, after);
      const advice = neverReleased(from, after, known, err.problems);
      throw new DatabaseRefused(
        [
          `${file.name} left rows that do not fit in ${name}:`,
          ...err.problems.map((p) => `  ${p}`),
          "Nothing was changed.",
          ...advice,
          ...(advice.length && file.released
            ? [
                `${file.name} is released. It can be changed only when no database has it yet: take migrations/released.json back as it was before it, change it, and release again.`,
              ]
            : []),
        ].join("\n"),
        err.problems,
      );
    }
    from = after;
    accounted = [...accounted, { name: file.name, hash: file.hash }];
  }
  if (pending.length) options.at?.("ran");
  try {
    step(work, from, target);
  } catch (err) {
    if (!(err instanceof DatabaseRefused) || !err.problems.length) throw err;
    const { problems } = err;
    const known = released ? needs(released.service, target) : null;
    throw unfit(problems, known ? neverReleased(from, target, known, problems) : []);
  }
  const want = wanted(target);
  if (!fits(work.have, want)) {
    throw new DatabaseRefused(
      `The tables of ${name} could not be made as the service needs them, and nothing was changed. This is a mistake in vard-app: please report it.`,
    );
  }
  if (released && files.every((f) => f.released) && !sameData(released.service, target)) {
    work.lines.push(
      'this service is not released: run "npx vard-app release" in the project and commit, or a later migration does not know what is stored here',
    );
  }
  return {
    kind: record ? ("changed" as const) : ("adopted" as const),
    work,
    accounted,
    previous: record,
  };
}

/** What only the record can tell: an older version of the app, a lost table, an edited file. */
function checkRecord(
  tables: Shape,
  doc: Doc,
  record: SchemaRecord,
  { release, files }: Migrations,
  { named, again }: Place,
): void {
  const name = shownPath(named);
  if (record.release > release) {
    throw new DatabaseRefused(
      [
        `The database ${name} was changed by a newer version of this app (release ${record.release}, ${record.applied_at}). This one is release ${release}. Nothing was changed.`,
        release === 0
          ? "Start that version. If this is that version, migrations/ did not come with it: it is deployed with the app."
          : "Start that version.",
        ...(record.backup
          ? [
              `To go back to this one, stop the server and restore the backup from before it: ${record.backup}`,
              "What was stored after that backup is then lost. To go on from here instead, make a new version with a migration.",
            ]
          : ["To go on from here instead, make a new version with a migration."]),
      ].join("\n"),
    );
  }
  for (const applied of record.migrations) {
    const file = files.find((f) => f.name === applied.name);
    if (file && (applied.hash === null || applied.hash === file.hash)) continue;
    throw new DatabaseRefused(
      [
        file
          ? `${applied.name} was applied to ${name}, and the file is another one now.`
          : `${applied.name} is done in ${name}, and migrations/ does not have it. Is this an older version of the app, or was the file removed?`,
        "An applied migration is never changed or removed. Put the file back as it was, and write a new migration.",
        ...again,
      ].join("\n"),
    );
  }
  for (const entity of Object.keys(record.service.entities)) {
    if (!doc.entities[entity]) continue;
    const table = tables.get(entity);
    if (!table) {
      throw new DatabaseRefused(
        `The database ${name} had a table for ${entity}, and it is not there now. Is this the right file, and is it whole? Nothing was changed.`,
      );
    }
    const fields = fieldsOf(doc, entity);
    const lost = Object.keys(fieldsOf(record.service, entity)).filter(
      (field) => fields[field] && !table.columns.has(field),
    );
    if (lost.length) {
      throw new DatabaseRefused(
        `The database ${name} had ${entity}.${lost.join(", ")}, and it is not there now. Is this the right file, and is it whole? Nothing was changed.`,
      );
    }
  }
}

/** Which service a database without a record was made from: one before a migration, or this one. */
function startingPoint(
  tables: Shape,
  target: Doc,
  { migrations, adopt }: MigrateOptions,
  { named, again }: Place,
  everyEntity: Set<string>,
  unknown: Map<string, number>,
) {
  const name = shownPath(named);
  const { files } = migrations;
  const points = [...files.map((file) => file.before), target].map((doc, done) => ({
    doc,
    done,
    // The name to adopt it by: the last migration that is in it.
    says: done === 0 ? "start" : files[done - 1]!.name,
    wrong: doc ? misfits(tables, doc, everyEntity, unknown) : ["its .json is missing"],
  }));
  const fit = points.filter((point) => point.wrong.length === 0);
  let chosen = fit.length === 1 ? fit[0] : undefined;
  if (adopt !== undefined && fit.length) {
    chosen = fit.find((point) => point.says === adopt);
    if (!chosen) {
      const could = fit.map((point) => point.says).join(", ");
      throw new DatabaseRefused(
        `The database ${name} is not as it is after ${adopt}. It can be: ${could}. Nothing was changed.`,
      );
    }
  }
  if (chosen) {
    return {
      from: presentPart(tables, chosen.doc!),
      accounted: files.slice(0, chosen.done).map((f): Accounted => ({ name: f.name, hash: null })),
    };
  }
  if (fit.length) {
    throw new DatabaseRefused(
      [
        `The database ${name} has no record of its service, and nothing was changed.`,
        "It fits more than one of the services it can have been made from. Say which migration is the last one that is already in it:",
        ...fit.map((point) =>
          point.says === "start"
            ? "  none of them: node gen/migrate.ts --adopt start"
            : `  ${point.says}: node gen/migrate.ts --adopt ${point.says}`,
        ),
      ].join("\n"),
    );
  }
  const nearest = points.reduce((a, b) => (b.wrong.length < a.wrong.length ? b : a));
  throw new DatabaseRefused(
    [
      `The database ${name} has no record of its service, and fits neither this service nor any file in migrations/:`,
      ...nearest.wrong.map((p) => `  ${p}`),
      "Nothing was changed. If the service was changed since it was last deployed: npx vard-app release --from <the vard.json in use>, then write a migration.",
      "If that was long ago: put what is missing back in the service, release and start it, and then remove it with a migration.",
      ...again,
    ].join("\n"),
    nearest.wrong,
  );
}

/** Whether the migrations that wait can be applied here, by this process. */
function checkPending(
  doc: Doc,
  pending: MigrationFile[],
  { migrations, loaded, unreleased }: MigrateOptions,
  { named, forPeople, again }: Place,
): void {
  const name = shownPath(named);
  const { files, problems } = migrations;
  const first = files.indexOf(pending[0]!);
  const late = files.slice(first + 1).find((file) => !pending.includes(file));
  if (late) {
    throw new DatabaseRefused(
      `${pending[0]!.name} comes before ${late.name}, which ${name} is already done with. Nothing was changed. Give it a number after it.`,
    );
  }
  const many = pending.length === 1 ? "1 migration" : `${pending.length} migrations`;
  const notReleased = pending.filter((file) => !file.released);
  if (!loaded) {
    const draft = notReleased[0]?.name;
    const stop =
      "Nothing was changed. Stop every server that uses it, and run: node gen/migrate.ts";
    const way =
      draft && forPeople
        ? [
            `Nothing was changed. ${draft} is not released, so it can still change, and it is never applied to a database that people use.`,
            "In the project: let a person approve it, run: npx vard-app release, and deploy that. Then run: node gen/migrate.ts",
          ]
        : [`${stop}${draft ? " --unreleased" : ""}`];
    throw new DatabaseRefused(
      [
        `The database ${name} waits for ${many}, and the server does not run on it:`,
        ...pending.map((file) => `  ${file.name}`),
        ...way,
        "To see what it does first: node gen/migrate.ts --try",
        ...(draft ? again : []),
      ].join("\n"),
    );
  }
  if (problems.length) {
    throw new DatabaseRefused(`${problems.join("\n")}\nNothing was changed.`, problems);
  }
  if (notReleased.length && !unreleased) {
    throw new DatabaseRefused(
      `${notReleased[0]!.name} is not released, so it can still change. Nothing was changed. Run "npx vard-app release" in the project and deploy that.${forPeople ? "" : " For a database for development: --unreleased."}`,
    );
  }
  for (const file of pending) {
    const decides = loaded[file.name]?.decides ?? [];
    const { missing } = undecided(
      file.before!,
      file.released && file.after ? file.after : doc,
      decides,
    );
    if (missing.length) {
      throw new DatabaseRefused(
        `${file.name} does not decide: ${missing.map((n) => n.id).join(", ")}. Nothing was changed. Add it to "decides", and write what the rows become.`,
      );
    }
  }
}

// --- Looking at a database ----------------------------------------------------------------------

/**
 * The old rows that break a limit, an invariant, a unique rule or a reference of the service.
 * They do not stop the server. They are refused when a command writes them again.
 */
export function oldProblems(db: DatabaseSync, doc: Doc): string[] {
  addFunctions(db);
  const tables = shape(db);
  const want = wanted(doc);
  const out: string[] = [];
  for (const entity of Object.keys(doc.entities)) {
    const table = tables.get(entity);
    const fields = fieldsOf(doc, entity);
    const names = Object.keys(fields).filter((name) => table?.columns.has(name));
    if (!table || names.length !== Object.keys(fields).length) continue;
    out.push(...wrongValues(db, doc, entity, names, (name) => name, ""));
    out.push(...repeated(db, entity, table, want.get(entity)!, undefined));
    out.push(...brokenInvariants(db, doc, entity, undefined, ""));
    for (const name of names) {
      const target = want.get(entity)!.columns.get(name)!.refers;
      if (!target || !tables.has(target)) continue;
      const lost = pointsToNothing(name, target);
      const n = count(db, `SELECT COUNT(*) AS n FROM ${q(entity)} AS t WHERE ${lost}`);
      if (n) out.push(`${entity}.${name} refers to a row that is not there in ${rows(n)}.`);
    }
  }
  return out;
}

/** Makes the database of a service at a path where there is none. */
export function createDatabase(file: string, doc: Doc, migrations: Migrations): void {
  const db = new DatabaseSync(file, { timeout: 5000 });
  try {
    useWal(db);
    migrateDatabase(db, doc, { migrations });
  } finally {
    db.close();
  }
}
