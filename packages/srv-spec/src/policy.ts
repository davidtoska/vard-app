import type { ActorKind, ExprIR, PolicyBlock } from "@srv/format";

export type PolicyContext = "entity" | "view_access" | "view_scope" | "command";

export type AllowRule =
  | { readonly __rule: "public" }
  | { readonly __rule: "authenticated" }
  | { readonly __rule: "self" }
  | { readonly __rule: "owner"; readonly field: string }
  | { readonly __rule: "role"; readonly roles: string[] }
  | { readonly __rule: "actor_kind"; readonly kinds: ActorKind[] }
  | { readonly __rule: "any"; readonly rules: AllowRule[] }
  | { readonly __rule: "all"; readonly rules: AllowRule[] }
  | { readonly __rule: "where"; readonly expr: ExprIR };

export type ForbidRule =
  | { readonly __rule: "forbid_where"; readonly expr: ExprIR }
  | { readonly __rule: "forbid_role"; readonly roles: string[] }
  | { readonly __rule: "forbid_actor_kind"; readonly kinds: ActorKind[] }
  | { readonly __rule: "forbid_owner"; readonly field: string }
  | { readonly __rule: "forbid_self" }
  | { readonly __rule: "forbid_all"; readonly rules: PolicyRule[] }
  | { readonly __rule: "forbid_any"; readonly rules: PolicyRule[] };

export type PolicyRule = AllowRule | ForbidRule;

export interface PolicyInputObject {
  permit?: AllowRule | AllowRule[];
  forbid?: ForbidRule | ForbidRule[];
}

export type PolicyInput = PolicyRule | PolicyInputObject;

function isPolicyRule(val: PolicyInput): val is PolicyRule {
  return "__rule" in val;
}

/**
 * The 7 fixed access patterns for srv/1 authoring DSL.
 * All patterns desugar cleanly to closed ExprIR nodes in srv.json.
 */
export const allow = {
  public: (): AllowRule => ({ __rule: "public" }),
  authenticated: (): AllowRule => ({ __rule: "authenticated" }),
  self: (): AllowRule => ({ __rule: "self" }),
  owner: (field = "created_by_id"): AllowRule => ({ __rule: "owner", field }),
  role: (...roles: string[]): AllowRule => ({ __rule: "role", roles }),
  actorKind: (...kinds: ActorKind[]): AllowRule => ({ __rule: "actor_kind", kinds }),
  any: (...rules: AllowRule[]): AllowRule => ({ __rule: "any", rules }),
  all: (...rules: AllowRule[]): AllowRule => ({ __rule: "all", rules }),
  where: (exprNode: ExprIR): AllowRule => ({ __rule: "where", expr: exprNode }),
};

export const forbid = {
  where: (exprNode: ExprIR): ForbidRule => ({ __rule: "forbid_where", expr: exprNode }),
  role: (...roles: string[]): ForbidRule => ({ __rule: "forbid_role", roles }),
  actorKind: (...kinds: ActorKind[]): ForbidRule => ({ __rule: "forbid_actor_kind", kinds }),
  owner: (field = "created_by_id"): ForbidRule => ({ __rule: "forbid_owner", field }),
  self: (): ForbidRule => ({ __rule: "forbid_self" }),
  all: (...rules: PolicyRule[]): ForbidRule => ({ __rule: "forbid_all", rules }),
  any: (...rules: PolicyRule[]): ForbidRule => ({ __rule: "forbid_any", rules }),
};

function ruleToExpr(rule: PolicyRule, ctx: PolicyContext): ExprIR {
  const rowPrefix = ctx === "command" ? "target" : "row";

  switch (rule.__rule) {
    case "public":
      return { lit: true };
    case "authenticated":
      return { op: "neq", left: { var: "actor.id" }, right: { lit: null } };
    case "self":
    case "forbid_self":
      return {
        op: "eq",
        left: { var: `${rowPrefix}.id` },
        right: { var: "actor.id" },
      };
    case "owner":
    case "forbid_owner":
      return {
        op: "eq",
        left: { var: `${rowPrefix}.${rule.field}` },
        right: { var: "actor.id" },
      };
    case "role":
    case "forbid_role":
      if (rule.roles.length === 1) {
        return {
          op: "eq",
          left: { var: "actor.role" },
          right: { lit: rule.roles[0]! },
        };
      }
      return {
        op: "in",
        left: { var: "actor.role" },
        right: { lit: [...rule.roles] },
      };
    case "actor_kind":
    case "forbid_actor_kind":
      if (rule.kinds.length === 1) {
        return {
          op: "eq",
          left: { var: "actor.kind" },
          right: { lit: rule.kinds[0]! },
        };
      }
      return {
        op: "in",
        left: { var: "actor.kind" },
        right: { lit: [...rule.kinds] },
      };
    case "any":
    case "forbid_any":
      if (rule.rules.length === 0) return { lit: false };
      if (rule.rules.length === 1) return ruleToExpr(rule.rules[0]!, ctx);
      return { op: "or", args: rule.rules.map((r) => ruleToExpr(r, ctx)) };
    case "all":
    case "forbid_all":
      if (rule.rules.length === 0) return { lit: true };
      if (rule.rules.length === 1) return ruleToExpr(rule.rules[0]!, ctx);
      return { op: "and", args: rule.rules.map((r) => ruleToExpr(r, ctx)) };
    case "where":
    case "forbid_where":
      return rule.expr;
  }
}

function isForbidRule(rule: PolicyRule): boolean {
  return (
    rule.__rule === "forbid_where" ||
    rule.__rule === "forbid_role" ||
    rule.__rule === "forbid_actor_kind" ||
    rule.__rule === "forbid_owner" ||
    rule.__rule === "forbid_self" ||
    rule.__rule === "forbid_all" ||
    rule.__rule === "forbid_any"
  );
}

function assertNoNestedForbid(rule: PolicyRule): void {
  if (isForbidRule(rule)) {
    throw new Error(
      `forbid.* rule ("${rule.__rule}") cannot be used inside permit, allow.all(), or allow.any(). Place forbid rules under { permit: ..., forbid: ... } instead.`,
    );
  }
  if (rule.__rule === "all" || rule.__rule === "any") {
    for (const child of rule.rules) {
      assertNoNestedForbid(child);
    }
  }
}

export function desugarPolicy(input: PolicyInput | undefined, ctx: PolicyContext): PolicyBlock {
  if (!input) {
    return { permit: [], forbid: [] };
  }
  if (isPolicyRule(input)) {
    if (isForbidRule(input)) {
      return { permit: [], forbid: [ruleToExpr(input, ctx)] };
    }
    assertNoNestedForbid(input);
    return { permit: [ruleToExpr(input, ctx)], forbid: [] };
  }
  const permitList = input.permit
    ? Array.isArray(input.permit)
      ? input.permit
      : [input.permit]
    : [];
  const forbidList = input.forbid
    ? Array.isArray(input.forbid)
      ? input.forbid
      : [input.forbid]
    : [];
  for (const r of permitList) {
    assertNoNestedForbid(r);
  }
  return {
    permit: permitList.map((r) => ruleToExpr(r, ctx)),
    forbid: forbidList.map((r) => ruleToExpr(r, ctx)),
  };
}
