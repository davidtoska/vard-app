import {
  type ExprIR,
  type PolicyBlock,
  SRV_OPTION_ENTITY,
  type SrvSpec,
  type ViewDef,
  type ViewIncludeDef,
} from "./types.js";

function collectIncludedEntities(
  spec: SrvSpec,
  entityNameVal: string,
  includes: Record<string, ViewIncludeDef> | undefined,
  acc: Set<string>,
) {
  if (!includes) return;
  const ent = spec.entities[entityNameVal];
  if (!ent) return;
  for (const [relName, incDef] of Object.entries(includes)) {
    const rel = ent.relations?.[relName];
    if (!rel) continue;
    acc.add(rel.target);
    if (rel.target !== SRV_OPTION_ENTITY) {
      collectIncludedEntities(spec, rel.target, incDef.include, acc);
    }
  }
}

/** Adds every entity an exists() in the expression traverses. */
function collectExistsEntities(
  spec: SrvSpec,
  start: string,
  node: ExprIR,
  aliases: Map<string, string>,
  acc: Set<string>,
): void {
  if ("lit" in node || "var" in node) return;
  switch (node.op) {
    case "and":
    case "or":
      for (const a of node.args) collectExistsEntities(spec, start, a, aliases, acc);
      return;
    case "not":
    case "is_null":
      collectExistsEntities(spec, start, node.arg, aliases, acc);
      return;
    case "exists": {
      let cur = (node.root && aliases.get(node.root)) || start;
      for (const hop of node.relation.split(".")) {
        const relations = spec.entities[cur]?.relations;
        const rel = relations && Object.hasOwn(relations, hop) ? relations[hop] : undefined;
        if (!rel) return;
        acc.add(rel.target);
        if (rel.target === SRV_OPTION_ENTITY) return;
        cur = rel.target;
      }
      collectExistsEntities(spec, start, node.where, new Map(aliases).set(node.alias, cur), acc);
      return;
    }
    default:
      collectExistsEntities(spec, start, node.left, aliases, acc);
      collectExistsEntities(spec, start, node.right, aliases, acc);
  }
}

/** Every entity whose rows can change what a view returns: data it reads and policies it applies. */
function collectViewDependencies(spec: SrvSpec, viewDef: ViewDef): Set<string> {
  const read = new Set<string>([viewDef.from]);
  collectIncludedEntities(spec, viewDef.from, viewDef.include, read);
  const deps = new Set(read);
  const visit = (start: string, policy: PolicyBlock | undefined) => {
    for (const node of [...(policy?.permit ?? []), ...(policy?.forbid ?? [])]) {
      collectExistsEntities(spec, start, node, new Map(), deps);
    }
  };
  visit(viewDef.from, viewDef.row_scope);
  for (const name of read) {
    const visibility = spec.entities[name]?.visibility;
    visit(name, visibility?.row);
    for (const policy of Object.values(visibility?.fields ?? {})) visit(name, policy);
  }
  return deps;
}

/** `derived.invalidation_map`: the views whose result a command can change, by command name. */
export function deriveInvalidationMap(spec: SrvSpec): Record<string, string[]> {
  const deps = Object.keys(spec.views)
    .sort()
    .map((name) => ({ name, entities: collectViewDependencies(spec, spec.views[name]!) }));
  const map: Record<string, string[]> = {};
  for (const cmdName of Object.keys(spec.commands).sort()) {
    const writes = spec.commands[cmdName]!.writes;
    const affected = deps.filter((d) => writes.some((w) => d.entities.has(w))).map((d) => d.name);
    if (affected.length > 0) map[cmdName] = affected;
  }
  return map;
}
