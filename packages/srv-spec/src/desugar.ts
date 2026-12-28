import {
  type ChoiceSetDef,
  type CommandDef,
  type EntityDef,
  type EventDef,
  type FieldDef,
  type IndexDef,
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
): FieldDef {
  const d = fb._data;
  const def: FieldDef = {
    type: d.type,
  };

  if (d.isRef && d.refTargetName) {
    if (d.refTargetKind === "enum" || enumNames.has(d.refTargetName)) {
      def.type = d.refTargetName;
    } else {
      def.type = "uuid";
    }
  }

  if (mode === "entity") {
    if (d.nullable) def.nullable = true;
    if (d.unique) def.unique = true;
    if (d.optimisticLock) def.optimistic_lock = true;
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
    return def;
  }

  assertUniqueNames(def.types, "enum type", "types");
  assertUniqueNames(def.entities, "entity", "entities");
  assertUniqueNames(def.views, "view", "views");
  assertUniqueNames(def.commands, "command", "commands");
  assertUniqueNames(def.events, "event", "events");
  assertUniqueNames(def.ports, "port", "ports");

  const enumNames = new Set((def.types ?? []).map((t) => t.name));
  const choiceSets: Record<string, ChoiceSetDef> = {};

  const registerChoiceSet = (key: string, managedByRoles?: string[]) => {
    const existing = choiceSets[key];
    if (!existing) {
      choiceSets[key] = {
        key,
        managed_by_roles: uniqueSorted(managedByRoles ? [...managedByRoles] : ["admin"]),
      };
    } else if (managedByRoles && managedByRoles.length > 0) {
      existing.managed_by_roles = uniqueSorted([...existing.managed_by_roles, ...managedByRoles]);
    }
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
        const fdef = fieldBuilderToDef(fb, "entity", enumNames);
        if (fb._data.choiceSetKey) {
          registerChoiceSet(fb._data.choiceSetKey, fb._data.choiceManagedByRoles);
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
      const fdef = fieldBuilderToDef(fb, "entity", enumNames);

      if (fb._data.choiceSetKey) {
        registerChoiceSet(fb._data.choiceSetKey, fb._data.choiceManagedByRoles);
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

    if (ent.relations) {
      for (const [rname, rinput] of Object.entries(ent.relations)) {
        relations[rname] = {
          kind: "has_many",
          target: entityName(rinput.target),
          foreign_key: rinput.foreignKey,
        };
      }
    }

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
        params[pname] = fieldBuilderToDef(fb, "param", enumNames);
        if (fb._data.choiceSetKey) {
          registerChoiceSet(fb._data.choiceSetKey, fb._data.choiceManagedByRoles);
        }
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
      viewDef.include = structuredClone(v.include);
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
      payload[pname] = fieldBuilderToDef(fb, "io", enumNames);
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
      for (const [k, fb] of Object.entries(mdef.input))
        input[k] = fieldBuilderToDef(fb, "io", enumNames);
      for (const [k, fb] of Object.entries(mdef.output))
        output[k] = fieldBuilderToDef(fb, "io", enumNames);
      methods[mname] = { input, output };
    }
    ports[p.name] = { methods };
  }

  // Commands
  const commands: Record<string, CommandDef> = {};
  for (const c of def.commands) {
    const input: Record<string, FieldDef> = {};
    for (const [k, fb] of Object.entries(c.input)) {
      input[k] = fieldBuilderToDef(fb, "io", enumNames);
      if (fb._data.choiceSetKey) {
        registerChoiceSet(fb._data.choiceSetKey, fb._data.choiceManagedByRoles);
      }
    }
    const output: Record<string, FieldDef> = {};
    for (const [k, fb] of Object.entries(c.output)) {
      output[k] = fieldBuilderToDef(fb, "io", enumNames);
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

  // Auto-derive invalidation_map by intersecting command.writes with view.from & view.include
  const invalidationMap: Record<string, string[]> = {};
  for (const [cmdName, cmdDef] of Object.entries(spec.commands)) {
    const writesSet = new Set(cmdDef.writes);
    if (writesSet.size === 0) continue;
    const affected: string[] = [];
    for (const [viewName, viewDef] of Object.entries(spec.views)) {
      const readEntities = new Set<string>([viewDef.from]);
      collectIncludedEntities(spec, viewDef.from, viewDef.include, readEntities);
      for (const re of readEntities) {
        if (writesSet.has(re)) {
          affected.push(viewName);
          break;
        }
      }
    }
    if (affected.length > 0) {
      invalidationMap[cmdName] = affected.sort();
    }
  }
  if (Object.keys(invalidationMap).length > 0) {
    spec.derived = { invalidation_map: sortKeys(invalidationMap) };
  }

  return spec;
}
