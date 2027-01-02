// How a vard/1 document is stored in SQLite: the tables, and values on their way in and out.
import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { compareDecimals, entityFields } from "vard-format";
import { type Doc, decimalSortKey, type FieldDef, lowerCase, uuidv7 } from "./util.ts";

export const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

const SQL_TYPES: Record<string, string> = { int: "INTEGER", bool: "INTEGER", float: "REAL" };
/** A list is stored as JSON, whatever its values are. */
export const sqlType = (def: FieldDef) => (def.array ? "TEXT" : (SQL_TYPES[def.type] ?? "TEXT"));
/**
 * What a list is when nothing is said. It is also how a table says that a column is a list: one
 * value and a list of them are both a text.
 */
export const EMPTY_LIST = "'[]'";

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

-- The last time that each job has run for: see system.ts. It is set in the transaction of the
-- command, so that a time is done by one process, once, and not at all when the command fails.
CREATE TABLE IF NOT EXISTS "_vard_schedule" (
  "name" TEXT PRIMARY KEY,
  "plan" TEXT NOT NULL,
  "slot" TEXT NOT NULL
) STRICT;

-- What the tables were made from. Rows are only added: the last one is the database as it is.
CREATE TABLE IF NOT EXISTS "_vard_schema" (
  "generation" INTEGER PRIMARY KEY,
  "kind" TEXT NOT NULL,
  "release" INTEGER NOT NULL,
  "service" TEXT NOT NULL,
  "migrations" TEXT NOT NULL,
  "steps" TEXT NOT NULL,
  "backup" TEXT,
  "made_by" TEXT NOT NULL,
  "applied_at" TEXT NOT NULL
) STRICT;

-- What is known about the database file itself, such as that it has been used in production.
CREATE TABLE IF NOT EXISTS "_vard_meta" (
  "key" TEXT PRIMARY KEY,
  "value" TEXT NOT NULL
) STRICT;

-- Signing in: see docs/signing-in.md of vard-app. No view, command or handler can reach these.
-- A password, a session and a link are only here as hashes.
CREATE TABLE IF NOT EXISTS "_vard_auth_accounts" (
  "user_id" TEXT PRIMARY KEY REFERENCES "User" ("id") ON DELETE CASCADE,
  "login" TEXT NOT NULL UNIQUE,
  "password" TEXT,
  "closed_at" TEXT,
  "created_at" TEXT NOT NULL,
  "password_changed_at" TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS "_vard_auth_sessions" (
  "token_hash" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "provider" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "seen_at" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS "_vard_auth_sessions_user" ON "_vard_auth_sessions" ("user_id");

CREATE TABLE IF NOT EXISTS "_vard_auth_links" (
  "user_id" TEXT PRIMARY KEY REFERENCES "User" ("id") ON DELETE CASCADE,
  "token_hash" TEXT NOT NULL UNIQUE,
  "created_at" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS "_vard_auth_attempts" (
  "key" TEXT PRIMARY KEY,
  "count" INTEGER NOT NULL,
  "until" TEXT NOT NULL
) STRICT;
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
 * Values in the rows that their enum does not have. Views would return them, so the server does
 * not start on them.
 */
export function unknownValues(db: DatabaseSync, doc: Doc): string[] {
  const out: string[] = [];
  for (const entity of Object.keys(doc.entities)) {
    for (const [name, field] of Object.entries<any>(entityFields(doc, entity))) {
      const values: string[] | undefined = doc.types?.[field.type]?.values;
      if (values) out.push(...outsideEnum(db, entity, name, name, field, values));
    }
  }
  return out;
}

/**
 * The values of one column that an enum does not have, with the number of rows of each. In a list,
 * each of its values is looked at. The column can have been a text until now, and the log of a
 * server in production has nothing that somebody wrote: there a row is named, and not the value.
 */
export function outsideEnum(
  db: DatabaseSync,
  entity: string,
  name: string,
  column: string,
  def: FieldDef,
  values: string[],
): string[] {
  const known = values.map((_, i) => `:v${i}`).join(", ");
  const [value, from] = def.array
    ? [
        "je.value",
        // A text that is no list is for the one who reads the value to refuse.
        `${q(entity)} AS t0, json_each(CASE WHEN json_valid(t0.${q(column)}) THEN t0.${q(column)} END) AS je`,
      ]
    : [`t0.${q(column)}`, `${q(entity)} AS t0`];
  const sql = `SELECT ${value} AS "value", COUNT(DISTINCT t0."id") AS "n" FROM ${from} WHERE ${value} IS NOT NULL AND ${value} NOT IN (${known}) GROUP BY ${value}`;
  const params = Object.fromEntries(values.map((v, i) => [`v${i}`, v]));
  if (process.env.NODE_ENV === "production") {
    const found = db
      .prepare(
        `SELECT COUNT(DISTINCT t0."id") AS "n", MIN(t0."id") AS "id" FROM ${from} WHERE ${value} IS NOT NULL AND ${value} NOT IN (${known})`,
      )
      .get(params) as Record<string, any>;
    return found.n
      ? [
          `${entity}.${name} has a value that ${def.type} does not have in ${found.n} row(s), such as ${found.id}. Give the rows another value.`,
        ]
      : [];
  }
  return (db.prepare(sql).all(params) as Record<string, any>[]).map(
    (row) =>
      `${entity}.${name} is ${JSON.stringify(row.value)} in ${row.n} row(s), and ${def.type} has no such value. Give the rows another value.`,
  );
}

/** Where the database is, when it is a file. */
export function databaseFile(db: DatabaseSync): string | null {
  try {
    return (db as unknown as { location?: () => string | null }).location?.() || null;
  } catch {
    return null;
  }
}

/**
 * Makes sure that a database file is in WAL mode, where one can read while another writes. Two
 * servers that start on a new database at once can be told that it is locked here, whatever
 * timeout they have, so it is tried again for a while.
 */
export function useWal(db: DatabaseSync, patience = 5000): void {
  const until = Date.now() + patience;
  while (true) {
    try {
      db.exec("PRAGMA journal_mode = WAL;");
      return;
    } catch (err: any) {
      if (!isBusy(err) || Date.now() > until) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

/** When the database was first used in production, or null when it never was. */
export function productionSince(db: DatabaseSync): string | null {
  const there = db
    .prepare(`SELECT 1 FROM main.sqlite_master WHERE "type" = 'table' AND "name" = '_vard_meta'`)
    .get();
  if (!there) return null;
  const sql = `SELECT "value" FROM "_vard_meta" WHERE "key" = 'production_since'`;
  return ((db.prepare(sql).get() as { value: string } | undefined)?.value ?? null) as string | null;
}

/** Whether people use the database, or this process says that they will. */
export const isForPeople = (db: DatabaseSync): boolean =>
  process.env.NODE_ENV === "production" || productionSince(db) !== null;

/** For what must never be done to a database that people use. Throws, and says what it was. */
export function refuseInProduction(db: DatabaseSync, what: string): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `NODE_ENV is production, and ${what} is only for development. Nothing was done.`,
    );
  }
  const since = productionSince(db);
  if (since === null) return;
  throw new Error(
    `The database has been used in production since ${since.slice(0, 10)}, and ${what} is only for development. Nothing was done.`,
  );
}

/** While this file is there, a restore is running or was stopped halfway. */
export const restoringFile = (database: string) => `${database}.restoring`;

/** The database is being put back. The one who starts a server reads only what to do. */
export class Restoring extends Error {
  constructor(message: string) {
    super(message);
    this.stack = message;
  }
}

/** Refuses a database that is being put back: what is at its path now is not what it will be. */
export function refuseRestoring(database: string): void {
  const file = restoringFile(database);
  if (!existsSync(file)) return;
  throw new Restoring(
    `${file} is there: a restore is running, or was stopped halfway. Run the restore again: node gen/ops.ts restore <backup>`,
  );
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
export function missingColumns(db: DatabaseSync): { add: string[]; cannot: string[] } {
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
export function missingOptions(db: DatabaseSync, doc: Doc) {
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
 * Gives the names of those it added.
 */
export function addStartOptions(db: DatabaseSync, doc: Doc): string[] {
  const missing = missingOptions(db, doc);
  for (const { set, place, key, label, color } of missing) {
    db.prepare(
      `INSERT INTO "_vard_options" ("id", "set_name", "key", "label", "color", "sort_order") VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT ("set_name", "key") DO NOTHING`,
    ).run(uuidv7(), set, key, label, color ?? null, place);
  }
  return missing.map(({ set, key }) => `${set}.${key}`);
}

/** How long SQLite itself waits for a lock on this connection, in milliseconds. */
export const busyTimeout = (db: DatabaseSync): number =>
  Number(Object.values(db.prepare("PRAGMA busy_timeout").get() ?? {})[0] ?? 0);

/** Another process is writing. The digits above the last byte say why. */
export const isBusy = (err: any) => typeof err?.errcode === "number" && (err.errcode & 0xff) === 5;

/** Functions that the generated SQL uses for what SQLite cannot do the way the standard says. */
export function addFunctions(db: DatabaseSync): void {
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
