export const SRV_FORMAT_VERSION = "srv/1" as const;
export const SRV_FORMAT_FROZEN = true as const;

export type ScalarType =
  "uuid" | "string" | "int" | "float" | "bool" | "timestamp" | "email" | "json";

export const SCALAR_TYPES: ReadonlySet<string> = new Set<ScalarType>([
  "uuid",
  "string",
  "int",
  "float",
  "bool",
  "timestamp",
  "email",
  "json",
]);

export const SRV_OPTION_ENTITY = "_srv_option";
export const SRV_OPTION_FIELDS: Readonly<Record<string, FieldDef>> = {
  id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
  set_key: { type: "string" },
  key: { type: "string" },
  label: { type: "string" },
  color: { type: "string", nullable: true },
  sort_order: { type: "int", default: 0 },
  active: { type: "bool", default: true },
  created_at: { type: "timestamp", generated: "now", system: true },
  updated_at: { type: "timestamp", generated: "now", system: true },
};

export type ScalarValue = string | number | boolean | null;
export type LiteralValue = ScalarValue | Array<string | number | boolean>;

export type AuthMethod = "session" | "bearer" | "api_key" | "none";
export type ActorKind = "user" | "service" | "agent" | "anonymous";
export type IdempotencyMode = "none" | "optional" | "required";
export type CmpOp = "eq" | "neq" | "lt" | "lte" | "gt" | "gte" | "in" | "contains" | "starts_with";

export type ExprLit = { lit: LiteralValue };
export type ExprVar = { var: string };
export type ExprLogic = { op: "and" | "or"; args: ExprIR[] };
export type ExprNot = { op: "not"; arg: ExprIR };
export type ExprIsNull = { op: "is_null"; arg: ExprIR };
export type ExprCmp = { op: CmpOp; left: ExprIR; right: ExprIR };
export type ExprExists = {
  op: "exists";
  root?: string;
  relation: string;
  alias: string;
  where: ExprIR;
};

export type ExprIR = ExprLit | ExprVar | ExprLogic | ExprNot | ExprIsNull | ExprCmp | ExprExists;

export interface PolicyBlock {
  permit: ExprIR[];
  forbid: ExprIR[];
}

export interface ServiceInfo {
  description?: string;
  id: string;
  name: string;
  version: string;
}

export interface ClientDef {
  label: string;
  auth: AuthMethod;
  actor_kind: ActorKind;
  default_exposed: boolean;
}

export interface AuthDef {
  roles: string[];
  default_role: string;
}

export interface EnumTypeDef {
  description?: string;
  kind: "enum";
  values: string[];
}

export interface ChoiceSetDef {
  key: string;
  managed_by_roles: string[];
}

export interface FieldConstraints {
  min_len?: number;
  max_len?: number;
  min?: number;
  max?: number;
  pattern?: string;
}

export interface FieldReference {
  entity: string;
  field: string;
}

export interface FieldDef {
  /** Shown to readers of the API: OpenAPI, MCP tools and other generated docs. */
  description?: string;
  type: string;
  primary?: boolean;
  generated?: "uuidv7" | "now";
  nullable?: boolean;
  optional?: boolean;
  array?: boolean;
  unique?: boolean;
  default?: ScalarValue;
  constraints?: FieldConstraints;
  optimistic_lock?: boolean;
  system?: boolean;
  references?: FieldReference;
  choice_set?: string;
  renamed_from?: string;
  deprecated?: boolean;
}

export interface RelationDef {
  kind: "belongs_to" | "has_many";
  target: string;
  foreign_key: string;
  choice_set?: string;
  on_delete?: "cascade" | "restrict" | "set_null";
}

export interface IndexDef {
  fields: string[];
  unique?: boolean;
}

export interface QueryLimits {
  max_limit?: number;
  default_limit?: number;
  max_depth?: number;
}

export interface EntityVisibility {
  row: PolicyBlock;
  fields?: Record<string, PolicyBlock>;
}

export interface EntityDef {
  description?: string;
  table: string;
  fields: Record<string, FieldDef>;
  relations?: Record<string, RelationDef>;
  indexes?: IndexDef[];
  invariants?: Record<string, ExprIR>;
  visibility: EntityVisibility;
  query_limits?: QueryLimits;
}

export interface ViewWhereClause {
  field: string;
  op: CmpOp;
  param: string;
  optional?: boolean;
}

export interface ViewIncludeDef {
  fields: string[];
  limit?: number;
  sort_by?: Array<{ field: string; dir: "asc" | "desc" }>;
  include?: Record<string, ViewIncludeDef>;
}

export interface ViewDef {
  /** Shown to readers of the API: OpenAPI, MCP tools and other generated docs. */
  description?: string;
  from: string;
  access: PolicyBlock;
  clients: string[];
  params?: Record<string, FieldDef>;
  where?: ViewWhereClause[];
  row_scope?: PolicyBlock;
  fields: string[];
  include?: Record<string, ViewIncludeDef>;
  sort_by?: string[];
  query_limits?: QueryLimits;
}

export interface CommandTargetDef {
  name: string;
  entity: string;
  by: string;
  field?: string;
  lock?: "none" | "for_update";
  optimistic_lock_param?: string;
  not_found_error: string;
  on_not_found?: "not_found" | "forbid";
  conflict_error?: string;
}

export interface CommandDef {
  /** Shown to readers of the API: OpenAPI, MCP tools and other generated docs. */
  description?: string;
  /** Guidance or pseudocode for whoever writes the handler, one line per item. Never executed, never shown to API clients. */
  handler_notes?: string[];
  access: PolicyBlock;
  clients: string[];
  idempotency: IdempotencyMode;
  idempotency_ttl_seconds?: number;
  cache_domain_errors?: boolean;
  input: Record<string, FieldDef>;
  output: Record<string, FieldDef>;
  errors: Record<string, number>;
  target?: CommandTargetDef;
  reads: string[];
  writes: string[];
  emits: string[];
  uses_ports?: string[];
}

export interface EventDef {
  description?: string;
  payload: Record<string, FieldDef>;
}

export interface PortMethodDef {
  description?: string;
  input: Record<string, FieldDef>;
  output: Record<string, FieldDef>;
}

export interface PortDef {
  description?: string;
  methods: Record<string, PortMethodDef>;
}

export interface DerivedDef {
  invalidation_map?: Record<string, string[]>;
}

export interface SrvSpec {
  format: "srv/1";
  service: ServiceInfo;
  clients: Record<string, ClientDef>;
  auth: AuthDef;
  types?: Record<string, EnumTypeDef>;
  choice_sets?: Record<string, ChoiceSetDef>;
  entities: Record<string, EntityDef>;
  views: Record<string, ViewDef>;
  commands: Record<string, CommandDef>;
  events?: Record<string, EventDef>;
  ports?: Record<string, PortDef>;
  derived?: DerivedDef;
}

export interface Diagnostic {
  severity: "error" | "warning";
  code: string;
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

export interface DbChange {
  kind:
    | "ADD_ENTITY"
    | "DROP_ENTITY"
    | "ADD_FIELD"
    | "DROP_FIELD"
    | "RENAME_FIELD"
    | "CHANGE_FIELD_TYPE"
    | "CHANGE_FIELD_CONSTRAINT"
    | "RENAME_TABLE";
  entity: string;
  field?: string;
  from?: string;
  to?: string;
  destructive: boolean;
  note?: string;
}

export interface ContractChange {
  kind:
    | "FIELD_ADDED"
    | "FIELD_REMOVED"
    | "FIELD_RENAMED"
    | "VIEW_ADDED"
    | "VIEW_REMOVED"
    | "COMMAND_ADDED"
    | "COMMAND_REMOVED"
    | "CLIENT_ADDED_TO_OP"
    | "CLIENT_REMOVED_FROM_OP"
    | "INPUT_REQUIRED_FIELD_ADDED"
    | "INPUT_OPTIONAL_FIELD_ADDED"
    | "INPUT_FIELD_REMOVED"
    | "PARAM_REQUIRED_ADDED"
    | "PARAM_OPTIONAL_ADDED"
    | "OUTPUT_FIELD_ADDED"
    | "OUTPUT_FIELD_REMOVED"
    | "POLICY_TIGHTENED"
    | "POLICY_WIDENED"
    | "AGENT_EXPOSED"
    | "PUBLIC_ACCESS_ADDED"
    | "AUTH_METHOD_WEAKENED"
    | "CHOICE_SET_ROLES_WIDENED"
    | "CHOICE_SET_ROLES_NARROWED"
    | "ENUM_VALUE_ADDED"
    | "ENUM_VALUE_REMOVED"
    | "VIEW_FIELD_REMOVED"
    | "VIEW_INCLUDE_REMOVED"
    | "VIEW_SORT_REMOVED"
    | "PARAM_REMOVED"
    | "IDEMPOTENCY_TIGHTENED"
    | "RELATION_ON_DELETE_CHANGED"
    | "INVARIANT_CHANGED"
    | "DEFAULT_ROLE_CHANGED"
    | "VIEW_FROM_CHANGED"
    | "VIEW_FIELD_ADDED"
    | "VIEW_INCLUDE_ADDED"
    | "IDEMPOTENCY_WEAKENED"
    | "COMMAND_CAPABILITY_WIDENED"
    | "DETAIL_CHANGED"
    | "UNCLASSIFIED_CHANGE";
  target: string;
  field?: string;
  from?: string;
  breaking: boolean;
  securityReviewRequired?: boolean;
  note?: string;
}

export interface SpecDiff {
  dbChanges: DbChange[];
  contractChanges: ContractChange[];
  hasDestructiveDbChanges: boolean;
  hasBreakingContractChanges: boolean;
  hasSecurityReviewChanges: boolean;
}
