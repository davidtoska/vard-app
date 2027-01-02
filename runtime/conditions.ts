// Turns conditions and policies into SQL. See chapter 2 of the standard.
//
// Everything that is known before the query runs (the caller, the time, params and input) is
// worked out here, with three outcomes: true, false and null for unknown. Only what depends on
// stored rows becomes SQL, where NULL is the unknown. A filter whose param is missing therefore
// disappears from the query, and indexes can be used.
import { entityFields, entityRelations } from "vard-format";
import { amongSql, q } from "./schema.ts";
import {
  compareValues,
  type Doc,
  errorStatus,
  type FieldDef,
  isObject,
  lowerCase,
  own,
  todayOf,
} from "./util.ts";

export type Tri = boolean | null;
export type Out = { k: "const"; v: Tri } | { k: "sql"; sql: string };
const C = (v: Tri): Out => ({ k: "const", v });
const S = (sql: string): Out => ({ k: "sql", sql });
export const TRUE = C(true);

export interface Known {
  value: Record<string, any>;
  fields: Record<string, FieldDef>;
  /** The inputs that were not sent. They are not known, which is something else than `null`. */
  unsent?: Set<string>;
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
const REQUEST_FIELDS = { now: { type: "timestamp" }, today: { type: "date" } };

export interface Caller {
  actor: { id: string | null; role: string | null; kind: string };
  client: string;
  now: string;
  /** The application itself, in a command that no client can call: no rule of access is asked. */
  system?: true;
}

export function createCtx(doc: Doc, caller: Caller): Ctx {
  return {
    doc,
    binder: new Binder(),
    base: {
      actor: { value: caller.actor, fields: ACTOR_FIELDS },
      // The day is worked out by the operand that asks, since it can be some days from today.
      request: { value: { now: caller.now }, fields: REQUEST_FIELDS },
    },
  };
}

const not3 = (v: Tri): Tri => (v === null ? null : !v);

function compareKnown(op: string, type: string | undefined, a: any, b: any): boolean {
  if (op === "in") return (b as any[]).some((x) => compareValues(type, a, x) === 0);
  if (op === "contains") return lowerCase(a).includes(lowerCase(b));
  if (op === "starts_with") return lowerCase(a).startsWith(lowerCase(b));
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
  const policy = own<any>(visibility.fields, field);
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
  const known = own(scope.known, root);
  if (node.var === "request.today" && known) {
    const day = todayOf(c.doc, known.value.now, node.days);
    return { value: day, def: REQUEST_FIELDS.today };
  }
  if (known) return { value: own(known.value, name) ?? null, def: own(known.fields, name) };
  const row = own(scope.rows, root);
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
    if (!rightKnown) {
      // A stored list. `in` is unknown when either side is null, also when the list is empty.
      const list = right.sql;
      const found = {
        decimal: `EXISTS (SELECT 1 FROM json_each(${list}) AS je WHERE vard_dcmp(je.value, ${l}) = 0)`,
        // SQLite may read the last digit of a float in another way than it was written.
        float: `vard_has(${list}, ${l})`,
      }[type ?? ""];
      const has = found ?? `EXISTS (SELECT 1 FROM json_each(${list}) AS je WHERE je.value = ${l})`;
      return S(`(CASE WHEN ${l} IS NULL OR ${list} IS NULL THEN NULL ELSE ${has} END)`);
    }
    const list = right.value as unknown[];
    if (list.length === 0) return S(`(CASE WHEN ${l} IS NULL THEN NULL ELSE 0 END)`);
    return S(`(${amongSql(type, l, list, bind)})`);
  }
  const r = rightKnown ? bind(right.value) : right.sql;
  if (node.op === "contains") return S(`vard_contains(${l}, ${r})`);
  if (node.op === "starts_with") return S(`vard_starts(${l}, ${r})`);
  if (type === "decimal") return S(`(vard_dcmp(${l}, ${r}) ${SQL_OPS[node.op]} 0)`);
  return S(`(${l} ${SQL_OPS[node.op]} ${r})`);
}

function exists(c: Ctx, node: any, scope: Scope, mode: Mode): Out {
  let from = own(scope.rows, node.root);
  if (!from) throw new Error(`exists starts at ${node.root}, which is not available here.`);
  const tables: string[] = [];
  const conditions: string[] = [];
  const readable = (entity: string, alias: string, field: string) =>
    mode === "read" ? fieldReadable(c, entity, alias, field) : TRUE;
  for (const hop of node.relation.split(".")) {
    const relation = entityRelations(c.doc, from.entity)[hop] as any;
    const alias = c.binder.alias();
    const { target, foreign_key: key } = relation;
    tables.push(`${q(target)} AS ${alias}`);
    const one = relation.kind === "one";
    conditions.push(
      one ? `${alias}."id" = ${from.alias}.${q(key)}` : `${alias}.${q(key)} = ${from.alias}."id"`,
    );
    // The reference that leads to the row must be readable too, in a filter. It is a condition of
    // its own, so that the one above can use an index.
    const seen = one ? readable(from.entity, from.alias, key) : readable(target, alias, key);
    if (seen.k === "sql") conditions.push(seen.sql);
    else if (!seen.v) return C(false);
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

// --- What can still be yes -----------------------------------------------------------------------

/** Whether a condition can be true, and whether it can be false, with what is known. */
interface Can {
  true: Out;
  false: Out;
}

const allOf = (parts: Out[]): Out => {
  if (parts.some((p) => p.k === "const" && !p.v)) return C(false);
  const sqls = parts.flatMap((p) => (p.k === "sql" ? [p.sql] : []));
  return sqls.length ? S(`(${sqls.join(" AND ")})`) : TRUE;
};
const anyOf = (parts: Out[]): Out => {
  if (parts.some((p) => p.k === "const" && p.v)) return TRUE;
  const sqls = parts.flatMap((p) => (p.k === "sql" ? [p.sql] : []));
  return sqls.length ? S(`(${sqls.join(" OR ")})`) : C(false);
};

/** Whether a comparison, a null check or an `exists` reads something that is not in the scope. */
function readsUnknown(node: any, scope: Scope, bound: string[] = []): boolean {
  const there = (root: string) =>
    bound.includes(root) || Object.hasOwn(scope.known, root) || Object.hasOwn(scope.rows, root);
  if (Object.hasOwn(node, "lit")) return false;
  if (node.var) {
    const [root, name] = node.var.split(".") as [string, string];
    return !there(root) || (!bound.includes(root) && !!own(scope.known, root)?.unsent?.has(name));
  }
  if (node.args) return node.args.some((a: any) => readsUnknown(a, scope, bound));
  if (node.arg) return readsUnknown(node.arg, scope, bound);
  if (node.op === "exists") {
    return !there(node.root) || readsUnknown(node.where, scope, [...bound, node.alias]);
  }
  return readsUnknown(node.left, scope, bound) || readsUnknown(node.right, scope, bound);
}

/**
 * The two questions of "What can still be yes". What reads something that is not known can have
 * any outcome, and each such part is on its own: the answer is never worked out from two of them.
 */
function can(c: Ctx, node: any, scope: Scope): Can {
  if (node.op === "and" || node.op === "or") {
    const parts = (node.args as any[]).map((arg) => can(c, arg, scope));
    const [every, some] = node.op === "and" ? [allOf, anyOf] : [anyOf, allOf];
    return { true: every(parts.map((p) => p.true)), false: some(parts.map((p) => p.false)) };
  }
  if (node.op === "not") {
    const part = can(c, node.arg, scope);
    return { true: part.false, false: part.true };
  }
  if (readsUnknown(node, scope)) return { true: TRUE, false: TRUE };
  const out = compile(c, node, scope, "raw");
  if (out.k === "const") return { true: C(out.v === true), false: C(out.v === false) };
  return { true: S(`(${out.sql} IS TRUE)`), false: S(`(${out.sql} IS FALSE)`) };
}

/** Whether a policy can say yes. */
const policyCan = (c: Ctx, policy: any, scope: Scope): Out =>
  allOf([
    anyOf((policy.permit as any[]).map((p) => can(c, p, scope).true)),
    ...(policy.forbid as any[]).map((f) => can(c, f, scope).false),
  ]);

/** The errors of a command that have a condition, in the order they are looked at. */
export const conditionalErrors = (command: any): { code: string; status: number; when: any }[] =>
  Object.entries<any>(command.errors ?? {})
    .filter(([, error]) => isObject(error))
    .map(([code, error]) => ({ code, status: errorStatus(error)!, when: error.when }))
    // A code has only letters and digits, so this is the order of their code points.
    .sort((a, b) => (a.code < b.code ? -1 : 1));

/** Whether a command can be run: its access can say yes, and no error must stop it. */
export const commandCan = (c: Ctx, command: any, scope: Scope): Out =>
  allOf([
    policyCan(c, command.access, scope),
    ...conditionalErrors(command).map(({ when }) => can(c, when, scope).false),
  ]);

/** False when the policy says no to this caller whatever is stored. */
export const canEverAllow = (c: Ctx, policy: any): boolean =>
  isYes(policyCan(c, policy, { known: c.base, rows: {} }));

/** False when a condition is not true for this caller whatever is stored and sent. */
export const canEverBeTrue = (c: Ctx, condition: any): boolean =>
  isYes(can(c, condition, { known: c.base, rows: {} }).true);

/** False when this caller can never run the command, whatever is stored and sent. */
export const canEverRun = (c: Ctx, command: any): boolean =>
  isYes(commandCan(c, command, { known: c.base, rows: {} }));

/** An answer that was worked out without the database. */
const isYes = (out: Out): boolean => {
  if (out.k === "sql") throw new Error("This can only be answered with the database.");
  return out.v === true;
};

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
