import {
  type ChoiceSetDef,
  type CommandDef,
  type EntityDef,
  type EventDef,
  type ExprIR,
  type FieldDef,
  type IndexDef,
  type PolicyBlock,
  type PortDef,
  type RelationDef,
  SRV_OPTION_ENTITY,
  type SrvSpec,
  type ViewDef,
  type ViewIncludeDef,
} from "@srv/format";
import type { EntityInput, ServiceDefinition } from "./builders.js";
import type { FieldBuilder } from "./fields.js";
import { allow, desugarPolicy } from "./policy.js";
import { assertShape, type Shape, suggest, toJsonValue } from "./shape.js";

const SHAPES = {
  service: {
    required: ["service", "clients", "auth", "entities", "views", "commands"],
    optional: ["user_entity", "types", "events", "ports"],
  },
  user_entity: {
    required: [],
    optional: ["fields", "relations", "indexes", "invariants", "visibility"],
  },
  entity: {
    required: ["name", "fields", "visibility"],
    optional: [
      "__kind",
      "table",
      "track_creator",
      "relations",
      "indexes",
      "invariants",
      "query_limits",
    ],
  },
  visibility: { required: ["row"], optional: ["fields"] },
  view: {
    required: ["name", "from", "access", "fields"],
    optional: [
      "__kind",
      "clients",
      "params",
      "where",
      "row_scope",
      "include",
      "sort_by",
      "query_limits",
    ],
  },
  where: { required: ["field", "op", "param"], optional: ["optional"] },
  command: {
    required: ["name", "access", "input", "output"],
    optional: [
      "__kind",
      "clients",
      "idempotency",
      "idempotency_ttl_seconds",
      "cache_domain_errors",
      "errors",
      "target",
      "reads",
      "writes",
      "emits",
      "uses_ports",
    ],
  },
  target: {
    required: ["name", "entity", "by", "not_found_error"],
    optional: ["field", "lock", "optimistic_lock_param", "on_not_found", "conflict_error"],
  },
  index: { required: ["fields"], optional: ["unique"] },
} satisfies Record<string, Shape>;

/** Columns every entity gets. Redefining one would silently drop its system behavior. */
const SYSTEM_FIELDS = ["id", "created_at", "updated_at", "version", "created_by_id"];
const BUILTIN_USER_FIELDS = ["email", "name", "role"];

function assertNotReserved(entity: string, field: string, reserved: readonly string[]): void {
  if (reserved.includes(field)) {
    throw new Error(
      `Field "${field}" on entity "${entity}" is built in and cannot be redefined. Give the column another name.`,
    );
  }
}

function assertNoRelationCollision(
  entity: string,
  fields: Record<string, FieldDef>,
  relations: Record<string, RelationDef>,
): void {
  for (const [rname, rdef] of Object.entries(relations)) {
    if (Object.hasOwn(fields, rname)) {
      throw new Error(
        `Entity "${entity}" has both a field "${rname}" and a relation "${rname}" (from "${rdef.foreign_key}"). Rename the field.`,
      );
    }
  }
}

function addHasMany(
  entity: string,
  relations: Record<string, RelationDef>,
  inputs: EntityInput["relations"],
): void {
  for (const [rname, rinput] of Object.entries(inputs ?? {})) {
    if (Object.hasOwn(relations, rname)) {
      throw new Error(
        `Relation "${rname}" on entity "${entity}" collides with the belongs_to relation derived from "${relations[rname]!.foreign_key}". Rename the has_many relation.`,
      );
    }
    relations[rname] = {
      kind: "has_many",
      target: entityName(rinput.target),
      foreign_key: rinput.foreignKey,
    };
  }
}

function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
}

function entityName(ref: EntityInput | string): string {
  return typeof ref === "string" ? ref : ref.name;
}

function sortKeys<T>(obj: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(obj).sort()) {
    out[key] = obj[key]!;
  }
  return out;
}

function fieldBuilderToDef(
  fb: FieldBuilder,
  mode: "entity" | "param" | "io",
  enumNames: Set<string>,
  entityNames: Set<string>,
  where: string,
): FieldDef {
  if (fb?.__kind !== "field") {
    throw new Error(`${where} must be a field builder such as f.string().`);
  }
  const d = fb._data;
  const def: FieldDef = {
    type: d.type,
  };

  if (d.isRef && d.refTargetName) {
    if (d.refTargetKind === "enum" || enumNames.has(d.refTargetName)) {
      def.type = d.refTargetName;
    } else if (!entityNames.has(d.refTargetName)) {
      throw new Error(
        `${where} references unknown entity or enum "${d.refTargetName}".${suggest(d.refTargetName, [...entityNames, ...enumNames])}`,
      );
    } else {
      def.type = "uuid";
    }
  }

  if (mode === "entity") {
    if (d.nullable) def.nullable = true;
    if (d.unique) def.unique = true;
    if (d.optimisticLock) {
      throw new Error(
        `${where}: .optimisticLock() is not needed. Every entity already has "version" as its lock field, and optimistic_lock_param is compared with it.`,
      );
    }
    if (d.renamedFrom) def.renamed_from = d.renamedFrom;
    if (d.deprecated) def.deprecated = true;
  } else {
    if (d.optional) def.optional = true;
    if (d.nullable) def.nullable = true;
  }

  if (d.array) {
    def.array = true;
  }

  if (d.hasDefault) {
    def.default = d.defaultValue ?? null;
  }

  if (Object.keys(d.constraints).length > 0) {
    def.constraints = { ...d.constraints };
  }

  if (d.choiceSetKey) {
    def.choice_set = d.choiceSetKey;
  }

  return def;
}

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

function isEntityInput(def: ServiceDefinition | SrvSpec): def is ServiceDefinition {
  return !("format" in def && def.format === "srv/1");
}

function assertUniqueNames(
  items: ReadonlyArray<{ name: string }> | undefined,
  kind: string,
  section: string,
): void {
  if (!items) return;
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.name)) {
      throw new Error(`Duplicate ${kind} name "${item.name}" in defineService().${section}.`);
    }
    seen.add(item.name);
  }
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort();
}

/**
 * Desugars an authoring ServiceDefinition into a canonical, code-free srv/1 SrvSpec.
 * Applies all 8 golden conventions deterministically.
 */
export function desugarService(def: ServiceDefinition | SrvSpec): SrvSpec {
  if (!isEntityInput(def)) {
    return toJsonValue(def) as SrvSpec;
  }

  assertShape("defineService()", def, SHAPES.service);
  for (const ent of def.entities) {
    assertShape(`entity("${ent.name}")`, ent, SHAPES.entity);
    assertShape(`entity("${ent.name}").visibility`, ent.visibility, SHAPES.visibility);
    for (const idx of ent.indexes ?? []) {
      assertShape(`entity("${ent.name}").indexes[]`, idx, SHAPES.index);
    }
  }
  if (def.user_entity) assertShape("user_entity", def.user_entity, SHAPES.user_entity);
  for (const v of def.views) {
    assertShape(`view("${v.name}")`, v, SHAPES.view);
    for (const w of v.where ?? []) assertShape(`view("${v.name}").where[]`, w, SHAPES.where);
  }
  for (const c of def.commands) {
    assertShape(`command("${c.name}")`, c, SHAPES.command);
    if (c.target) assertShape(`command("${c.name}").target`, c.target, SHAPES.target);
  }

  assertUniqueNames(def.types, "enum type", "types");
  assertUniqueNames(def.entities, "entity", "entities");
  assertUniqueNames(def.views, "view", "views");
  assertUniqueNames(def.commands, "command", "commands");
  assertUniqueNames(def.events, "event", "events");
  assertUniqueNames(def.ports, "port", "ports");

  const enumNames = new Set((def.types ?? []).map((t) => t.name));
  const entityNames = new Set(["User", ...def.entities.map((ent) => ent.name)]);
  const choiceRoleLists = new Map<string, string[][]>();

  const registerChoiceSet = (key: string, managedByRoles?: string[]) => {
    const lists = choiceRoleLists.get(key) ?? [];
    if (managedByRoles !== undefined) lists.push(uniqueSorted(managedByRoles));
    choiceRoleLists.set(key, lists);
  };

  /** Converts a builder and records the choice set it mentions, wherever in the spec it is used. */
  const toDef = (fb: FieldBuilder, mode: "entity" | "param" | "io", where: string): FieldDef => {
    const out = fieldBuilderToDef(fb, mode, enumNames, entityNames, where);
    if (fb._data.choiceSetKey) {
      registerChoiceSet(fb._data.choiceSetKey, fb._data.choiceManagedByRoles);
    }
    if (mode === "entity" && fb._data.onDelete && !where.endsWith('_id"')) {
      throw new Error(
        `${where} uses .onDelete(), which only takes effect on columns named "<relation>_id". Rename the field.`,
      );
    }
    return out;
  };

  // Default clients (all with default_exposed: true)
  const defaultClients = Object.entries(def.clients)
    .filter(([, c]) => c.default_exposed)
    .map(([cid]) => cid)
    .sort();

  const resolveClients = (explicit?: string[]): string[] =>
    explicit ? uniqueSorted(explicit) : [...defaultClients];

  // Collect enum types
  const types: Record<string, { kind: "enum"; values: string[] }> = {};
  for (const t of def.types ?? []) {
    types[t.name] = { kind: "enum", values: [...t.values] };
  }

  // Entities
  const entities: Record<string, EntityDef> = {};

  // Check if User is explicitly defined; otherwise synthesize built-in User entity
  const hasExplicitUser = def.entities.some((e) => e.name === "User");
  if (hasExplicitUser && def.user_entity) {
    throw new Error(
      'user_entity is ignored when entities contains an explicit entity("User"). Move its fields and visibility into entity("User", ...).',
    );
  }
  if (!hasExplicitUser) {
    const userFields: Record<string, FieldDef> = {
      id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
      created_at: { type: "timestamp", generated: "now", system: true },
      updated_at: { type: "timestamp", generated: "now", system: true },
      version: { type: "int", default: 1, optimistic_lock: true, system: true },
      email: { type: "email", unique: true },
      name: { type: "string", constraints: { min_len: 1, max_len: 120 } },
      role: { type: "string", default: def.auth.default_role },
    };

    const userRelations: Record<string, RelationDef> = {};
    const userIndexes: IndexDef[] = [];

    if (def.user_entity?.fields) {
      for (const [fname, fb] of Object.entries(def.user_entity.fields)) {
        assertNotReserved("User", fname, [...SYSTEM_FIELDS, ...BUILTIN_USER_FIELDS]);
        const fdef = toDef(fb, "entity", `Field "User.${fname}"`);
        if (fb._data.choiceSetKey) {
          fdef.references = { entity: SRV_OPTION_ENTITY, field: "id" };
          if (fname.endsWith("_id")) {
            userRelations[fname.slice(0, -3)] = {
              kind: "belongs_to",
              target: SRV_OPTION_ENTITY,
              foreign_key: fname,
              choice_set: fb._data.choiceSetKey,
              ...(fb._data.onDelete ? { on_delete: fb._data.onDelete } : {}),
            };
          }
          userIndexes.push({ fields: [fname] });
        } else if (
          fb._data.isRef &&
          fb._data.refTargetName &&
          fb._data.refTargetKind !== "enum" &&
          !enumNames.has(fb._data.refTargetName)
        ) {
          fdef.references = { entity: fb._data.refTargetName, field: "id" };
          if (fname.endsWith("_id")) {
            userRelations[fname.slice(0, -3)] = {
              kind: "belongs_to",
              target: fb._data.refTargetName,
              foreign_key: fname,
              ...(fb._data.onDelete ? { on_delete: fb._data.onDelete } : {}),
            };
          }
          userIndexes.push({ fields: [fname] });
        }
        userFields[fname] = fdef;
      }
    }

    addHasMany("User", userRelations, def.user_entity?.relations);
    assertNoRelationCollision("User", userFields, userRelations);
    for (const idx of def.user_entity?.indexes ?? []) {
      userIndexes.push({ fields: [...idx.fields], ...(idx.unique ? { unique: true } : {}) });
    }

    const userFieldVis: Record<string, ReturnType<typeof desugarPolicy>> = {
      email: desugarPolicy(
        def.user_entity?.visibility?.fields?.email ?? allow.any(allow.self(), allow.role("admin")),
        "entity",
      ),
    };
    if (def.user_entity?.visibility?.fields) {
      for (const [fname, pol] of Object.entries(def.user_entity.visibility.fields)) {
        userFieldVis[fname] = desugarPolicy(pol, "entity");
      }
    }

    const builtInUser: EntityDef = {
      table: "user",
      fields: userFields,
      visibility: {
        row: desugarPolicy(def.user_entity?.visibility?.row ?? allow.authenticated(), "entity"),
        fields: sortKeys(userFieldVis),
      },
    };
    if (Object.keys(userRelations).length > 0) builtInUser.relations = sortKeys(userRelations);
    if (userIndexes.length > 0) builtInUser.indexes = userIndexes;
    if (def.user_entity?.invariants && Object.keys(def.user_entity.invariants).length > 0) {
      builtInUser.invariants = sortKeys(def.user_entity.invariants);
    }
    entities.User = builtInUser;
  }

  for (const ent of def.entities) {
    const fields: Record<string, FieldDef> = {
      id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
      created_at: { type: "timestamp", generated: "now", system: true },
      updated_at: { type: "timestamp", generated: "now", system: true },
      version: { type: "int", default: 1, optimistic_lock: true, system: true },
    };
    const relations: Record<string, RelationDef> = {};
    const indexes: IndexDef[] = [];

    const explicitSingleColIndexes = new Set<string>();
    if (ent.indexes) {
      for (const idx of ent.indexes) {
        if (idx.fields.length === 1 && idx.fields[0]) {
          explicitSingleColIndexes.add(idx.fields[0]);
        }
      }
    }

    const trackCreator = ent.track_creator !== false && ent.name !== "User";
    if (trackCreator) {
      fields.created_by_id = {
        type: "uuid",
        system: true,
        references: { entity: "User", field: "id" },
      };
      relations.created_by = {
        kind: "belongs_to",
        target: "User",
        foreign_key: "created_by_id",
      };
      if (!explicitSingleColIndexes.has("created_by_id")) {
        indexes.push({ fields: ["created_by_id"] });
      }
    }

    for (const [fname, fb] of Object.entries(ent.fields)) {
      assertNotReserved(ent.name, fname, SYSTEM_FIELDS);
      const fdef = toDef(fb, "entity", `Field "${ent.name}.${fname}"`);

      if (fb._data.choiceSetKey) {
        fdef.references = { entity: SRV_OPTION_ENTITY, field: "id" };
        if (fname.endsWith("_id")) {
          const relName = fname.slice(0, -3);
          relations[relName] = {
            kind: "belongs_to",
            target: SRV_OPTION_ENTITY,
            foreign_key: fname,
            choice_set: fb._data.choiceSetKey,
            ...(fb._data.onDelete ? { on_delete: fb._data.onDelete } : {}),
          };
        }
        if (!explicitSingleColIndexes.has(fname)) {
          indexes.push({ fields: [fname] });
        }
      } else if (
        fb._data.isRef &&
        fb._data.refTargetName &&
        fb._data.refTargetKind !== "enum" &&
        !enumNames.has(fb._data.refTargetName)
      ) {
        fdef.references = { entity: fb._data.refTargetName, field: "id" };
        if (fname.endsWith("_id")) {
          const relName = fname.slice(0, -3);
          relations[relName] = {
            kind: "belongs_to",
            target: fb._data.refTargetName,
            foreign_key: fname,
            ...(fb._data.onDelete ? { on_delete: fb._data.onDelete } : {}),
          };
        }
        if (!explicitSingleColIndexes.has(fname)) {
          indexes.push({ fields: [fname] });
        }
      }

      fields[fname] = fdef;
    }

    addHasMany(ent.name, relations, ent.relations);
    assertNoRelationCollision(ent.name, fields, relations);

    if (ent.indexes) {
      for (const idx of ent.indexes) {
        indexes.push({ fields: [...idx.fields], ...(idx.unique ? { unique: true } : {}) });
      }
    }

    const visFields: Record<string, ReturnType<typeof desugarPolicy>> = {};
    if (ent.visibility.fields) {
      for (const [fname, pol] of Object.entries(ent.visibility.fields)) {
        visFields[fname] = desugarPolicy(pol, "entity");
      }
    }
    if (ent.name === "User" && fields.email && !visFields.email) {
      visFields.email = desugarPolicy(allow.any(allow.self(), allow.role("admin")), "entity");
    }

    const entityDef: EntityDef = {
      table: ent.table ?? toSnakeCase(ent.name),
      fields,
      visibility: {
        row: desugarPolicy(ent.visibility.row, "entity"),
        ...(Object.keys(visFields).length > 0 ? { fields: sortKeys(visFields) } : {}),
      },
    };
    if (Object.keys(relations).length > 0) entityDef.relations = sortKeys(relations);
    if (indexes.length > 0) entityDef.indexes = indexes;
    if (ent.invariants && Object.keys(ent.invariants).length > 0) {
      entityDef.invariants = sortKeys(ent.invariants);
    }
    if (ent.query_limits) entityDef.query_limits = { ...ent.query_limits };

    entities[ent.name] = entityDef;
  }

  // Views
  const views: Record<string, ViewDef> = {};
  for (const v of def.views) {
    const viewDef: ViewDef = {
      from: entityName(v.from),
      access: desugarPolicy(v.access, "view_access"),
      clients: resolveClients(v.clients),
      fields: [...v.fields],
    };
    if (v.params && Object.keys(v.params).length > 0) {
      const params: Record<string, FieldDef> = {};
      for (const [pname, fb] of Object.entries(v.params)) {
        params[pname] = toDef(fb, "param", `Param "${v.name}.${pname}"`);
      }
      viewDef.params = params;
    }
    if (v.where && v.where.length > 0) {
      viewDef.where = v.where.map((w) => ({
        field: w.field,
        op: w.op,
        param: w.param,
        ...(w.optional ? { optional: true } : {}),
      }));
    }
    if (v.row_scope) {
      viewDef.row_scope = desugarPolicy(v.row_scope, "view_scope");
    }
    if (v.include && Object.keys(v.include).length > 0) {
      viewDef.include = v.include;
    }
    if (v.sort_by && v.sort_by.length > 0) {
      viewDef.sort_by = [...v.sort_by];
    }
    if (v.query_limits) {
      viewDef.query_limits = { ...v.query_limits };
    }
    views[v.name] = viewDef;
  }

  // Events
  const events: Record<string, EventDef> = {};
  for (const ev of def.events ?? []) {
    const payload: Record<string, FieldDef> = {};
    for (const [pname, fb] of Object.entries(ev.payload)) {
      payload[pname] = toDef(fb, "io", `Payload field "${ev.name}.${pname}"`);
    }
    events[ev.name] = { payload };
  }

  // Ports
  const ports: Record<string, PortDef> = {};
  for (const p of def.ports ?? []) {
    const methods: PortDef["methods"] = {};
    for (const [mname, mdef] of Object.entries(p.methods)) {
      const input: Record<string, FieldDef> = {};
      const output: Record<string, FieldDef> = {};
      const at = `Port field "${p.name}.${mname}`;
      for (const [k, fb] of Object.entries(mdef.input)) input[k] = toDef(fb, "io", `${at}.${k}"`);
      for (const [k, fb] of Object.entries(mdef.output)) output[k] = toDef(fb, "io", `${at}.${k}"`);
      methods[mname] = { input, output };
    }
    ports[p.name] = { methods };
  }

  // Commands
  const commands: Record<string, CommandDef> = {};
  for (const c of def.commands) {
    const input: Record<string, FieldDef> = {};
    for (const [k, fb] of Object.entries(c.input)) {
      input[k] = toDef(fb, "io", `Input "${c.name}.${k}"`);
    }
    const output: Record<string, FieldDef> = {};
    for (const [k, fb] of Object.entries(c.output)) {
      output[k] = toDef(fb, "io", `Output "${c.name}.${k}"`);
    }

    const cmdDef: CommandDef = {
      access: desugarPolicy(c.access, "command"),
      clients: resolveClients(c.clients),
      idempotency: c.idempotency ?? "optional",
      ...(c.idempotency_ttl_seconds !== undefined
        ? { idempotency_ttl_seconds: c.idempotency_ttl_seconds }
        : {}),
      ...(c.cache_domain_errors !== undefined
        ? { cache_domain_errors: c.cache_domain_errors }
        : {}),
      input,
      output,
      errors: c.errors ? { ...c.errors } : {},
      reads: uniqueSorted((c.reads ?? []).map(entityName)),
      writes: uniqueSorted((c.writes ?? []).map(entityName)),
      emits: uniqueSorted((c.emits ?? []).map((ev) => (typeof ev === "string" ? ev : ev.name))),
    };

    if (c.target) {
      cmdDef.target = {
        name: c.target.name,
        entity: entityName(c.target.entity),
        by: c.target.by,
        ...(c.target.field ? { field: c.target.field } : {}),
        ...(c.target.lock ? { lock: c.target.lock } : {}),
        ...(c.target.optimistic_lock_param
          ? { optimistic_lock_param: c.target.optimistic_lock_param }
          : {}),
        not_found_error: c.target.not_found_error,
        ...(c.target.on_not_found ? { on_not_found: c.target.on_not_found } : {}),
        ...(c.target.conflict_error ? { conflict_error: c.target.conflict_error } : {}),
      };
    }

    if (c.uses_ports && c.uses_ports.length > 0) {
      cmdDef.uses_ports = uniqueSorted(
        c.uses_ports.map((p) => (typeof p === "string" ? p : p.name)),
      );
    }

    commands[c.name] = cmdDef;
  }

  const choiceSets: Record<string, ChoiceSetDef> = {};
  for (const [key, lists] of choiceRoleLists) {
    const first = lists[0] ?? ["admin"];
    const other = lists.find((l) => l.join(",") !== first.join(","));
    if (other) {
      throw new Error(
        `Choice set "${key}" has conflicting managed_by_roles: [${first.join(", ")}] and [${other.join(", ")}]. Use one list.`,
      );
    }
    choiceSets[key] = { key, managed_by_roles: first };
  }

  // Assemble canonical spec
  const spec: SrvSpec = {
    format: "srv/1",
    service: { ...def.service },
    clients: sortKeys(def.clients),
    auth: {
      roles: [...def.auth.roles],
      default_role: def.auth.default_role,
    },
    ...(Object.keys(types).length > 0 ? { types: sortKeys(types) } : {}),
    ...(Object.keys(choiceSets).length > 0 ? { choice_sets: sortKeys(choiceSets) } : {}),
    entities: sortKeys(entities),
    views: sortKeys(views),
    commands: sortKeys(commands),
    ...(Object.keys(events).length > 0 ? { events: sortKeys(events) } : {}),
    ...(Object.keys(ports).length > 0 ? { ports: sortKeys(ports) } : {}),
  };

  // Auto-derive invalidation_map by intersecting command.writes with everything a view depends on
  const invalidationMap: Record<string, string[]> = {};
  for (const [cmdName, cmdDef] of Object.entries(spec.commands)) {
    const writesSet = new Set(cmdDef.writes);
    if (writesSet.size === 0) continue;
    const affected: string[] = [];
    for (const [viewName, viewDef] of Object.entries(spec.views)) {
      if ([...collectViewDependencies(spec, viewDef)].some((name) => writesSet.has(name))) {
        affected.push(viewName);
      }
    }
    if (affected.length > 0) {
      invalidationMap[cmdName] = affected.sort();
    }
  }
  if (Object.keys(invalidationMap).length > 0) {
    spec.derived = { invalidation_map: sortKeys(invalidationMap) };
  }

  return toJsonValue(spec) as SrvSpec;
}
