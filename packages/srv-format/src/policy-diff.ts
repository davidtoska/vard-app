import type { ContractChange, PolicyBlock } from "./types.js";

type Json = null | string | number | boolean | Json[] | { [key: string]: Json };
type Node = { [key: string]: Json };

const isNode = (v: Json | undefined): v is Node =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Order-independent form: sorted keys, flattened and/or, deduplicated arguments, sorted lists. */
function normalize(v: Json): Json {
  if (Array.isArray(v)) return v.map(normalize);
  if (!isNode(v)) return v;
  const out: Node = {};
  for (const key of Object.keys(v).sort()) out[key] = normalize(v[key]!);
  if ((out.op === "and" || out.op === "or") && Array.isArray(out.args)) {
    const flat = out.args.flatMap((a) =>
      isNode(a) && a.op === out.op && Array.isArray(a.args) ? a.args : [a],
    );
    const unique = [...new Map(flat.map((a) => [JSON.stringify(a), a])).entries()];
    unique.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (unique.length === 1) return unique[0]![1];
    out.args = unique.map(([, a]) => a);
  }
  if (out.op === "in" && isNode(out.right) && Array.isArray(out.right.lit)) {
    const values = [...new Set(out.right.lit.map((x) => JSON.stringify(x)))].sort();
    out.right = { lit: values.map((x) => JSON.parse(x) as Json) };
  }
  return out;
}

export function canonicalExpr(value: unknown): string {
  return value === undefined ? "undefined" : JSON.stringify(normalize(value as Json));
}

/** `var = "a"` and `var in ["a", "b"]` as a set of allowed values. */
function literalSet(e: Node): { left: Json; values: Json[] } | null {
  if ((e.op !== "eq" && e.op !== "in") || !isNode(e.left) || !isNode(e.right)) return null;
  if (e.left.var === undefined || e.right.lit === undefined) return null;
  const values = e.op === "eq" ? [e.right.lit] : e.right.lit;
  if (!Array.isArray(values) || values.includes(null)) return null;
  return { left: e.left.var, values };
}

/** Sufficient, not necessary: an unknown shape yields false, so the change goes to review. */
function implies(a: Node, b: Node): boolean {
  if (JSON.stringify(a) === JSON.stringify(b)) return true;
  if (b.lit === true || a.lit === false) return true;
  const args = (n: Node) => (Array.isArray(n.args) ? n.args.filter(isNode) : []);
  if (a.op === "or") return args(a).every((x) => implies(x, b));
  if (b.op === "and") return args(b).every((y) => implies(a, y));
  if (a.op === "and" && args(a).some((x) => implies(x, b))) return true;
  if (b.op === "or" && args(b).some((y) => implies(a, y))) return true;
  const sa = literalSet(a);
  const sb = literalSet(b);
  return Boolean(sa && sb && sa.left === sb.left && sa.values.every((v) => sb.values.includes(v)));
}

const normalizeAll = (exprs: readonly unknown[]): Node[] =>
  exprs.map((e) => normalize(e as Json)).filter(isNode);

const coveredBy = (exprs: Node[], by: Node[]): boolean =>
  exprs.every((e) => implies(e, { op: "or", args: by }));

const isPublic = (e: Node): boolean => e.lit === true;

export function diffPolicies(
  target: string,
  oldPol: PolicyBlock | undefined,
  newPol: PolicyBlock | undefined,
  contractChanges: ContractChange[],
): void {
  if (!oldPol && !newPol) return;
  // An absent block only occurs at the optional sites (view.row_scope and
  // entity.visibility.fields.<field>), where absent means "no restriction".
  if (!oldPol) {
    contractChanges.push({
      kind: "POLICY_TIGHTENED",
      target,
      breaking: false,
      note: "Restricting policy block was added. May block existing flows safely.",
    });
    return;
  }
  if (!newPol) {
    contractChanges.push({
      kind: "POLICY_WIDENED",
      target,
      breaking: false,
      securityReviewRequired: true,
      note: "Restricting policy block was removed; rows or fields it hid are now visible. Requires security review.",
    });
    return;
  }

  const oldPermit = normalizeAll(oldPol.permit);
  const newPermit = normalizeAll(newPol.permit);
  const oldForbid = normalizeAll(oldPol.forbid);
  const newForbid = normalizeAll(newPol.forbid);
  const notWider = coveredBy(newPermit, oldPermit) && coveredBy(oldForbid, newForbid);
  const notNarrower = coveredBy(oldPermit, newPermit) && coveredBy(newForbid, oldForbid);
  if (notWider && notNarrower) return;

  const detail = `Before: ${canonicalExpr(oldPol)} After: ${canonicalExpr(newPol)}`;
  if (notWider) {
    contractChanges.push({
      kind: "POLICY_TIGHTENED",
      target,
      breaking: false,
      note: `Policy is stricter. May block existing flows safely. ${detail}`,
    });
  } else if (newPermit.some(isPublic) && !oldPermit.some(isPublic)) {
    contractChanges.push({
      kind: "PUBLIC_ACCESS_ADDED",
      target,
      breaking: false,
      securityReviewRequired: true,
      note: `Policy now permits public (unauthenticated) access via allow.public(). Requires security review. ${detail}`,
    });
  } else {
    contractChanges.push({
      kind: "POLICY_WIDENED",
      target,
      breaking: false,
      securityReviewRequired: true,
      note: `Policy grants broader access, or cannot be proven stricter. Requires security review. ${detail}`,
    });
  }
}
