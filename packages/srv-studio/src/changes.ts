import type { SpecDiff, SrvSpec } from "@srv/format";
import type { BudgetLine, ChangeLine, ChangeSection, ObjectChange, StudioStatus } from "./types.js";

const SECTIONS: Record<string, { section: ChangeSection; key: keyof SrvSpec }> = {
  entity: { section: "entity", key: "entities" },
  view: { section: "view", key: "views" },
  command: { section: "command", key: "commands" },
  client: { section: "client", key: "clients" },
};
const ORDER: ChangeSection[] = ["entity", "view", "command", "client", "other"];

const own = (map: unknown, name: string): unknown =>
  map && typeof map === "object" && Object.hasOwn(map, name)
    ? (map as Record<string, unknown>)[name]
    : undefined;

/** Groups the flat list from diffSpecs by the entity, view or command it is about. */
export function groupChanges(diff: SpecDiff, before: SrvSpec, after: SrvSpec): ObjectChange[] {
  const groups = new Map<string, ObjectChange>();
  const add = (target: string, change: Omit<ChangeLine, "path">) => {
    const [head = "", name = "", ...rest] = target.replace(/^\$\./, "").split(/\.|\[/);
    const known = SECTIONS[head] ?? Object.values(SECTIONS).find((s) => s.key === head);
    const id = known ? `${known.section}.${name}` : target;
    let group = groups.get(id);
    if (!group) {
      const [old, now] = known
        ? [own(before[known.key], name), own(after[known.key], name)]
        : [undefined, undefined];
      group = {
        section: known?.section ?? "other",
        name: known ? name : target,
        status: known && !old && now ? "added" : known && old && !now ? "removed" : "changed",
        changes: [],
        before: old ?? null,
        after: now ?? null,
      };
      groups.set(id, group);
    }
    const line: ChangeLine = { ...change, path: known ? rest.join(".") : "" };
    // One new column gives a database change and a contract change. Show it once.
    const twin = group.changes.find((c) => c.field === line.field && same(c.kind, line.kind));
    if (!twin) group.changes.push(line);
    else {
      twin.destructive ||= line.destructive;
      twin.breaking ||= line.breaking;
      twin.security ||= line.security;
      twin.note ??= line.note;
    }
  };

  for (const c of diff.dbChanges) {
    add(`entity.${c.entity}`, {
      kind: c.kind,
      field: c.field ?? null,
      from: c.from ?? null,
      note: c.note ?? null,
      destructive: c.destructive,
      breaking: false,
      security: false,
    });
  }
  for (const c of diff.contractChanges) {
    add(c.target, {
      kind: c.kind,
      field: c.field ?? null,
      from: c.from ?? null,
      note: c.note ?? null,
      destructive: false,
      breaking: c.breaking,
      security: c.securityReviewRequired === true,
    });
  }
  return [...groups.values()].sort(
    (a, b) =>
      ORDER.indexOf(a.section) - ORDER.indexOf(b.section) || a.name.localeCompare(b.name, "en"),
  );
}

const TWINS: Record<string, string> = {
  ADD_FIELD: "FIELD_ADDED",
  DROP_FIELD: "FIELD_REMOVED",
  RENAME_FIELD: "FIELD_RENAMED",
};
const same = (a: string, b: string): boolean => TWINS[a] === b;

export const BUDGET = { entities: 2, views: 4 };

/** One iteration should stay small enough for a person to review. */
export function iterationBudget(
  base: string,
  before: SrvSpec,
  after: SrvSpec,
): NonNullable<StudioStatus["iteration_budget"]> {
  const line = (key: "entities" | "views"): BudgetLine => {
    const added = Object.keys(after[key]).filter((n) => !Object.hasOwn(before[key], n));
    return { added, limit: BUDGET[key], exceeded: added.length > BUDGET[key] };
  };
  const [entities, views] = [line("entities"), line("views")];
  return { base, entities, views, exceeded: entities.exceeded || views.exceeded };
}
