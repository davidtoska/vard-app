import {
  type EntityDef,
  type ExprIR,
  type PolicyBlock,
  type RelationDef,
  SRV_OPTION_ENTITY,
  type SrvSpec,
} from "@srv/format";
import { type ParamCollector, quoteIdent } from "./dialect.js";

export interface RuntimeActor {
  id: string | null;
  role: string;
  kind: "user" | "service" | "agent" | "anonymous";
}

export interface ExprCompileContext {
  spec: SrvSpec;
  baseEntity?: EntityDef;
  baseAlias?: string;
  actor: RuntimeActor;
  params?: Record<string, unknown>;
  input?: Record<string, unknown>;
  target?: { name: string; entity: EntityDef; row?: Record<string, unknown>; alias?: string };
  tableAliases?: Map<string, { sqlAlias: string; entityName: string }>;
  collector: ParamCollector;
  /** Counter shared across subqueries for deterministic unique hop aliases */
  hopCounter: { value: number };
}

function getRuntimeValue(
  root: string,
  field: string,
  ctx: ExprCompileContext,
): { found: true; value: unknown } | { found: false } {
  if (root === "actor") {
    if (field === "id") return { found: true, value: ctx.actor.id };
    if (field === "role") return { found: true, value: ctx.actor.role };
    if (field === "kind") return { found: true, value: ctx.actor.kind };
    return { found: true, value: null };
  }
  if (root === "param" && ctx.params) {
    return { found: true, value: ctx.params[field] ?? null };
  }
  if (root === "input" && ctx.input) {
    return { found: true, value: ctx.input[field] ?? null };
  }
  return { found: false };
}

function isNullLit(node: ExprIR): boolean {
  return "lit" in node && node.lit === null;
}

function isVarNode(node: ExprIR): node is { var: string } {
  return "var" in node;
}

function splitVar(varPath: string): [string, string] {
  const dot = varPath.indexOf(".");
  if (dot === -1) return [varPath, ""];
  return [varPath.slice(0, dot), varPath.slice(dot + 1)];
}

function getEntityTable(spec: SrvSpec, entityName: string): string {
  if (entityName === SRV_OPTION_ENTITY) return "_srv_options";
  const ent = spec.entities[entityName];
  if (!ent) throw new Error(`Unknown entity "${entityName}" during SQL compilation.`);
  return ent.table;
}

function compileOperand(node: ExprIR, ctx: ExprCompileContext): string {
  if ("lit" in node) {
    if (node.lit === null) return "NULL";
    return ctx.collector.add(node.lit);
  }
  if ("var" in node) {
    const [root, rest] = splitVar(node.var);
    const rt = getRuntimeValue(root, rest, ctx);
    if (rt.found) {
      return rt.value === null ? "NULL" : ctx.collector.add(rt.value);
    }
    if (root === "row") {
      if (!ctx.baseAlias) throw new Error(`Cannot compile row.${rest} without baseAlias.`);
      return `${quoteIdent(ctx.baseAlias)}.${quoteIdent(rest)}`;
    }
    if (root === "target" && ctx.target?.alias) {
      return `${quoteIdent(ctx.target.alias)}.${quoteIdent(rest)}`;
    }
    if (root === "loaded" && ctx.target?.alias) {
      const subDot = rest.indexOf(".");
      const field = subDot === -1 ? rest : rest.slice(subDot + 1);
      return `${quoteIdent(ctx.target.alias)}.${quoteIdent(field)}`;
    }
    const aliasInfo = ctx.tableAliases?.get(root);
    if (aliasInfo) {
      return `${quoteIdent(aliasInfo.sqlAlias)}.${quoteIdent(rest)}`;
    }
    throw new Error(`Unresolved variable "${node.var}" in SQL compiler.`);
  }
  return compileExpr(node, ctx);
}

function tryFoldNullCmp(
  op: "eq" | "neq",
  left: ExprIR,
  right: ExprIR,
  ctx: ExprCompileContext,
): string | null {
  const varNode =
    isNullLit(right) && isVarNode(left) ? left : isNullLit(left) && isVarNode(right) ? right : null;
  if (!varNode) return null;

  const [root, rest] = splitVar(varNode.var);
  const rt = getRuntimeValue(root, rest, ctx);
  if (rt.found) {
    const isNull = rt.value === null || rt.value === undefined;
    if (op === "eq") return isNull ? "(1 = 1)" : "(1 = 0)";
    return isNull ? "(1 = 0)" : "(1 = 1)";
  }
  const col = compileOperand(varNode, ctx);
  return op === "eq" ? `(${col} IS NULL)` : `(${col} IS NOT NULL)`;
}

export function escapeLikePattern(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function tryFoldRuntimeCmp(
  op: "eq" | "neq" | "in",
  left: ExprIR,
  right: ExprIR,
  ctx: ExprCompileContext,
): string | null {
  // A null operand is never folded: SQL then yields "unknown", which denies in permit and forbid.
  if (op === "eq" || op === "neq") {
    let varNode: { var: string } | null = null;
    let litVal: unknown;
    if (isVarNode(left) && "lit" in right) {
      varNode = left;
      litVal = right.lit;
    } else if (isVarNode(right) && "lit" in left) {
      varNode = right;
      litVal = left.lit;
    }
    if (!varNode) return null;
    const [root, rest] = splitVar(varNode.var);
    const rt = getRuntimeValue(root, rest, ctx);
    if (!rt.found || rt.value === null || rt.value === undefined) return null;
    if (op === "eq") return rt.value === litVal ? "(1 = 1)" : "(1 = 0)";
    return rt.value !== litVal ? "(1 = 1)" : "(1 = 0)";
  }
  if (op === "in" && isVarNode(left)) {
    const [root, rest] = splitVar(left.var);
    const rt = getRuntimeValue(root, rest, ctx);
    if (!rt.found || rt.value === null || rt.value === undefined) return null;
    if ("lit" in right && Array.isArray(right.lit)) {
      return right.lit.includes(rt.value as never) ? "(1 = 1)" : "(1 = 0)";
    }
    if (isVarNode(right)) {
      const [rr, rrest] = splitVar(right.var);
      const rrt = getRuntimeValue(rr, rrest, ctx);
      if (rrt.found && Array.isArray(rrt.value)) {
        return rrt.value.includes(rt.value) ? "(1 = 1)" : "(1 = 0)";
      }
    }
  }
  return null;
}

export function compileExpr(node: ExprIR, ctx: ExprCompileContext): string {
  if ("lit" in node) {
    return node.lit === true ? "(1 = 1)" : "(1 = 0)";
  }
  if ("var" in node) {
    const [root, rest] = splitVar(node.var);
    const rt = getRuntimeValue(root, rest, ctx);
    if (rt.found) {
      if (rt.value === null || rt.value === undefined) return "(NULL)";
      return rt.value === true ? "(1 = 1)" : "(1 = 0)";
    }
    return compileOperand(node, ctx);
  }
  switch (node.op) {
    case "and":
      if (node.args.length === 0) return "(1 = 1)";
      return `(${node.args.map((a) => compileExpr(a, ctx)).join(" AND ")})`;
    case "or":
      if (node.args.length === 0) return "(1 = 0)";
      return `(${node.args.map((a) => compileExpr(a, ctx)).join(" OR ")})`;
    case "not":
      return `(NOT ${compileExpr(node.arg, ctx)})`;
    case "is_null": {
      if (isVarNode(node.arg)) {
        const [root, rest] = splitVar(node.arg.var);
        const rt = getRuntimeValue(root, rest, ctx);
        if (rt.found) {
          return rt.value === null || rt.value === undefined ? "(1 = 1)" : "(1 = 0)";
        }
      }
      return `(${compileOperand(node.arg, ctx)} IS NULL)`;
    }
    case "eq": {
      const foldedNull = tryFoldNullCmp("eq", node.left, node.right, ctx);
      if (foldedNull) return foldedNull;
      const foldedRt = tryFoldRuntimeCmp("eq", node.left, node.right, ctx);
      if (foldedRt) return foldedRt;
      return `(${compileOperand(node.left, ctx)} = ${compileOperand(node.right, ctx)})`;
    }
    case "neq": {
      const foldedNull = tryFoldNullCmp("neq", node.left, node.right, ctx);
      if (foldedNull) return foldedNull;
      const foldedRt = tryFoldRuntimeCmp("neq", node.left, node.right, ctx);
      if (foldedRt) return foldedRt;
      return `(${compileOperand(node.left, ctx)} <> ${compileOperand(node.right, ctx)})`;
    }
    case "lt":
      return `(${compileOperand(node.left, ctx)} < ${compileOperand(node.right, ctx)})`;
    case "lte":
      return `(${compileOperand(node.left, ctx)} <= ${compileOperand(node.right, ctx)})`;
    case "gt":
      return `(${compileOperand(node.left, ctx)} > ${compileOperand(node.right, ctx)})`;
    case "gte":
      return `(${compileOperand(node.left, ctx)} >= ${compileOperand(node.right, ctx)})`;
    case "in": {
      const foldedRt = tryFoldRuntimeCmp("in", node.left, node.right, ctx);
      if (foldedRt) return foldedRt;
      if ("lit" in node.right && Array.isArray(node.right.lit)) {
        if (node.right.lit.length === 0) return "(1 = 0)";
        const leftSql = compileOperand(node.left, ctx);
        const placeholders = node.right.lit.map((v) => ctx.collector.add(v)).join(", ");
        return `(${leftSql} IN (${placeholders}))`;
      }
      if (isVarNode(node.right)) {
        const [rr, rrest] = splitVar(node.right.var);
        const rrt = getRuntimeValue(rr, rrest, ctx);
        if (rrt.found) {
          if (!Array.isArray(rrt.value) || rrt.value.length === 0) return "(1 = 0)";
          const leftSql = compileOperand(node.left, ctx);
          const placeholders = rrt.value.map((v) => ctx.collector.add(v)).join(", ");
          return `(${leftSql} IN (${placeholders}))`;
        }
      }
      const leftSql = compileOperand(node.left, ctx);
      return `(${leftSql} IN (${compileOperand(node.right, ctx)}))`;
    }
    case "contains":
    case "starts_with": {
      const leftSql = compileOperand(node.left, ctx);
      const pg = ctx.collector.dialect === "postgres";
      let needle: unknown;
      if ("lit" in node.right) {
        needle = node.right.lit;
      } else {
        const [rr, rrest] = isVarNode(node.right) ? splitVar(node.right.var) : ["", ""];
        const rrt = getRuntimeValue(rr, rrest, ctx);
        if (!rrt.found) {
          // The needle is another column: LIKE would treat its % and _ as wildcards.
          const l = pg ? `LOWER(${leftSql})` : `srv_lower(${leftSql})`;
          const right = compileOperand(node.right, ctx);
          const n = pg ? `LOWER(${right})` : `srv_lower(${right})`;
          if (node.op === "contains")
            return pg ? `(STRPOS(${l}, ${n}) > 0)` : `(INSTR(${l}, ${n}) > 0)`;
          return pg ? `STARTS_WITH(${l}, ${n})` : `(INSTR(${l}, ${n}) = 1)`;
        }
        needle = rrt.value;
      }
      // An absent needle is unknown, not "matches everything".
      if (needle === null || needle === undefined) return "(NULL)";
      const escaped = escapeLikePattern(String(needle));
      const ph = ctx.collector.add(node.op === "contains" ? `%${escaped}%` : `${escaped}%`);
      return pg
        ? `(${leftSql} ILIKE ${ph} ESCAPE '\\')`
        : `(srv_lower(${leftSql}) LIKE srv_lower(${ph}) ESCAPE '\\')`;
    }
    case "exists": {
      let curEntity: EntityDef | undefined;
      let curAlias: string;
      if (node.root === "target" || (ctx.target && node.root === `loaded.${ctx.target.name}`)) {
        curEntity = ctx.target?.entity;
        curAlias = ctx.target?.alias ?? "_tgt";
      } else if (node.root && ctx.tableAliases?.has(node.root)) {
        const aliasInfo = ctx.tableAliases.get(node.root)!;
        curEntity = ctx.spec.entities[aliasInfo.entityName];
        curAlias = aliasInfo.sqlAlias;
      } else {
        curEntity = ctx.baseEntity ?? ctx.target?.entity;
        curAlias = ctx.baseAlias ?? ctx.target?.alias ?? "_t";
      }
      if (!curEntity) throw new Error("exists expression requires an entity in context.");

      const hops = node.relation.split(".");
      let fromClause = "";
      const joins: string[] = [];
      let linkWhere = "";
      let prevAlias = curAlias;
      let lastEntityName = "";

      for (let i = 0; i < hops.length; i++) {
        const hopName = hops[i]!;
        const rel: RelationDef | undefined = curEntity?.relations?.[hopName];
        if (!rel) throw new Error(`Unknown relation hop "${hopName}" in "${node.relation}".`);
        // Generated aliases cannot clash with author-chosen ones or with "_t" and "_tgt".
        const hopAlias = `_h${++ctx.hopCounter.value}`;
        const targetTable = getEntityTable(ctx.spec, rel.target);
        lastEntityName = rel.target;

        const onCond =
          rel.kind === "belongs_to"
            ? `${quoteIdent(hopAlias)}."id" = ${quoteIdent(prevAlias)}.${quoteIdent(rel.foreign_key)}`
            : `${quoteIdent(hopAlias)}.${quoteIdent(rel.foreign_key)} = ${quoteIdent(prevAlias)}."id"`;

        if (i === 0) {
          fromClause = `${quoteIdent(targetTable)} ${quoteIdent(hopAlias)}`;
          linkWhere = onCond;
        } else {
          joins.push(`JOIN ${quoteIdent(targetTable)} ${quoteIdent(hopAlias)} ON ${onCond}`);
        }

        prevAlias = hopAlias;
        curEntity = rel.target === SRV_OPTION_ENTITY ? undefined : ctx.spec.entities[rel.target];
      }

      const childAliases = new Map(ctx.tableAliases ?? []);
      childAliases.set(node.alias, { sqlAlias: prevAlias, entityName: lastEntityName });
      const whereSql = compileExpr(node.where, { ...ctx, tableAliases: childAliases });
      const joinSql = joins.length > 0 ? ` ${joins.join(" ")}` : "";
      return `EXISTS (SELECT 1 FROM ${fromClause}${joinSql} WHERE ${linkWhere} AND ${whereSql})`;
    }
  }
}

/**
 * Compiles a PolicyBlock using strict Cedar semantics:
 *   allowed <=> (OR permit) AND NOT (OR forbid)
 * Empty permit always compiles to (1 = 0) (default-deny).
 */
export function compilePolicy(policy: PolicyBlock, ctx: ExprCompileContext): string {
  if (policy.permit.length === 0) {
    return "(1 = 0)";
  }
  const permitSql =
    policy.permit.length === 1
      ? compileExpr(policy.permit[0]!, ctx)
      : `(${policy.permit.map((p) => compileExpr(p, ctx)).join(" OR ")})`;

  if (policy.forbid.length === 0) {
    return permitSql;
  }
  const forbidSql =
    policy.forbid.length === 1
      ? compileExpr(policy.forbid[0]!, ctx)
      : `(${policy.forbid.map((f) => compileExpr(f, ctx)).join(" OR ")})`;

  return `(${permitSql} AND NOT ${forbidSql})`;
}

export function policyHasExists(policy: PolicyBlock): boolean {
  const has = (node: ExprIR): boolean => {
    if ("lit" in node || "var" in node) return false;
    switch (node.op) {
      case "exists":
        return true;
      case "and":
      case "or":
        return node.args.some(has);
      case "not":
      case "is_null":
        return has(node.arg);
      default:
        return has(node.left) || has(node.right);
    }
  };
  return policy.permit.some(has) || policy.forbid.some(has);
}

export interface InMemoryPolicyContext {
  actor: RuntimeActor;
  row?: Record<string, unknown>;
  param?: Record<string, unknown>;
  input?: Record<string, unknown>;
  target?: { name: string; row: Record<string, unknown> };
}

function evalOperand(node: ExprIR, ctx: InMemoryPolicyContext): unknown {
  if ("lit" in node) return node.lit;
  if ("var" in node) {
    const [root, rest] = splitVar(node.var);
    if (root === "actor") {
      if (rest === "id") return ctx.actor.id;
      if (rest === "role") return ctx.actor.role;
      if (rest === "kind") return ctx.actor.kind;
      return null;
    }
    if (root === "row") return ctx.row?.[rest] ?? null;
    if (root === "param") return ctx.param?.[rest] ?? null;
    if (root === "input") return ctx.input?.[rest] ?? null;
    if (root === "target") return ctx.target?.row[rest] ?? null;
    if (root === "loaded" && ctx.target) {
      const subDot = rest.indexOf(".");
      const field = subDot === -1 ? rest : rest.slice(subDot + 1);
      return ctx.target.row[field] ?? null;
    }
    return null;
  }
  return evalExpr(node, ctx);
}

const isNil = (v: unknown): v is null | undefined => v === null || v === undefined;

/**
 * Three-valued like SQL: null means "unknown" (a comparison with a missing value). It must agree with
 * compileExpr, since a policy may be evaluated by either.
 */
function evalExpr(node: ExprIR, ctx: InMemoryPolicyContext): boolean | null {
  if ("lit" in node) return node.lit === true;
  if ("var" in node) {
    const v = evalOperand(node, ctx);
    return isNil(v) ? null : v === true || v === 1;
  }
  switch (node.op) {
    case "and": {
      const vals = node.args.map((a) => evalExpr(a, ctx));
      return vals.includes(false) ? false : vals.includes(null) ? null : true;
    }
    case "or": {
      const vals = node.args.map((a) => evalExpr(a, ctx));
      return vals.includes(true) ? true : vals.includes(null) ? null : false;
    }
    case "not": {
      const v = evalExpr(node.arg, ctx);
      return v === null ? null : !v;
    }
    case "is_null":
      return isNil(evalOperand(node.arg, ctx));
    case "exists":
      throw new Error("exists expressions must be evaluated via SQL compiler.");
  }

  const { op, left, right } = node;
  if ((op === "eq" || op === "neq") && (isNullLit(left) || isNullLit(right))) {
    return isNil(evalOperand(isNullLit(left) ? right : left, ctx)) === (op === "eq");
  }
  const lv = evalOperand(left, ctx);
  const rv = evalOperand(right, ctx);
  if (op === "in") {
    if (!Array.isArray(rv) || rv.length === 0) return false;
    if (isNil(lv)) return null;
    return rv.includes(lv);
  }
  if (isNil(lv) || isNil(rv)) return null;
  switch (op) {
    case "eq":
      return lv === rv;
    case "neq":
      return lv !== rv;
    case "lt":
      return (lv as number | string) < (rv as number | string);
    case "lte":
      return (lv as number | string) <= (rv as number | string);
    case "gt":
      return (lv as number | string) > (rv as number | string);
    case "gte":
      return (lv as number | string) >= (rv as number | string);
    case "contains":
      return String(lv).toLowerCase().includes(String(rv).toLowerCase());
    case "starts_with":
      return String(lv).toLowerCase().startsWith(String(rv).toLowerCase());
  }
}

/** Allowed only when a permit is certainly true and every forbid is certainly false. */
export function evaluatePolicyInMemory(policy: PolicyBlock, ctx: InMemoryPolicyContext): boolean {
  if (policy.permit.length === 0) return false;
  if (!policy.permit.some((p) => evalExpr(p, ctx) === true)) return false;
  return policy.forbid.every((f) => evalExpr(f, ctx) === false);
}
