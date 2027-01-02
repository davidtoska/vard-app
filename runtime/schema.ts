// How a vard/1 document is stored in SQLite: the tables, and values on their way in and out.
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
      // A value that was removed from an enum must not stay in the rows: views would return it.
      const values: string[] | undefined = doc.types?.[field.type]?.values;
      if (values && column.type === "TEXT") {
        const known = values.map((_, i) => `:v${i}`).join(", ");
        const sql = `SELECT ${q(name)} AS "value", COUNT(*) AS "n" FROM ${q(entity)} WHERE ${q(name)} IS NOT NULL AND ${q(name)} NOT IN (${known}) GROUP BY ${q(name)}`;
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

/** Functions that the generated SQL uses for what SQLite cannot do the way the standard says. */
export function prepareDatabase(db: DatabaseSync, doc: Doc): void {
  db.exec("PRAGMA foreign_keys = ON;");
  // A table that exists is never changed, so one from an earlier document must be found here.
  const drift = schemaDrift(db, doc);
  if (drift.length) throw new Error(driftMessage(db, drift));
  db.exec(schemaSql(doc));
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
