import {
  type EntityDef,
  type ExprIR,
  type FieldDef,
  has,
  own,
  SRV_OPTION_ENTITY,
  type SrvSpec,
} from "@srv/format";
import type { DbExecutor } from "./adapter.js";
import { quoteIdent, type SqlDialect } from "./dialect.js";

function sqlLiteral(val: unknown, dialect: SqlDialect): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "boolean") {
    return dialect === "postgres" ? (val ? "TRUE" : "FALSE") : val ? "1" : "0";
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val))
      throw new Error(`Invalid numeric literal in CHECK constraint: ${val}`);
    return String(val);
  }
  if (typeof val === "string") {
    return `'${val.replace(/'/g, "''")}'`;
  }
  return `'${JSON.stringify(val).replace(/'/g, "''")}'`;
}

function escapeLike(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function compileCheckOperand(node: ExprIR, dialect: SqlDialect): string {
  if ("lit" in node) {
    return sqlLiteral(node.lit, dialect);
  }
  if ("var" in node) {
    const dot = node.var.indexOf(".");
    const root = dot === -1 ? "" : node.var.slice(0, dot);
    const col = dot === -1 ? node.var : node.var.slice(dot + 1);
    if (root !== "row") {
      throw new Error(`Invariant CHECK constraint only allows row.* variables, got "${node.var}".`);
    }
    return quoteIdent(col);
  }
  return compileInvariantCheck(node, dialect);
}

function compileInvariantCheck(node: ExprIR, dialect: SqlDialect): string {
  if ("lit" in node) {
    if (node.lit === true) return "(1 = 1)";
    if (node.lit === false || node.lit === null) return "(1 = 0)";
    return sqlLiteral(node.lit, dialect);
  }
  if ("var" in node) {
    return compileCheckOperand(node, dialect);
  }
  switch (node.op) {
    case "and":
      return `(${node.args.map((a) => compileInvariantCheck(a, dialect)).join(" AND ")})`;
    case "or":
      return `(${node.args.map((a) => compileInvariantCheck(a, dialect)).join(" OR ")})`;
    case "not":
      return `(NOT ${compileInvariantCheck(node.arg, dialect)})`;
    case "is_null":
      return `(${compileCheckOperand(node.arg, dialect)} IS NULL)`;
    case "eq":
      if ("lit" in node.right && node.right.lit === null) {
        return `(${compileCheckOperand(node.left, dialect)} IS NULL)`;
      }
      if ("lit" in node.left && node.left.lit === null) {
        return `(${compileCheckOperand(node.right, dialect)} IS NULL)`;
      }
      return `(${compileCheckOperand(node.left, dialect)} = ${compileCheckOperand(node.right, dialect)})`;
    case "neq":
      if ("lit" in node.right && node.right.lit === null) {
        return `(${compileCheckOperand(node.left, dialect)} IS NOT NULL)`;
      }
      if ("lit" in node.left && node.left.lit === null) {
        return `(${compileCheckOperand(node.right, dialect)} IS NOT NULL)`;
      }
      return `(${compileCheckOperand(node.left, dialect)} <> ${compileCheckOperand(node.right, dialect)})`;
    case "lt":
      return `(${compileCheckOperand(node.left, dialect)} < ${compileCheckOperand(node.right, dialect)})`;
    case "lte":
      return `(${compileCheckOperand(node.left, dialect)} <= ${compileCheckOperand(node.right, dialect)})`;
    case "gt":
      return `(${compileCheckOperand(node.left, dialect)} > ${compileCheckOperand(node.right, dialect)})`;
    case "gte":
      return `(${compileCheckOperand(node.left, dialect)} >= ${compileCheckOperand(node.right, dialect)})`;
    case "in":
      if ("lit" in node.right && Array.isArray(node.right.lit)) {
        if (node.right.lit.length === 0) return "(1 = 0)";
        const vals = node.right.lit.map((v) => sqlLiteral(v, dialect)).join(", ");
        return `(${compileCheckOperand(node.left, dialect)} IN (${vals}))`;
      }
      return `(${compileCheckOperand(node.left, dialect)} IN (${compileCheckOperand(node.right, dialect)}))`;
    case "contains": {
      if ("lit" in node.right && typeof node.right.lit === "string") {
        const pattern = sqlLiteral(`%${escapeLike(node.right.lit)}%`, dialect);
        return dialect === "postgres"
          ? `(${compileCheckOperand(node.left, dialect)} ILIKE ${pattern} ESCAPE '\\')`
          : `(LOWER(${compileCheckOperand(node.left, dialect)}) LIKE LOWER(${pattern}) ESCAPE '\\')`;
      }
      throw new Error("CHECK constraint 'contains' requires a string literal right operand.");
    }
    case "starts_with": {
      if ("lit" in node.right && typeof node.right.lit === "string") {
        const pattern = sqlLiteral(`${escapeLike(node.right.lit)}%`, dialect);
        return dialect === "postgres"
          ? `(${compileCheckOperand(node.left, dialect)} ILIKE ${pattern} ESCAPE '\\')`
          : `(LOWER(${compileCheckOperand(node.left, dialect)}) LIKE LOWER(${pattern}) ESCAPE '\\')`;
      }
      throw new Error("CHECK constraint 'starts_with' requires a string literal right operand.");
    }
    case "exists":
      throw new Error("exists expression cannot compile to a DB CHECK constraint.");
  }
}

const ON_DELETE_SQL: Record<string, string> = {
  cascade: " ON DELETE CASCADE",
  restrict: " ON DELETE RESTRICT",
  set_null: " ON DELETE SET NULL",
};

function sqlType(field: FieldDef, spec: SrvSpec, dialect: SqlDialect): string {
  const isEnum = has(spec.types, field.type);
  if (dialect === "postgres") {
    if (isEnum) return "TEXT";
    switch (field.type) {
      case "uuid":
        return "UUID";
      case "string":
      case "email":
        return "TEXT";
      case "int":
        return "BIGINT"; // 64-bit like SQLite; the validators limit input to +/-(2^53 - 1)
      case "float":
        return "DOUBLE PRECISION";
      case "bool":
        return "BOOLEAN";
      case "timestamp":
        return "TIMESTAMPTZ(3)"; // JavaScript dates and pagination cursors have millisecond precision
      case "json":
        return "JSONB";
      default:
        return "TEXT";
    }
  }
  // SQLite
  if (isEnum) return "TEXT";
  switch (field.type) {
    case "int":
    case "bool":
      return "INTEGER";
    case "float":
      return "REAL";
    default:
      return "TEXT";
  }
}

function formatDefault(val: unknown, dialect: SqlDialect): string {
  if (val === null) return "NULL";
  if (typeof val === "boolean") {
    return dialect === "postgres" ? (val ? "TRUE" : "FALSE") : val ? "1" : "0";
  }
  if (typeof val === "number") return String(val);
  if (typeof val === "string") {
    return `'${val.replace(/'/g, "''")}'`;
  }
  return `'${JSON.stringify(val).replace(/'/g, "''")}'`;
}

function topoSortEntities(spec: SrvSpec): string[] {
  const names = Object.keys(spec.entities).sort();
  // Ensure User comes first when present
  const ordered = names.includes("User")
    ? ["User", ...names.filter((n) => n !== "User")]
    : [...names];

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const result: string[] = [];

  const visit = (name: string) => {
    if (visited.has(name) || visiting.has(name)) return;
    visiting.add(name);
    const ent = spec.entities[name];
    if (ent) {
      const fields = Object.values(ent.fields);
      // Visit non-nullable FKs first, then nullable FKs
      for (const nullablePass of [false, true]) {
        for (const f of fields) {
          if (Boolean(f.nullable) !== nullablePass) continue;
          const ref = f.references?.entity;
          if (ref && ref !== SRV_OPTION_ENTITY && ref !== name && has(spec.entities, ref)) {
            visit(ref);
          }
        }
      }
    }
    visiting.delete(name);
    visited.add(name);
    result.push(name);
  };

  for (const n of ordered) visit(n);
  return result;
}

function refTable(spec: SrvSpec, entityName: string): string {
  if (entityName === SRV_OPTION_ENTITY) return "_srv_options";
  return spec.entities[entityName]?.table ?? entityName.toLowerCase();
}

export function generateDDL(spec: SrvSpec, dialect: SqlDialect): string {
  const stmts: string[] = [];
  // Service metadata lands in a "--" line comment: a control character must not end the comment.
  const commentText = (s: string) => s.replace(/\p{Cc}/gu, " ");
  const { name, id, version } = spec.service;
  const svc = `${commentText(name)} (${commentText(id)} v${commentText(version)})`;
  const header =
    dialect === "postgres"
      ? `-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for ${svc}`
      : `-- AUTO-GENERATED srv/1 SQLite DDL for ${svc}`;
  stmts.push(header);

  if (dialect === "sqlite") {
    stmts.push("PRAGMA foreign_keys = ON;");
  }

  // System tables
  if (dialect === "postgres") {
    stmts.push(`CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  UNIQUE ("set_key", "key")
);`);

    stmts.push(`CREATE TABLE IF NOT EXISTS "_srv_idempotency" (
  "actor_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "idem_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "response_status" INTEGER,
  "response_body" TEXT,
  "invalidates_json" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);`);

    stmts.push(`CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "event_name" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "processed_at" TIMESTAMPTZ(3)
);`);
  } else {
    stmts.push(`CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  UNIQUE ("set_key", "key")
);`);

    stmts.push(`CREATE TABLE IF NOT EXISTS "_srv_idempotency" (
  "actor_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "idem_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "response_status" INTEGER,
  "response_body" TEXT,
  "invalidates_json" TEXT,
  "created_at" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);`);

    stmts.push(`CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "event_name" TEXT NOT NULL,
  "payload_json" TEXT NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TEXT NOT NULL,
  "processed_at" TEXT
);`);
  }

  stmts.push(`CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");`);

  // Application entity tables
  const created = new Set<string>();
  const deferredFks: string[] = [];
  for (const entityName of topoSortEntities(spec)) {
    const ent: EntityDef = spec.entities[entityName]!;
    const colLines: string[] = [];
    const fkLines: string[] = [];
    const checkLines: string[] = [];
    const indexStmts: string[] = [];

    const onDeleteByFk = new Map<string, string>();
    for (const rel of Object.values(ent.relations ?? {})) {
      if (rel.kind === "belongs_to" && rel.on_delete) {
        onDeleteByFk.set(rel.foreign_key, rel.on_delete);
      }
    }

    for (const [fname, fdef] of Object.entries(ent.fields)) {
      const parts: string[] = [quoteIdent(fname), sqlType(fdef, spec, dialect)];

      if (fdef.primary) {
        // SQLite accepts NULL in a non-integer primary key unless told otherwise.
        parts.push(dialect === "sqlite" ? "PRIMARY KEY NOT NULL" : "PRIMARY KEY");
        if (dialect === "postgres" && fdef.generated === "uuidv7") {
          parts.push("DEFAULT uuidv7()");
        }
      } else {
        if (!fdef.nullable) {
          parts.push("NOT NULL");
        }
        if (fdef.unique) {
          parts.push("UNIQUE");
        }
        if (fdef.default !== undefined) {
          parts.push(`DEFAULT ${formatDefault(fdef.default, dialect)}`);
        } else if (dialect === "postgres" && fdef.generated === "now") {
          parts.push("DEFAULT NOW()");
        }
      }

      const enumDef = own(spec.types, fdef.type);
      if (enumDef) {
        const vals = enumDef.values.map((v) => sqlLiteral(v, dialect)).join(", ");
        const exprSql = `${quoteIdent(fname)} IN (${vals})`;
        checkLines.push(
          fdef.nullable
            ? `  CHECK (${quoteIdent(fname)} IS NULL OR ${exprSql})`
            : `  CHECK (${exprSql})`,
        );
      } else if (entityName === "User" && fname === "role" && spec.auth.roles.length > 0) {
        const vals = spec.auth.roles.map((r) => sqlLiteral(r, dialect)).join(", ");
        checkLines.push(`  CHECK (${quoteIdent(fname)} IN (${vals}))`);
      }

      colLines.push(`  ${parts.join(" ")}`);

      if (fdef.references) {
        const targetTbl = refTable(spec, fdef.references.entity);
        const onDelete = onDeleteByFk.get(fname);
        const onDeleteSql = onDelete ? (ON_DELETE_SQL[onDelete] ?? "") : "";
        const refEntity = fdef.references.entity;
        const fkSql = `FOREIGN KEY (${quoteIdent(fname)}) REFERENCES ${quoteIdent(targetTbl)}(${quoteIdent(fdef.references.field)})${onDeleteSql}`;
        const pointsForward =
          dialect === "postgres" &&
          refEntity !== SRV_OPTION_ENTITY &&
          refEntity !== entityName &&
          !created.has(refEntity);
        if (!pointsForward) {
          fkLines.push(`  ${fkSql}`);
        } else {
          // PostgreSQL rejects a reference to a table that does not exist yet (FK cycle).
          const name = `fk_${ent.table}_${fname}`.slice(0, 63);
          const tbl = quoteIdent(ent.table);
          deferredFks.push(
            `DO $$ BEGIN\n  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = ${sqlLiteral(name, dialect)} AND conrelid = ${sqlLiteral(tbl, dialect)}::regclass) THEN\n    ALTER TABLE ${tbl} ADD CONSTRAINT ${quoteIdent(name)} ${fkSql};\n  END IF;\nEND $$;`,
          );
        }
      }
    }

    for (const [invName, invExpr] of Object.entries(ent.invariants ?? {})) {
      const exprSql = compileInvariantCheck(invExpr, dialect);
      checkLines.push(
        `  CONSTRAINT ${quoteIdent(`chk_${ent.table}_${invName}`)} CHECK (${exprSql})`,
      );
    }

    const body = [...colLines, ...checkLines, ...fkLines].join(",\n");
    stmts.push(`CREATE TABLE IF NOT EXISTS ${quoteIdent(ent.table)} (\n${body}\n);`);

    if (ent.indexes) {
      for (const idx of ent.indexes) {
        const prefix = idx.unique ? "uidx" : "idx";
        const idxName = `${prefix}_${ent.table}_${idx.fields.join("_")}`;
        const uniq = idx.unique ? "UNIQUE " : "";
        const cols = idx.fields.map(quoteIdent).join(", ");
        indexStmts.push(
          `CREATE ${uniq}INDEX IF NOT EXISTS ${quoteIdent(idxName)} ON ${quoteIdent(ent.table)} (${cols});`,
        );
      }
    }
    if (indexStmts.length > 0) {
      stmts.push(indexStmts.join("\n"));
    }
    created.add(entityName);
  }
  stmts.push(...deferredFks);

  return `${stmts.join("\n\n")}\n`;
}

/**
 * Lists "<table>.<column>" for every column in the spec the database lacks. The generated DDL only
 * creates missing tables; it never alters existing ones. Call this at startup and refuse to serve
 * when the list is not empty: the database needs a migration.
 */
export async function findSchemaDrift(db: DbExecutor, spec: SrvSpec): Promise<string[]> {
  const missing: string[] = [];
  for (const ent of Object.values(spec.entities)) {
    const rows =
      db.dialect === "postgres"
        ? await db.query<{ name: string }>(
            "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1",
            [ent.table],
          )
        : await db.query<{ name: string }>(`PRAGMA table_info(${quoteIdent(ent.table)})`);
    const actual = new Set(rows.map((r) => r.name));
    for (const fname of Object.keys(ent.fields)) {
      if (!actual.has(fname)) missing.push(`${ent.table}.${fname}`);
    }
  }
  return missing;
}
