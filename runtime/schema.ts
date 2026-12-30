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

/** Functions that the generated SQL uses for what SQLite cannot do the way the standard says. */
export function prepareDatabase(db: DatabaseSync, doc: Doc): void {
  db.exec("PRAGMA foreign_keys = ON;");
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
