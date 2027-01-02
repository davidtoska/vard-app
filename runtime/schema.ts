// How a vard/1 document is stored in SQLite: the tables, and values on their way in and out.
import type { DatabaseSync } from "node:sqlite";
import { compareDecimals, entityFields } from "vard-format";
import { type Doc, decimalSortKey, type FieldDef, lowerCase, uuidv7 } from "./util.ts";

export const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

const SQL_TYPES: Record<string, string> = { int: "INTEGER", bool: "INTEGER", float: "REAL" };
/** A list is stored as JSON, whatever its values are. */
export const sqlType = (def: FieldDef) => (def.array ? "TEXT" : (SQL_TYPES[def.type] ?? "TEXT"));
const EMPTY_LIST = "'[]'";

const SYSTEM_TABLES = `CREATE TABLE IF NOT EXISTS "_vard_options" (
  "id" TEXT PRIMARY KEY,
  "set_name" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1,
  UNIQUE ("set_name", "key")
) STRICT;

CREATE TABLE IF NOT EXISTS "_vard_files" (
  "id" TEXT PRIMARY KEY,
  "content" BLOB NOT NULL,
  "filename" TEXT NOT NULL,
  "content_type" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "owner_id" TEXT,
  "client" TEXT,
  "command" TEXT,
  "input" TEXT,
  "attached" INTEGER NOT NULL DEFAULT 0,
  "created_at" TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS "_vard_events" (
  "seq" INTEGER PRIMARY KEY AUTOINCREMENT,
  "name" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "delivered_at" TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS "_vard_events_waiting" ON "_vard_events" ("seq") WHERE "delivered_at" IS NULL;

CREATE TABLE IF NOT EXISTS "_vard_replies" (
  "slot" TEXT PRIMARY KEY,
  "hash" TEXT NOT NULL,
  "reply" TEXT NOT NULL,
  "created_at" TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS "_vard_replies_created_at" ON "_vard_replies" ("created_at");
`;

/** The whole schema as SQL. It only creates what is missing, and never changes a table. */
export function schemaSql(doc: Doc): string {
  const parts = [SYSTEM_TABLES];
  for (const [entity, def] of Object.entries<any>(doc.entities)) {
    const columns: string[] = [];
    const indexes: string[] = [];
    for (const [name, field] of Object.entries<any>(entityFields(doc, entity))) {
      let column = `  ${q(name)} ${sqlType(field)}`;
      if (name === "id") column += " PRIMARY KEY";
      else if (!field.nullable) column += " NOT NULL";
      if (field.array) column += ` DEFAULT ${EMPTY_LIST}`;
      if (field.unique && name !== "id") column += " UNIQUE";
      if (field.references) column += ` REFERENCES ${q(field.references)} ("id")`;
      if (field.choice_set) column += ` REFERENCES "_vard_options" ("id")`;
      if (field.type === "file") column += ` REFERENCES "_vard_files" ("id")`;
      columns.push(column);
      // Without an index, deleting what is referred to reads the whole table.
      if (field.references || field.choice_set || field.type === "file") {
        indexes.push(
          `CREATE INDEX IF NOT EXISTS ${q(`${entity}_${name}`)} ON ${q(entity)} (${q(name)});`,
        );
      }
    }
    for (const index of def.indexes ?? []) {
      const name = q(`${entity}_${index.fields.join("_")}_${index.unique ? "unique" : "index"}`);
      const unique = index.unique ? "UNIQUE " : "";
      const fields = index.fields.map(q).join(", ");
      indexes.push(`CREATE ${unique}INDEX IF NOT EXISTS ${name} ON ${q(entity)} (${fields});`);
    }
    parts.push(
      `CREATE TABLE IF NOT EXISTS ${q(entity)} (\n${columns.join(",\n")}\n) STRICT;`,
      ...indexes,
      "",
    );
  }
  return parts.join("\n");
}

/**
 * How the tables that are already in the database differ from the document: columns, their types
 * and whether they can be empty. A table that is not there yet is no difference: it is made.
 */
export function schemaDrift(db: DatabaseSync, doc: Doc): string[] {
  const out: string[] = [];
  for (const entity of Object.keys(doc.entities)) {
    const stored = db.prepare(`PRAGMA table_info(${q(entity)})`).all() as Record<string, any>[];
    if (stored.length === 0) continue;
    const fields = entityFields(doc, entity) as Record<string, any>;
    for (const [name, field] of Object.entries(fields)) {
      const column = stored.find((c) => c.name === name);
      if (!column) {
        out.push(`${entity}.${name} is not in the database.`);
        continue;
      }
      const type = sqlType(field);
      if (column.type !== type) {
        out.push(
          `${entity}.${name} is ${column.type} in the database, and ${type} in the document.`,
        );
      }
      if (name !== "id" && Boolean(column.notnull) === Boolean(field.nullable)) {
        const [is, says] = field.nullable ? ["cannot", "can"] : ["can", "cannot"];
        out.push(`${entity}.${name} ${is} be empty in the database, and ${says} in the document.`);
      }
      // One value and a list of them are both a text, and only the default tells them apart.
      const isList = column.dflt_value === EMPTY_LIST;
      if (type === "TEXT" && column.type === "TEXT" && isList !== Boolean(field.array)) {
        const [is, says] = isList ? ["a list", "one value"] : ["one value", "a list"];
        out.push(`${entity}.${name} is ${is} in the database, and ${says} in the document.`);
        continue;
      }
      // A value that was removed from an enum must not stay in the rows: views would return it.
      const values: string[] | undefined = doc.types?.[field.type]?.values;
      if (values && column.type === "TEXT") {
        const known = values.map((_, i) => `:v${i}`).join(", ");
        const [value, from] = field.array
          ? [`je.value`, `${q(entity)} AS t0, json_each(t0.${q(name)}) AS je`]
          : [`t0.${q(name)}`, `${q(entity)} AS t0`];
        const sql = `SELECT ${value} AS "value", COUNT(*) AS "n" FROM ${from} WHERE ${value} IS NOT NULL AND ${value} NOT IN (${known}) GROUP BY ${value}`;
        const params = Object.fromEntries(values.map((v, i) => [`v${i}`, v]));
        for (const row of db.prepare(sql).all(params) as Record<string, any>[]) {
          out.push(
            `${entity}.${name} is ${JSON.stringify(row.value)} in ${row.n} row(s), and ${field.type} has no such value. Give the rows another value.`,
          );
        }
      }
    }
    for (const column of stored) {
      if (!Object.hasOwn(fields, column.name)) {
        out.push(`${entity}.${column.name} is in the database, and not in the document.`);
      }
    }
  }
  return out;
}

/** Where the database is, when it is a file. */
export function databaseFile(db: DatabaseSync): string | null {
  try {
    return (db as unknown as { location?: () => string | null }).location?.() || null;
  } catch {
    return null;
  }
}

/** What to tell the one who starts a service on a database of an earlier document. */
export function driftMessage(db: DatabaseSync, drift: string[]): string {
  const file = databaseFile(db);
  return [
    `The database${file ? ` ${file}` : ""} was made from another version of the document:`,
    ...drift.map((d) => `  ${d}`),
    "The runtime makes the tables that are missing, and never changes one.",
    "- A database for development: remove the file, and it is made again when the server starts.",
    "- A database with rows to keep: take a copy of the file, and change the tables to match.",
    "  How, and what to think of, is in node_modules/vard-app/docs/changing-a-service.md.",
  ].join("\n");
}

/** The columns of each table of the runtime itself, as `SYSTEM_TABLES` writes them. */
const SYSTEM_COLUMNS = [
  ...SYSTEM_TABLES.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)" \(\n([\s\S]*?)\n\) STRICT/g),
].map(([, table, body]) => ({
  table: table!,
  columns: [...body!.matchAll(/^ {2}("(\w+)" .*?),?$/gm)].map(([, sql, name]) => ({
    name: name!,
    sql: sql!,
  })),
}));

/**
 * The columns that the tables of the runtime lack, in a database from an earlier version of it. A
 * column that can be empty, or has a default, is added with no harm to the rows that are there.
 */
function missingColumns(db: DatabaseSync): { add: string[]; cannot: string[] } {
  const add: string[] = [];
  const cannot: string[] = [];
  for (const { table, columns } of SYSTEM_COLUMNS) {
    const stored = db.prepare(`PRAGMA table_info(${q(table)})`).all() as Record<string, any>[];
    if (stored.length === 0) continue;
    for (const { name, sql } of columns) {
      if (stored.some((c) => c.name === name)) continue;
      if (/ PRIMARY KEY| NOT NULL(?!.* DEFAULT)/.test(sql)) cannot.push(`${table}.${name}`);
      else add.push(`ALTER TABLE ${q(table)} ADD COLUMN ${sql};`);
    }
  }
  return { add, cannot };
}

/** The options that the choice sets start with, and that are not there. */
function missingOptions(db: DatabaseSync, doc: Doc) {
  const there = db.prepare(`SELECT 1 FROM "_vard_options" WHERE "set_name" = ? AND "key" = ?`);
  return Object.entries<any>(doc.choice_sets ?? {}).flatMap(([set, def]) =>
    ((def.options ?? []) as any[])
      .map((option, place) => ({ set, place, ...option }))
      .filter((option) => !there.get(set, option.key)),
  );
}

/**
 * Adds the options that the choice sets start with. One that is there is never changed, also when
 * it is renamed or archived. Another process may add the same one first, and then that one stays.
 */
export function addStartOptions(db: DatabaseSync, doc: Doc): void {
  for (const { set, place, key, label, color } of missingOptions(db, doc)) {
    db.prepare(
      `INSERT INTO "_vard_options" ("id", "set_name", "key", "label", "color", "sort_order") VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT ("set_name", "key") DO NOTHING`,
    ).run(uuidv7(), set, key, label, color ?? null, place);
  }
}

/** Whether the database has everything, so that a start writes nothing and waits for nobody. */
function isReady(db: DatabaseSync, doc: Doc): boolean {
  const there = new Set(
    (db.prepare(`SELECT "name" FROM "sqlite_master"`).all() as { name: string }[]).map(
      ({ name }) => name,
    ),
  );
  const wanted = schemaSql(doc).matchAll(
    /^CREATE (?:UNIQUE )?(?:TABLE|INDEX) IF NOT EXISTS "(\w+)"/gm,
  );
  return (
    [...wanted].every(([, name]) => there.has(name!)) &&
    missingColumns(db).add.length === 0 &&
    missingOptions(db, doc).length === 0
  );
}

/**
 * Makes what is missing, in one transaction: the tables and indexes of the document, the options
 * its choice sets start with, and what a newer version of this runtime has added to its own
 * tables. Everything is made or nothing, also when several processes start at once.
 */
function makeReady(db: DatabaseSync, doc: Doc): void {
  const { cannot } = missingColumns(db);
  if (cannot.length) {
    const file = databaseFile(db);
    throw new Error(
      `The database${file ? ` ${file}` : ""} was not made by a version of vard-app that this one can go on from. These columns are missing, and no value for the rows that are there can be worked out: ${cannot.join(", ")}. Nothing was changed. Start the version of the app that last used the database, or begin with a new one.`,
    );
  }
  if (isReady(db, doc)) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const sql of missingColumns(db).add) db.exec(sql);
    try {
      db.exec(schemaSql(doc));
    } catch (err: any) {
      if (err?.errcode !== 2067) throw err;
      const columns = /failed: (.+)$/.exec(String(err.message))?.[1] ?? "its fields";
      throw new Error(
        `The document has a new unique index on ${columns}, and two rows or more have the same values there. Nothing was changed. Make the rows different first: see node_modules/vard-app/docs/changing-a-service.md.`,
      );
    }
    addStartOptions(db, doc);
    db.exec("COMMIT");
  } catch (err) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw err;
  }
}

/** How long a start waits, in milliseconds, for another process that is writing. */
const START_WAIT = 10_000;

/** How long SQLite itself waits for a lock on this connection, in milliseconds. */
export const busyTimeout = (db: DatabaseSync): number =>
  Number(Object.values(db.prepare("PRAGMA busy_timeout").get() ?? {})[0] ?? 0);

/** Makes the database ready for the document, and adds the functions that the SQL uses. */
export function prepareDatabase(db: DatabaseSync, doc: Doc): void {
  db.exec("PRAGMA foreign_keys = ON;");
  const before = busyTimeout(db);
  db.exec(`PRAGMA busy_timeout = ${Math.max(before, START_WAIT)};`);
  try {
    // A table that exists is never changed, so one from an earlier document must be found here.
    const drift = schemaDrift(db, doc);
    if (drift.length) throw new Error(driftMessage(db, drift));
    makeReady(db, doc);
  } finally {
    db.exec(`PRAGMA busy_timeout = ${before};`);
  }
  addFunctions(db);
}

/** Functions that the generated SQL uses for what SQLite cannot do the way the standard says. */
function addFunctions(db: DatabaseSync): void {
  const fn = (name: string, f: (...args: any[]) => unknown) =>
    db.function(name, { deterministic: true }, f as never);
  // A filter asks with the same text for every row, so the last one is kept in lower case.
  const last = { text: "", lower: "" };
  const wanted = (text: string) => {
    if (text !== last.text) Object.assign(last, { text, lower: lowerCase(text) });
    return last.lower;
  };
  fn("vard_dcmp", (a, b) => (a === null || b === null ? null : compareDecimals(a, b)));
  fn("vard_dkey", (a) => (a === null ? null : decimalSortKey(a)));
  fn("vard_contains", (a, b) =>
    a === null || b === null ? null : Number(lowerCase(a).includes(wanted(b))),
  );
  fn("vard_starts", (a, b) =>
    a === null || b === null ? null : Number(lowerCase(a).startsWith(wanted(b))),
  );
  // A filter asks about the same list for every row, so the last one is kept as it was read.
  const list = { text: "[]", values: new Set<unknown>() };
  fn("vard_has", (text, value) => {
    if (text === null || value === null) return null;
    if (text !== list.text) Object.assign(list, { text, values: new Set(JSON.parse(text)) });
    return Number(list.values.has(value));
  });
  addDecimalSum(db);
}

/** 15 digits are always exact in a number, and a few hundred such numbers added are too. */
const SMALL = 15;
const ROOM = 2 ** 52;

/**
 * `vard_dsum`: the exact sum of decimals, as a text with 12 decimals. `SUM` would make them floats.
 * Most values are small, and are added as whole numbers until there is no more room for it.
 */
function addDecimalSum(db: DatabaseSync): void {
  type Sum = { small: number; decimals: number; rest: bigint };
  const unit = (decimals: number) => 10n ** BigInt(12 - decimals);
  const flush = (sum: Sum) => {
    sum.rest += BigInt(sum.small) * unit(sum.decimals);
    sum.small = 0;
  };
  db.aggregate("vard_dsum", {
    deterministic: true,
    start: () => ({ small: 0, decimals: 0, rest: 0n }) as never,
    step: ((sum: Sum, value: string | null) => {
      if (value === null) return sum;
      const point = value.indexOf(".");
      const decimals = value.length - point - 1;
      const digits = value.slice(0, point) + value.slice(point + 1);
      if (decimals !== sum.decimals) {
        flush(sum);
        sum.decimals = decimals;
      }
      if (digits.length <= SMALL) {
        sum.small += Number(digits);
        if (sum.small > ROOM || sum.small < -ROOM) flush(sum);
      } else sum.rest += BigInt(digits) * unit(decimals);
      return sum;
    }) as never,
    result: ((sum: Sum) => {
      flush(sum);
      const { rest } = sum;
      const digits = (rest < 0n ? -rest : rest).toString().padStart(13, "0");
      return `${rest < 0n ? "-" : ""}${digits.slice(0, -12)}.${digits.slice(-12)}`;
    }) as never,
  } as never);
}

/** The sum as a field with so many decimals has it. */
export function sumText(sum: string, scale: number): string {
  const end = sum.length - 12 + scale;
  // A row that was stored with more decimals than the field now has keeps them, and so does a sum.
  return /^0*$/.test(sum.slice(end)) ? sum.slice(0, end) : sum.replace(/0+$/, "");
}

export function toDb(def: FieldDef, value: any): any {
  if (value === null || value === undefined) return null;
  if (def.array || def.type === "json") return JSON.stringify(value);
  if (def.type === "bool") return value ? 1 : 0;
  if (def.type === "file") return typeof value === "object" ? value.id : value;
  return value;
}

export function fromDb(def: FieldDef, value: any): any {
  if (value === null || value === undefined) return null;
  if (def.array || def.type === "json") return JSON.parse(value);
  if (def.type === "bool") return Boolean(value);
  return value;
}

/** An option as an answer and a handler have it. */
export const presentOption = (o: Record<string, any>) => ({
  id: o.id as string,
  key: o.key as string,
  label: o.label as string,
  color: (o.color ?? null) as string | null,
  sort_order: o.sort_order as number,
  active: Boolean(o.active),
});

/** What rows are sorted by: a decimal by its value, and an enum by the place of its value. */
export function sortKey(doc: Doc, def: FieldDef, column: string): string {
  if (def.type === "decimal") return `vard_dkey(${column})`;
  const values: string[] | undefined = doc.types?.[def.type]?.values;
  if (!values) return column;
  // The names of values have only letters, digits and _.
  return `CASE ${column} ${values.map((v, i) => `WHEN '${v}' THEN ${i}`).join(" ")} END`;
}

/**
 * Is one of these values, as they are stored. They are one value to SQLite, so that no list is too
 * long for it, and the SQL is the same for every list. Unknown when the column is null.
 */
export function amongSql(
  type: string | undefined,
  column: string,
  values: unknown[],
  bind: (value: unknown) => string,
): string {
  const list = (all: unknown[]) => bind(JSON.stringify(all));
  // SQLite may read the last digit of a float in another way than it was written.
  if (type === "float") return `vard_has(${list(values)}, ${column})`;
  const [asked, all] =
    type === "decimal"
      ? [`vard_dkey(${column})`, (values as string[]).map(decimalSortKey)]
      : [column, values];
  return `${asked} IN (SELECT "value" FROM json_each(${list(all)}))`;
}

export function decodeRow(doc: Doc, entity: string, row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [name, def] of Object.entries<any>(entityFields(doc, entity))) {
    out[name] = fromDb(def, row[name]);
  }
  return out;
}
