import type {
  ClientDef,
  CmpOp,
  ExprIR,
  IdempotencyMode,
  QueryLimits,
  ServiceInfo,
} from "@srv/format";
import type { FieldBuilder, NamedEntityRef, NamedEnumRef } from "./fields.js";
import type { PolicyInput } from "./policy.js";

export interface EnumTypeInput extends NamedEnumRef {
  readonly values: string[];
  readonly description?: string;
}

export interface HasManyRelationInput {
  readonly __kind: "has_many";
  readonly target: EntityInput | string;
  readonly foreignKey: string;
}

export const rel = {
  hasMany: (target: EntityInput | string, foreignKey: string): HasManyRelationInput => ({
    __kind: "has_many",
    target,
    foreignKey,
  }),
};

export interface EntityInput extends NamedEntityRef {
  readonly description?: string;
  readonly table?: string;
  readonly track_creator?: boolean;
  readonly fields: Record<string, FieldBuilder>;
  readonly relations?: Record<string, HasManyRelationInput>;
  readonly indexes?: Array<{ fields: string[]; unique?: boolean }>;
  readonly invariants?: Record<string, ExprIR>;
  readonly visibility: {
    row: PolicyInput;
    fields?: Record<string, PolicyInput>;
  };
  readonly query_limits?: QueryLimits;
}

export interface ViewWhereInput {
  field: string;
  op: CmpOp;
  param: string;
  optional?: boolean;
}

export interface ViewIncludeInput {
  fields: string[];
  limit?: number;
  sort_by?: Array<{ field: string; dir: "asc" | "desc" }>;
  include?: Record<string, ViewIncludeInput>;
}

export interface ViewInput {
  readonly __kind: "view";
  readonly name: string;
  readonly description?: string;
  readonly from: EntityInput | string;
  readonly access: PolicyInput;
  readonly clients?: string[];
  readonly params?: Record<string, FieldBuilder>;
  readonly where?: ViewWhereInput[];
  readonly row_scope?: PolicyInput;
  readonly fields: string[];
  readonly include?: Record<string, ViewIncludeInput>;
  readonly sort_by?: string[];
  readonly query_limits?: QueryLimits;
}

export interface CommandTargetInput {
  name: string;
  entity: EntityInput | string;
  by: string;
  field?: string;
  lock?: "none" | "for_update";
  optimistic_lock_param?: string;
  not_found_error: string;
  on_not_found?: "not_found" | "forbid";
  conflict_error?: string;
}

export interface CommandInput {
  readonly __kind: "command";
  readonly name: string;
  readonly description?: string;
  /** Pseudocode for whoever writes the handler, one line per item. Never executed or sent to clients. */
  readonly handler_notes?: string[];
  readonly access: PolicyInput;
  readonly clients?: string[];
  readonly idempotency?: IdempotencyMode;
  readonly idempotency_ttl_seconds?: number;
  readonly cache_domain_errors?: boolean;
  readonly input: Record<string, FieldBuilder>;
  readonly output: Record<string, FieldBuilder>;
  readonly errors?: Record<string, number>;
  readonly target?: CommandTargetInput;
  readonly reads?: Array<EntityInput | string>;
  readonly writes?: Array<EntityInput | string>;
  readonly emits?: Array<EventInput | string>;
  readonly uses_ports?: Array<PortInput | string>;
}

export interface EventInput {
  readonly __kind: "event";
  readonly name: string;
  readonly description?: string;
  readonly payload: Record<string, FieldBuilder>;
}

export interface PortInput {
  readonly __kind: "port";
  readonly name: string;
  readonly description?: string;
  readonly methods: Record<
    string,
    {
      description?: string;
      input: Record<string, FieldBuilder>;
      output: Record<string, FieldBuilder>;
    }
  >;
}

export interface ServiceDefinition {
  service: ServiceInfo;
  clients: Record<string, ClientDef>;
  auth: {
    roles: string[];
    default_role: string;
  };
  user_entity?: {
    description?: string;
    fields?: Record<string, FieldBuilder>;
    relations?: Record<string, HasManyRelationInput>;
    indexes?: Array<{ fields: string[]; unique?: boolean }>;
    invariants?: Record<string, ExprIR>;
    visibility?: {
      row?: PolicyInput;
      fields?: Record<string, PolicyInput>;
    };
  };
  types?: EnumTypeInput[];
  entities: EntityInput[];
  views: ViewInput[];
  commands: CommandInput[];
  events?: EventInput[];
  ports?: PortInput[];
}

export function enumType(
  name: string,
  values: string[],
  opts: { description?: string } = {},
): EnumTypeInput {
  return { __kind: "enum", name, values: [...values], ...opts };
}

export function entity(name: string, def: Omit<EntityInput, "__kind" | "name">): EntityInput {
  return { __kind: "entity", name, ...def };
}

export function view(name: string, def: Omit<ViewInput, "__kind" | "name">): ViewInput {
  return { __kind: "view", name, ...def };
}

export function command(name: string, def: Omit<CommandInput, "__kind" | "name">): CommandInput {
  return { __kind: "command", name, ...def };
}

export function event(name: string, def: Omit<EventInput, "__kind" | "name">): EventInput {
  return { __kind: "event", name, ...def };
}

export function port(name: string, def: Omit<PortInput, "__kind" | "name">): PortInput {
  return { __kind: "port", name, ...def };
}

export function defineService(def: ServiceDefinition): ServiceDefinition {
  return def;
}
