// Turns conditions and policies into SQL. See chapter 2 of the standard.
//
// Everything that is known before the query runs (the caller, the time, params and input) is
// worked out here, with three outcomes: true, false and null for unknown. Only what depends on
// stored rows becomes SQL, where NULL is the unknown. A filter whose param is missing therefore
// disappears from the query, and indexes can be used.
import { entityFields, entityRelations } from "vard-format";
import { q } from "./schema.ts";
import { compareValues, type Doc, type FieldDef } from "./util.ts";

export type Tri = boolean | null;
export type Out = { k: "const"; v: Tri } | { k: "sql"; sql: string };
const C = (v: Tri): Out => ({ k: "const", v });
const S = (sql: string): Out => ({ k: "sql", sql });
export const TRUE = C(true);

export interface Known {
  value: Record<string, any>;
  fields: Record<string, FieldDef>;
}
export interface Scope {
  known: Record<string, Known>;
  /** `row`, `target` and aliases: the SQL alias each one has in the query. */
  rows: Record<string, { alias: string; entity: string }>;
}
/** `raw` sees rows as they are stored. `read` sees them as the caller may read them. */
export type Mode = "raw" | "read";

/** Collects the values of one query. They are always sent apart from the SQL text. */
export class Binder {
  params: Record<string, any> = {};
  #values = 0;
  #aliases = 0;
  bind(value: unknown): string {
    const name = `p${++this.#values}`;
    this.params[name] = typeof value === "boolean" ? Number(value) : value;
    return `:${name}`;
  }
  alias(): string {
    return `r${++this.#aliases}`;
  }
}

export interface Ctx {
  doc: Doc;
  binder: Binder;
  /** `actor` and `request`. */
  base: Record<string, Known>;
}

const ACTOR_FIELDS = { id: { type: "uuid" }, role: { type: "string" }, kind: { type: "string" } };
const REQUEST_FIELDS = { now: { type: "timestamp" } };

export interface Caller {
  actor: { id: string | null; role: string | null; kind: string };
  client: string;
  now: string;
}

export function createCtx(doc: Doc, caller: Caller): Ctx {
  return {
    doc,
    binder: new Binder(),
    base: {
      actor: { value: caller.actor, fields: ACTOR_FIELDS },
      request: { value: { now: caller.now }, fields: REQUEST_FIELDS },
    },
  };
}

const and3 = (values: Tri[]): Tri =>
  values.includes(false) ? false : values.includes(null) ? null : true;
const or3 = (values: Tri[]): Tri =>
  values.includes(true) ? true : values.includes(null) ? null : false;
const not3 = (v: Tri): Tri => (v === null ? null : !v);

function compareKnown(op: string, type: string | undefined, a: any, b: any): boolean {
  if (op === "in") return (b as any[]).some((x) => compareValues(type, a, x) === 0);
  if (op === "contains") return a.toLowerCase().includes(b.toLowerCase());
  if (op === "starts_with") return a.toLowerCase().startsWith(b.toLowerCase());
  const c = compareValues(type, a, b);
  return { eq: c === 0, neq: c !== 0, lt: c < 0, lte: c <= 0, gt: c > 0, gte: c >= 0 }[op]!;
}

const SQL_OPS: Record<string, string> = {
  eq: "=",
  neq: "<>",
  lt: "<",
  lte: "<=",
  gt: ">",
  gte: ">=",
};

type Operand = { value: any; def?: FieldDef } | { sql: string; def?: FieldDef };

/** Whether the caller may read a field of the row behind `alias`. */
export function fieldReadable(c: Ctx, entity: string, alias: string, field: string): Out {
  const visibility = c.doc.entities[entity].visibility;
  if (field === "id" || (visibility.open ?? []).includes(field)) return TRUE;
  const policy = visibility.fields?.[field];
  if (!policy) return C(false);
  return policySql(c, policy, { known: c.base, rows: { row: { alias, entity } } });
}

/** The field as the caller sees it: NULL when it is not readable. `null` when it never is. */
export function readableColumn(
  c: Ctx,
  entity: string,
  alias: string,
  field: string,
): string | null {
  const column = `${alias}.${q(field)}`;
  const readable = fieldReadable(c, entity, alias, field);
  if (readable.k === "const") return readable.v ? column : null;
  return `CASE WHEN ${readable.sql} THEN ${column} END`;
}

function operand(c: Ctx, node: any, scope: Scope, mode: Mode): Operand {
  if (Object.hasOwn(node, "lit")) return { value: node.lit };
  const [root, name] = node.var.split(".") as [string, string];
  const known = scope.known[root];
  if (known) return { value: known.value[name] ?? null, def: known.fields[name] };
  const row = scope.rows[root];
  if (!row) throw new Error(`The condition uses ${node.var}, which is not available here.`);
  const def = entityFields(c.doc, row.entity)[name] as FieldDef;
  if (mode === "raw") return { sql: `${row.alias}.${q(name)}`, def };
  const column = readableColumn(c, row.entity, row.alias, name);
  return column === null ? { value: null, def } : { sql: column, def };
}

export function compile(c: Ctx, node: any, scope: Scope, mode: Mode): Out {
  if (Object.hasOwn(node, "lit")) return C(node.lit);
  switch (node.op) {
    case "and":
    case "or": {
      const isAnd = node.op === "and";
      const sqls: string[] = [];
      let unknown = false;
      for (const arg of node.args) {
        const part = compile(c, arg, scope, mode);
        if (part.k === "sql") sqls.push(part.sql);
        else if (part.v === null) unknown = true;
        else if (part.v !== isAnd) return C(!isAnd);
      }
      if (sqls.length === 0) return C(unknown ? null : isAnd);
      if (unknown) sqls.push("NULL");
      return S(`(${sqls.join(isAnd ? " AND " : " OR ")})`);
    }
    case "not": {
      const part = compile(c, node.arg, scope, mode);
      return part.k === "const" ? C(not3(part.v)) : S(`(NOT ${part.sql})`);
    }
    case "is_null": {
      const o = operand(c, node.arg, scope, mode);
      return "sql" in o ? S(`(${o.sql} IS NULL)`) : C(o.value === null);
    }
    case "exists":
      return exists(c, node, scope, mode);
    default:
      return comparison(c, node, scope, mode);
  }
}

function comparison(c: Ctx, node: any, scope: Scope, mode: Mode): Out {
  const left = operand(c, node.left, scope, mode);
  const right = operand(c, node.right, scope, mode);
  const type = (left.def ?? right.def)?.type;
  const leftKnown = !("sql" in left);
  const rightKnown = !("sql" in right);
  if ((leftKnown && left.value === null) || (rightKnown && right.value === null)) return C(null);
  if (leftKnown && rightKnown) return C(compareKnown(node.op, type, left.value, right.value));
  const bind = (v: unknown) => c.binder.bind(v);
  const l = leftKnown ? bind(left.value) : left.sql;
  if (node.op === "in") {
    if (!rightKnown) throw new Error("The right side of `in` must be a list.");
    const list = right.value as unknown[];
    if (list.length === 0) return S(`(CASE WHEN ${l} IS NULL THEN NULL ELSE 0 END)`);
    if (type === "decimal") {
      return S(`(${list.map((v) => `vard_dcmp(${l}, ${bind(v)}) = 0`).join(" OR ")})`);
    }
    return S(`(${l} IN (${list.map(bind).join(", ")}))`);
  }
  const r = rightKnown ? bind(right.value) : right.sql;
  if (node.op === "contains") return S(`vard_contains(${l}, ${r})`);
  if (node.op === "starts_with") return S(`vard_starts(${l}, ${r})`);
  if (type === "decimal") return S(`(vard_dcmp(${l}, ${r}) ${SQL_OPS[node.op]} 0)`);
  return S(`(${l} ${SQL_OPS[node.op]} ${r})`);
}

function exists(c: Ctx, node: any, scope: Scope, mode: Mode): Out {
  let from = scope.rows[node.root];
  if (!from) throw new Error(`exists starts at ${node.root}, which is not available here.`);
  const tables: string[] = [];
  const conditions: string[] = [];
  const column = (entity: string, alias: string, field: string) =>
    mode === "read" ? readableColumn(c, entity, alias, field) : `${alias}.${q(field)}`;
  for (const hop of node.relation.split(".")) {
    const relation = entityRelations(c.doc, from.entity)[hop] as any;
    const alias = c.binder.alias();
    const { target, foreign_key: key } = relation;
    tables.push(`${q(target)} AS ${alias}`);
    // The reference that leads to the row must be readable too, in a filter.
    const link =
      relation.kind === "one" ? column(from.entity, from.alias, key) : column(target, alias, key);
    if (link === null) return C(false);
    conditions.push(
      relation.kind === "one" ? `${alias}."id" = ${link}` : `${link} = ${from.alias}."id"`,
    );
    if (mode === "read") {
      const rows = { row: { alias, entity: target } };
      const visible = policySql(c, c.doc.entities[target].visibility.row, { known: c.base, rows });
      if (visible.k === "sql") conditions.push(visible.sql);
      else if (!visible.v) return C(false);
    }
    from = { alias, entity: target };
  }
  const inner = { known: scope.known, rows: { ...scope.rows, [node.alias]: from } };
  const where = compile(c, node.where, inner, mode);
  if (where.k === "sql") conditions.push(where.sql);
  else if (where.v !== true) return C(false);
  return S(`EXISTS (SELECT 1 FROM ${tables.join(", ")} WHERE ${conditions.join(" AND ")})`);
}

/** Yes when at least one permit is true and every forbid is false. Never unknown. */
export function policySql(c: Ctx, policy: any, scope: Scope): Out {
  const permits: string[] = [];
  let permitted = false;
  for (const condition of policy.permit) {
    const part = compile(c, condition, scope, "raw");
    if (part.k === "sql") permits.push(`${part.sql} IS TRUE`);
    else if (part.v === true) permitted = true;
  }
  if (!permitted && permits.length === 0) return C(false);
  const parts: string[] = permitted ? [] : [`(${permits.join(" OR ")})`];
  for (const condition of policy.forbid) {
    const part = compile(c, condition, scope, "raw");
    if (part.k === "sql") parts.push(`${part.sql} IS FALSE`);
    else if (part.v !== false) return C(false);
  }
  return parts.length === 0 ? TRUE : S(`(${parts.join(" AND ")})`);
}

export const outSql = (out: Out) => (out.k === "sql" ? out.sql : out.v ? "1" : "0");

const ALL: Tri[] = [true, false, null];

/** The outcomes a condition can have when only the caller and the time are known. */
function outcomes(c: Ctx, node: any): Tri[] {
  if (Object.hasOwn(node, "lit")) return [node.lit];
  if (node.op === "and" || node.op === "or") {
    const join = node.op === "and" ? and3 : or3;
    return (node.args as any[])
      .map((a) => outcomes(c, a))
      .reduce((x, y) => [...new Set(x.flatMap((a) => y.map((b) => join([a, b]))))]);
  }
  if (node.op === "not") return outcomes(c, node.arg).map(not3);
  if (node.op === "exists") return ALL;
  const sides = node.op === "is_null" ? [node.arg] : [node.left, node.right];
  const known = sides.every((s) => !s.var || ["actor", "request"].includes(s.var.split(".")[0]));
  if (!known) return ALL;
  const out = compile(c, node, { known: c.base, rows: {} }, "raw");
  return out.k === "const" ? [out.v] : ALL;
}

/** False when the policy says no to this caller whatever is stored. */
export function canEverAllow(c: Ctx, policy: any): boolean {
  return (
    policy.permit.some((p: any) => outcomes(c, p).includes(true)) &&
    policy.forbid.every((f: any) => outcomes(c, f).includes(false))
  );
}

/**
 * The invariants of an entity as columns that are 1 for a row that breaks one. Unknown does not
 * break it. The row has the alias `t0`.
 */
export function brokenRules(doc: Doc, entity: string, names?: string[]) {
  const c = createCtx(doc, { actor: { id: null, role: null, kind: "" }, client: "", now: "" });
  const scope = { known: {}, rows: { row: { alias: "t0", entity } } };
  const rules = Object.entries<any>(doc.entities[entity].invariants ?? {})
    .filter(([name]) => !names || names.includes(name))
    .map(([name, condition]) => {
      const out = compile(c, condition, scope, "raw");
      const sql = out.k === "sql" ? `(${out.sql} IS FALSE)` : out.v === false ? "1" : "0";
      return { name, sql };
    });
  return { rules, binder: c.binder };
}
