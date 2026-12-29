import { canonicalExpr } from "./policy-diff.js";
import type { ContractChange, SrvSpec } from "./types.js";

// diffSpecs reports known kinds of change. This module walks the whole document and reports
// everything else, so an attribute can never change without showing up in the report.

/** A specific rule in diffSpecs reports every change at these paths. */
const CLASSIFIED: RegExp[] = [
  /^auth\.default_role$/,
  /^clients\.[^.]+\.actor_kind$/,
  /^choice_sets(\.|$)/,
  /^types\.[^.]+\.values$/,
  /^entities\.[^.]+$/,
  /^entities\.[^.]+\.table$/,
  /^entities\.[^.]+\.fields\.[^.]+$/,
  /^entities\.[^.]+\.fields\.[^.]+\.(type|renamed_from|deprecated|nullable|unique|references)(\.|$)/,
  /^entities\.[^.]+\.visibility\./,
  /^entities\.[^.]+\.relations\.[^.]+\.on_delete$/,
  /^entities\.[^.]+\.invariants(\.|$)/,
  /^views\.[^.]+$/,
  /^views\.[^.]+\.(from|clients|fields|include)(\.|$)/,
  /^views\.[^.]+\.params\.[^.]+$/,
  /^views\.[^.]+\.(access|row_scope)(\.|$)/,
  /^commands\.[^.]+$/,
  /^commands\.[^.]+\.(clients|idempotency|writes|uses_ports)$/,
  /^commands\.[^.]+\.(input|output)\.[^.]+$/,
  /^commands\.[^.]+\.access\./,
];

/** No bearing on access, stored data or the client contract. */
const BENIGN: RegExp[] = [/^service\./, /^clients\.[^.]+\.label$/, /^derived(\.|$)/];

/** Text for readers. Matched by position, since a field may itself be called "description". */
const TEXT =
  /^((types|entities|views|commands|events|ports)\.[^.]+|entities\.[^.]+\.fields\.[^.]+|views\.[^.]+\.params\.[^.]+|commands\.[^.]+\.(input|output)\.[^.]+|events\.[^.]+\.payload\.[^.]+|ports\.[^.]+\.methods\.[^.]+(\.(input|output)\.[^.]+)?)\.description$|^commands\.[^.]+\.handler_notes$/;

/** Worth listing, but not a security decision. The flag tells whether clients can break. */
const DETAIL: Array<[RegExp, boolean]> = [
  [/^auth\.roles$/, false],
  [/^clients\.[^.]+$/, false],
  [/^types(\.[^.]+)?$/, false],
  [/^(events|ports)(\.|$)/, true],
  [/^entities\.[^.]+\.(indexes|query_limits)(\.|$)/, false],
  [/^entities\.[^.]+\.relations(\.[^.]+)?$/, false],
  [/^entities\.[^.]+\.fields\.[^.]+\.(constraints|choice_set)(\.|$)/, false],
  [/^views\.[^.]+\.(sort_by|query_limits)(\.|$)/, false],
  [/^views\.[^.]+\.params$/, false],
  [/^views\.[^.]+\.params\.[^.]+\./, true],
  [/^commands\.[^.]+\.(input|output)\.[^.]+\./, true],
  [
    /^commands\.[^.]+\.(errors|reads|emits|idempotency_ttl_seconds|cache_domain_errors)(\.|$)/,
    false,
  ],
];

/** String lists where the order carries no meaning. */
const SET_LIKE =
  /(^auth\.roles|\.(clients|managed_by_roles|reads|writes|emits|uses_ports|fields|sort_by))$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function same(a: unknown, b: unknown, path: string): boolean {
  if (canonicalExpr(a) === canonicalExpr(b)) return true;
  return (
    SET_LIKE.test(path) &&
    Array.isArray(a) &&
    Array.isArray(b) &&
    canonicalExpr([...a].sort()) === canonicalExpr([...b].sort())
  );
}

function changedPaths(a: unknown, b: unknown, path: string, out: string[]): string[] {
  if (same(a, b, path)) return out;
  if (isObj(a) && isObj(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const av = Object.hasOwn(a, key) ? a[key] : undefined;
      const bv = Object.hasOwn(b, key) ? b[key] : undefined;
      changedPaths(av, bv, path ? `${path}.${key}` : key, out);
    }
  } else {
    out.push(path);
  }
  return out;
}

export function diffResidual(oldSpec: SrvSpec, newSpec: SrvSpec, out: ContractChange[]): void {
  for (const path of changedPaths(oldSpec, newSpec, "", [])) {
    if (CLASSIFIED.some((re) => re.test(path)) || BENIGN.some((re) => re.test(path))) continue;
    if (TEXT.test(path)) {
      out.push({ kind: "DETAIL_CHANGED", target: path, breaking: false });
      continue;
    }
    const detail = DETAIL.find(([re]) => re.test(path));
    if (detail) {
      out.push({ kind: "DETAIL_CHANGED", target: path, breaking: detail[1] });
    } else {
      out.push({
        kind: "UNCLASSIFIED_CHANGE",
        target: path,
        breaking: false,
        securityReviewRequired: true,
        note: `"${path}" changed and no specific rule covers it. Requires security review.`,
      });
    }
  }
}
