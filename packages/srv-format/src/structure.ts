import { readFileSync } from "node:fs";

/** The JSON Schema keywords srv-1.schema.json actually uses. */
interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  type?: string | string[];
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  items?: Schema;
  oneOf?: Schema[];
  enum?: unknown[];
  const?: unknown;
  pattern?: string;
  minLength?: number;
  minItems?: number;
  minProperties?: number;
  minimum?: number;
  maximum?: number;
}

export interface StructIssue {
  /** Fatal issues (wrong type, missing key) make the semantic pass impossible. */
  fatal: boolean;
  code: "STRUCT_WRONG_TYPE" | "STRUCT_MISSING_KEY" | "STRUCT_UNKNOWN_KEY" | "STRUCT_INVALID_VALUE";
  path: string;
  message: string;
  key?: string;
  candidates?: string[];
}

let cached: Schema | undefined;

/** Read on first use, not at import: servers load @srv/format without ever validating. */
export function loadSchema(): Schema {
  cached ??= JSON.parse(
    readFileSync(new URL("../srv-1.schema.json", import.meta.url), "utf8"),
  ) as Schema;
  return cached;
}

function kindOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return Number.isInteger(v) ? "integer" : typeof v;
}

/** ExprIR is a oneOf over seven shapes; pick one by its keys so messages point at the real problem. */
function exprDefName(v: Record<string, unknown>): string {
  if (Object.hasOwn(v, "lit")) return "ExprLit";
  if (Object.hasOwn(v, "var")) return "ExprVar";
  switch (v.op) {
    case "and":
    case "or":
      return "ExprLogic";
    case "not":
      return "ExprNot";
    case "is_null":
      return "ExprIsNull";
    case "exists":
      return "ExprExists";
    default:
      return "ExprCmp";
  }
}

function invalidValue(v: unknown, s: Schema): string | undefined {
  if (s.const !== undefined && v !== s.const) return `Expected ${JSON.stringify(s.const)}.`;
  if (s.enum && !s.enum.includes(v)) {
    return `Invalid value ${JSON.stringify(v)}. Allowed: ${s.enum.join(", ")}.`;
  }
  if (typeof v === "string") {
    if (s.minLength !== undefined && v.length < s.minLength) return "Must not be empty.";
    if (s.pattern !== undefined && !new RegExp(s.pattern).test(v)) {
      return `Value ${JSON.stringify(v)} does not match ${s.pattern}.`;
    }
  }
  if (typeof v === "number") {
    if (s.minimum !== undefined && v < s.minimum) return `Must be >= ${s.minimum} (got ${v}).`;
    if (s.maximum !== undefined && v > s.maximum) return `Must be <= ${s.maximum} (got ${v}).`;
  }
  if (Array.isArray(v) && s.minItems !== undefined && v.length < s.minItems) {
    return `Must have at least ${s.minItems} item(s).`;
  }
  if (kindOf(v) === "object" && s.minProperties !== undefined) {
    if (Object.keys(v as object).length < s.minProperties) return "Must not be empty.";
  }
  return undefined;
}

/** Checks a value against the frozen schema. Dependency-free; supports only the keywords above. */
export function checkStructure(
  v: unknown,
  s: Schema,
  path: string,
  root: Schema,
  out: StructIssue[],
): void {
  const k = kindOf(v);
  if (s.$ref) {
    const name = s.$ref.slice("#/$defs/".length);
    const resolved =
      name === "ExprIR" && k === "object" ? exprDefName(v as Record<string, unknown>) : name;
    const def = root.$defs?.[resolved];
    if (def) checkStructure(v, def, path, root, out);
    return;
  }
  if (s.oneOf) {
    const fits = s.oneOf.some((alt) => {
      const issues: StructIssue[] = [];
      checkStructure(v, alt, path, root, issues);
      return issues.length === 0;
    });
    if (!fits) {
      out.push({
        fatal: true,
        code: "STRUCT_WRONG_TYPE",
        path,
        message: "Value has none of the allowed shapes.",
      });
    }
    return;
  }
  const types = s.type === undefined ? [] : [s.type].flat();
  if (types.length > 0 && !types.some((t) => t === k || (t === "number" && k === "integer"))) {
    out.push({
      fatal: true,
      code: "STRUCT_WRONG_TYPE",
      path,
      message: `Expected ${types.join(" | ")}, got ${k}.`,
    });
    return;
  }
  const invalid = invalidValue(v, s);
  if (invalid) out.push({ fatal: false, code: "STRUCT_INVALID_VALUE", path, message: invalid });

  if (Array.isArray(v)) {
    if (s.items) {
      for (const [i, item] of v.entries()) {
        checkStructure(item, s.items, `${path}[${i}]`, root, out);
      }
    }
    return;
  }
  if (k !== "object") return;

  const obj = v as Record<string, unknown>;
  const props = s.properties ?? {};
  for (const key of s.required ?? []) {
    if (!Object.hasOwn(obj, key) || obj[key] === undefined) {
      out.push({
        fatal: true,
        code: "STRUCT_MISSING_KEY",
        path: `${path}.${key}`,
        message: `Missing required key "${key}".`,
      });
    }
  }
  for (const [key, child] of Object.entries(obj)) {
    // JSON has no undefined: such a key is absent in the serialized document.
    if (child === undefined) continue;
    const sub = Object.hasOwn(props, key)
      ? props[key]
      : typeof s.additionalProperties === "object"
        ? s.additionalProperties
        : undefined;
    if (sub) {
      checkStructure(child, sub, `${path}.${key}`, root, out);
    } else if (s.additionalProperties === false) {
      out.push({
        fatal: false,
        code: "STRUCT_UNKNOWN_KEY",
        path: `${path}.${key}`,
        message: `Unknown key "${key}".`,
        key,
        candidates: Object.keys(props),
      });
    }
  }
}
