import type { ChangeLine, ChangeSection, ObjectChange } from "../types.js";
import { type Child, code, h } from "./dom.js";
import { policyText } from "./policy.js";
import { CHANGE_STATUS, SECTIONS } from "./texts.js";

const needsReview = (c: ChangeLine): boolean => c.security || c.destructive;

/** diffSpecs writes the two versions of a rule as JSON at the end of the note. */
function note(text: string): Child {
  const rule = /^(.*?)\s*Before: (.*) After: (.*)$/s.exec(text);
  try {
    if (!rule) return h("p", {}, text);
    const [before, after] = [rule[2]!, rule[3]!].map((r) => policyText(JSON.parse(r)));
    return [
      h("p", {}, rule[1]),
      h("pre", { class: "json-diff" }, h("del", {}, `- ${before}\n`), h("ins", {}, `+ ${after}`)),
    ];
  } catch {
    return h("p", {}, text);
  }
}

function changeLine(c: ChangeLine): HTMLElement {
  return h(
    "li",
    { class: needsReview(c) ? "change review" : "change" },
    code(c.kind),
    " ",
    h("b", {}, [c.path, c.field].filter(Boolean).join(".")),
    c.from && ` (fra ${c.from})`,
    c.security && h("span", { class: "tag human" }, "sikkerhet"),
    c.destructive && h("span", { class: "tag bad" }, "sletter data"),
    c.breaking && h("span", { class: "tag" }, "bryter kontrakt"),
    c.note && note(c.note),
  );
}

/** Lines that differ, found by the longest common subsequence of the pretty-printed JSON. */
function jsonDiff(before: unknown, after: unknown): HTMLElement {
  const lines = (v: unknown) => (v === null ? [] : JSON.stringify(v, null, 2).split("\n"));
  const [a, b] = [lines(before), lines(after)];
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: Child[] = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(h("span", {}, `  ${a[i++]}\n`));
      j++;
    } else if (j >= b.length || (i < a.length && lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      out.push(h("del", {}, `- ${a[i++]}\n`));
    } else {
      out.push(h("ins", {}, `+ ${b[j++]}\n`));
    }
  }
  return h("pre", { class: "json-diff" }, out);
}

function objectChange(o: ObjectChange): HTMLElement {
  const fields = o.status === "added" ? (o.after as { fields?: unknown } | null)?.fields : null;
  const names = Array.isArray(fields) ? fields.map(String) : Object.keys(fields ?? {});
  // Built when opened: a large spec can have hundreds of these.
  const details = h("details", {}, h("summary", {}, "Vis hele definisjonen"));
  details.addEventListener("toggle", () => details.append(jsonDiff(o.before, o.after)), {
    once: true,
  });
  return h(
    "article",
    { class: "object" },
    h("h4", {}, code(o.name), h("span", { class: `tag ${o.status}` }, CHANGE_STATUS[o.status])),
    h("ul", {}, o.changes.map(changeLine)),
    names.length > 0 && h("p", { class: "muted" }, "Felter: ", names.join(", ")),
    (o.before !== null || o.after !== null) && details,
  );
}

/** Findings first, then everything else by section. */
export function changesList(objects: ObjectChange[]): HTMLElement {
  const findings = objects.flatMap((o) =>
    o.changes.filter(needsReview).map((c) => ({ object: o, change: c })),
  );
  const sections = Object.keys(SECTIONS) as ChangeSection[];
  return h(
    "div",
    {},
    findings.length > 0 &&
      h(
        "section",
        { class: "findings" },
        h("h3", {}, "Må vurderes av et menneske"),
        findings.map(({ object, change }) =>
          h("div", {}, code(object.name), h("ul", {}, changeLine(change))),
        ),
      ),
    sections.map((s) => {
      const list = objects.filter((o) => o.section === s);
      return list.length > 0 && h("section", {}, h("h3", {}, SECTIONS[s]), list.map(objectChange));
    }),
  );
}
