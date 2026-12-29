import type { ExprIR, LiteralValue } from "@srv/format";

export type Operand = ExprIR | LiteralValue;

const VAR_PATH_RE = /^((row|actor|input|target|loaded|param)\.[a-zA-Z0-9_.]+|request\.now)$/;

function isExprIR(val: unknown): val is ExprIR {
  return (
    typeof val === "object" &&
    val !== null &&
    !Array.isArray(val) &&
    ("lit" in val || "var" in val || "op" in val)
  );
}

function coerceOperand(val: Operand): ExprIR {
  if (isExprIR(val)) return val;
  if (typeof val === "string" && VAR_PATH_RE.test(val)) {
    return { var: val };
  }
  return { lit: val };
}

const RESERVED_ALIASES = ["row", "actor", "input", "target", "loaded", "param", "request"];

function assertAlias(alias: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(alias) || RESERVED_ALIASES.includes(alias)) {
    throw new Error(
      `Invalid exists() alias "${alias}". Use a snake_case name other than ${RESERVED_ALIASES.join(", ")}.`,
    );
  }
  return alias;
}

function makeAliasProxy(alias: string): Record<string, ExprIR> {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined;
        return { var: `${alias}.${prop}` } satisfies ExprIR;
      },
    },
  );
}

export type ExistsWhereArg = ExprIR | ((alias: Record<string, ExprIR>) => ExprIR);

export const expr = {
  lit: (value: LiteralValue): ExprIR => ({ lit: value }),
  var: (path: string): ExprIR => ({ var: path }),
  col: (alias: string, field: string): ExprIR => ({ var: `${alias}.${field}` }),
  /** The time of the request, in UTC. The same value everywhere in one request. */
  now: (): ExprIR => ({ var: "request.now" }),
  eq: (left: Operand, right: Operand): ExprIR => ({
    op: "eq",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  neq: (left: Operand, right: Operand): ExprIR => ({
    op: "neq",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  lt: (left: Operand, right: Operand): ExprIR => ({
    op: "lt",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  lte: (left: Operand, right: Operand): ExprIR => ({
    op: "lte",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  gt: (left: Operand, right: Operand): ExprIR => ({
    op: "gt",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  gte: (left: Operand, right: Operand): ExprIR => ({
    op: "gte",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  in: (left: Operand, right: Operand): ExprIR => ({
    op: "in",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  contains: (left: Operand, right: Operand): ExprIR => ({
    op: "contains",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  startsWith: (left: Operand, right: Operand): ExprIR => ({
    op: "starts_with",
    left: coerceOperand(left),
    right: coerceOperand(right),
  }),
  and: (...args: ExprIR[]): ExprIR => (args.length === 1 ? args[0]! : { op: "and", args }),
  or: (...args: ExprIR[]): ExprIR => (args.length === 1 ? args[0]! : { op: "or", args }),
  not: (arg: ExprIR): ExprIR => ({ op: "not", arg }),
  isNull: (arg: Operand): ExprIR => ({ op: "is_null", arg: coerceOperand(arg) }),
  exists: (relation: string, alias: string, where: ExistsWhereArg): ExprIR => ({
    op: "exists",
    relation,
    alias: assertAlias(alias),
    where: typeof where === "function" ? where(makeAliasProxy(alias)) : where,
  }),
  existsFrom: (root: string, relation: string, alias: string, where: ExistsWhereArg): ExprIR => ({
    op: "exists",
    root,
    relation,
    alias: assertAlias(alias),
    where: typeof where === "function" ? where(makeAliasProxy(alias)) : where,
  }),
};

export const e = expr;
