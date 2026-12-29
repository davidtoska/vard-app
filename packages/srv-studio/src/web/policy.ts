// Shows access rules as text, and edits the common ones without writing expressions.
import type { ExprIR, PolicyBlock, SrvSpec } from "@srv/format";
import { type Child, h } from "./dom.js";

const OPS: Record<string, string> = {
  eq: "=",
  neq: "≠",
  lt: "<",
  lte: "≤",
  gt: ">",
  gte: "≥",
  in: "i",
  contains: "inneholder",
  starts_with: "starter med",
};

export function exprText(e: ExprIR): string {
  if ("lit" in e) return JSON.stringify(e.lit);
  if ("var" in e) return e.var;
  switch (e.op) {
    case "and":
    case "or":
      return e.args
        .map((a) =>
          "op" in a && (a.op === "and" || a.op === "or") ? `(${exprText(a)})` : exprText(a),
        )
        .join(e.op === "and" ? " og " : " eller ");
    case "not":
      return `ikke (${exprText(e.arg)})`;
    case "is_null":
      return `${exprText(e.arg)} er tom`;
    case "exists":
      return `finnes ${e.root ? `${e.root}.` : ""}${e.relation} ${e.alias} der ${exprText(e.where)}`;
    default:
      return `${exprText(e.left)} ${OPS[e.op]} ${exprText(e.right)}`;
  }
}

export function policyText(p: PolicyBlock): string {
  const permit =
    p.permit.length === 0
      ? "Ingen har tilgang"
      : `Tillatt når ${p.permit.map(exprText).join(" eller ")}`;
  return p.forbid.length === 0
    ? permit
    : `${permit}. Aldri når ${p.forbid.map(exprText).join(" eller ")}`;
}

type Simple = {
  public: boolean;
  authenticated: boolean;
  self: boolean;
  owner: string | null;
  roles: string[];
};

const isVar = (e: ExprIR, name: string): boolean => "var" in e && e.var === name;

/** The rule as checkboxes, or null when it says something they cannot express. */
function toSimple(p: PolicyBlock, row: "row" | "target"): Simple | null {
  if (p.forbid.length > 0 || p.permit.length > 1) return null;
  const out: Simple = { public: false, authenticated: false, self: false, owner: null, roles: [] };
  const [root] = p.permit;
  if (!root) return out;
  const parts = "op" in root && root.op === "or" ? root.args : [root];
  for (const e of parts) {
    if ("lit" in e && e.lit === true) out.public = true;
    else if (!("op" in e) || !("left" in e)) return null;
    else if (
      e.op === "neq" &&
      isVar(e.left, "actor.id") &&
      "lit" in e.right &&
      e.right.lit === null
    )
      out.authenticated = true;
    else if (e.op === "eq" && isVar(e.left, `${row}.id`) && isVar(e.right, "actor.id"))
      out.self = true;
    else if (e.op === "eq" && "var" in e.left && isVar(e.right, "actor.id") && out.owner === null) {
      const field = new RegExp(`^${row}\\.(\\w+)$`).exec(e.left.var)?.[1];
      if (!field) return null;
      out.owner = field;
    } else if ((e.op === "eq" || e.op === "in") && isVar(e.left, "actor.role") && "lit" in e.right)
      out.roles.push(...[e.right.lit].flat().map(String));
    else return null;
  }
  return out;
}

/** The same expressions as allow.* in @srv/spec gives, so the draft can be compared with it. */
function fromSimple(s: Simple, row: "row" | "target"): PolicyBlock {
  const parts: ExprIR[] = [];
  if (s.public) parts.push({ lit: true });
  if (s.authenticated) parts.push({ op: "neq", left: { var: "actor.id" }, right: { lit: null } });
  if (s.self) parts.push({ op: "eq", left: { var: `${row}.id` }, right: { var: "actor.id" } });
  if (s.owner)
    parts.push({ op: "eq", left: { var: `${row}.${s.owner}` }, right: { var: "actor.id" } });
  if (s.roles.length === 1)
    parts.push({ op: "eq", left: { var: "actor.role" }, right: { lit: s.roles[0]! } });
  if (s.roles.length > 1)
    parts.push({ op: "in", left: { var: "actor.role" }, right: { lit: s.roles } });
  if (parts.length === 0) return { permit: [], forbid: [] };
  return { permit: [parts.length === 1 ? parts[0]! : { op: "or", args: parts }], forbid: [] };
}

export interface PolicyEditorOptions {
  label: string;
  value: PolicyBlock;
  spec: SrvSpec;
  /** Commands compare with the target row, everything else with the row itself. */
  row: "row" | "target" | null;
  onchange: (next: PolicyBlock) => void;
}

export function policyEditor(o: PolicyEditorOptions): HTMLElement {
  const row = o.row ?? "row";
  const simple = toSimple(o.value, row);
  const box = (label: string, checked: boolean, set: (s: Simple, on: boolean) => void): Child =>
    h(
      "label",
      { class: "check" },
      h("input", {
        type: "checkbox",
        checked,
        onchange: (e: Event) => {
          set(simple!, (e.target as HTMLInputElement).checked);
          o.onchange(fromSimple(simple!, row));
        },
      }),
      label,
    );
  const json = h("textarea", {
    rows: 8,
    spellcheck: false,
    value: JSON.stringify(o.value, null, 2),
    onchange: () => {
      try {
        json.setCustomValidity("");
        o.onchange(JSON.parse(json.value) as PolicyBlock);
      } catch (err) {
        json.setCustomValidity(`Ugyldig JSON: ${(err as Error).message}`);
        json.reportValidity();
      }
    },
  });
  return h(
    "fieldset",
    { class: "policy" },
    h("legend", {}, o.label),
    h("p", { class: "rule" }, policyText(o.value)),
    simple &&
      h(
        "div",
        { class: "checks" },
        box("Alle", simple.public, (s, on) => (s.public = on)),
        box("Innloggede", simple.authenticated, (s, on) => (s.authenticated = on)),
        simple.self && box("Seg selv", true, (s, on) => (s.self = on)),
        o.row !== null &&
          box(
            `Eieren (${simple.owner ?? "created_by_id"})`,
            simple.owner !== null,
            (s, on) => (s.owner = on ? "created_by_id" : null),
          ),
        o.spec.auth.roles.map((r) =>
          box(r, simple.roles.includes(r), (s, on) => {
            s.roles = on ? [...s.roles, r] : s.roles.filter((x) => x !== r);
          }),
        ),
      ),
    h(
      "details",
      {},
      h("summary", {}, simple ? "Rediger som JSON" : "Sammensatt regel, rediger som JSON"),
      json,
    ),
  );
}
