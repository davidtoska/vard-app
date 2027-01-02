// How a vard/1 document is stored in SQLite: the tables, and values on their way in and out.
import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { compareDecimals, entityFields } from "vard-format";
import { type Doc, decimalSortKey, type FieldDef } from "./util.ts";

export const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

const SQL_TYPES: Record<string, string> = { int: "INTEGER", bool: "INTEGER", float: "REAL" };
export const sqlType = (def: FieldDef) => SQL_TYPES[def.type] ?? "TEXT";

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

CREATE TABLE IF NOT EXISTS "_vard_replies" (
  "slot" TEXT PRIMARY KEY,
  "hash" TEXT NOT NULL,
  "reply" TEXT NOT NULL,
  "created_at" TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS "_vard_replies_created_at" ON "_vard_replies" ("created_at");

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
      if (field.unique && name !== "id") column += " UNIQUE";
      if (field.references) column += ` REFERENCES ${q(field.references)} ("id")`;
      if (field.choice_set) column += ` REFERENCES "_vard_options" ("id")`;
      if (field.type === "file") column += ` REFERENCES "_vard_files" ("id")`;
      columns.push(column);
      if (field.references || field.choice_set) {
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
      if (values) out.push(...outsideEnum(db, entity, name, name, field.type, values));
    }
  }
  return out;
}

/** The values of one column that an enum does not have, with the number of rows of each. */
export function outsideEnum(
  db: DatabaseSync,
  entity: string,
  name: string,
  column: string,
  type: string,
  values: string[],
): string[] {
  const known = values.map((_, i) => `:v${i}`).join(", ");
  const sql = `SELECT ${q(column)} AS "value", COUNT(*) AS "n" FROM ${q(entity)} WHERE ${q(column)} IS NOT NULL AND ${q(column)} NOT IN (${known}) GROUP BY ${q(column)}`;
  const params = Object.fromEntries(values.map((v, i) => [`v${i}`, v]));
  return (db.prepare(sql).all(params) as Record<string, any>[]).map(
    (row) =>
      `${entity}.${name} is ${JSON.stringify(row.value)} in ${row.n} row(s), and ${type} has no such value. Give the rows another value.`,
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
      if (err?.errcode !== 5 || Date.now() > until) throw err;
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

/** Functions that the generated SQL uses for what SQLite cannot do the way the standard says. */
export function addFunctions(db: DatabaseSync): void {
  const fn = (name: string, f: (...args: any[]) => unknown) =>
    db.function(name, { deterministic: true }, f as never);
  fn("vard_dcmp", (a, b) => (a === null || b === null ? null : compareDecimals(a, b)));
  fn("vard_dkey", (a) => (a === null ? null : decimalSortKey(a)));
  fn("vard_contains", (a, b) =>
    a === null || b === null ? null : Number(a.toLowerCase().includes(b.toLowerCase())),
  );
  fn("vard_starts", (a, b) =>
    a === null || b === null ? null : Number(a.toLowerCase().startsWith(b.toLowerCase())),
  );
}

export function toDb(def: FieldDef, value: any): any {
  if (value === null || value === undefined) return null;
  if (def.type === "bool") return value ? 1 : 0;
  if (def.type === "json") return JSON.stringify(value);
  if (def.type === "file") return typeof value === "object" ? value.id : value;
  return value;
}

export function fromDb(def: FieldDef, value: any): any {
  if (value === null || value === undefined) return null;
  if (def.type === "bool") return Boolean(value);
  if (def.type === "json") return JSON.parse(value);
  return value;
}

export function decodeRow(doc: Doc, entity: string, row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [name, def] of Object.entries<any>(entityFields(doc, entity))) {
    out[name] = fromDb(def, row[name]);
  }
  return out;
}
