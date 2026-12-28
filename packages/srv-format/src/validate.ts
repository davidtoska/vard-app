import {
  type Diagnostic,
  type EntityDef,
  type FieldDef,
  SCALAR_TYPES,
  SRV_OPTION_ENTITY,
  SRV_OPTION_FIELDS,
  type SrvSpec,
  type ValidationResult,
  type ViewIncludeDef,
} from "./types.js";

const PASCAL_CASE = /^[A-Z][a-zA-Z0-9]*$/;
const CAMEL_CASE = /^[a-z][a-z0-9A-Z]*$/;
const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;
const AUTH_METHODS = new Set(["session", "bearer", "api_key", "none"]);
const ACTOR_KINDS = new Set(["user", "service", "agent", "anonymous"]);
const IDEMPOTENCY_MODES = new Set(["none", "optional", "required"]);
const TARGET_LOCKS = new Set(["none", "for_update"]);
const ON_NOT_FOUND_MODES = new Set(["not_found", "forbid"]);
const CMP_OPS = new Set(["eq", "neq", "lt", "lte", "gt", "gte", "in", "contains", "starts_with"]);
const ACTOR_FIELDS = new Set(["id", "role", "kind"]);
const TEXT_TYPES = new Set(["uuid", "string", "email", "timestamp"]);
const NUMERIC_TYPES = new Set(["int", "float"]);
const ORDERABLE_TYPES = new Set(["int", "float", "timestamp", "string", "email", "uuid"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n]!;
}

function didYouMean(input: string, candidates: Iterable<string>): string {
  const normInput = normalizeToken(input);
  let best: string | undefined;
  let bestDist = Infinity;

  for (const cand of candidates) {
    if (cand === input) continue;
    const normCand = normalizeToken(cand);
    if (normInput.length > 0 && normInput === normCand) {
      return ` Did you mean "${cand}"?`;
    }
    const d = levenshtein(normInput, normCand);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  if (best !== undefined && bestDist <= 3) {
    return ` Did you mean "${best}"?`;
  }
  return "";
}

interface InferredType {
  type: string;
  array?: boolean;
}

interface ExprScope {
  baseEntity?: EntityDef;
  allowRow?: boolean;
  allowActor?: boolean;
  allowExists?: boolean;
  params?: Record<string, FieldDef>;
  input?: Record<string, FieldDef>;
  target?: { name: string; entity: EntityDef };
  aliases: Map<string, Record<string, FieldDef>>;
  aliasEntities: Map<string, EntityDef>;
  contextLabel?: string;
}

function exprContainsExists(expr: unknown): boolean {
  if (!isRecord(expr)) return false;
  if (expr.op === "exists") return true;
  if (expr.op === "and" || expr.op === "or") {
    return Array.isArray(expr.args) && expr.args.some(exprContainsExists);
  }
  if (expr.op === "not" || expr.op === "is_null") {
    return exprContainsExists(expr.arg);
  }
  if (typeof expr.op === "string" && CMP_OPS.has(expr.op)) {
    return exprContainsExists(expr.left) || exprContainsExists(expr.right);
  }
  return false;
}

function policyContainsPublicLiteral(policy: unknown): boolean {
  if (!isRecord(policy) || !Array.isArray(policy.permit)) return false;
  return policy.permit.some((ex) => isRecord(ex) && "lit" in ex && ex.lit === true);
}

function getIncludeDepth(includes: Record<string, ViewIncludeDef> | undefined): number {
  if (!includes) return 0;
  let max = 0;
  for (const inc of Object.values(includes)) {
    if (isRecord(inc)) {
      max = Math.max(max, 1 + getIncludeDepth(inc.include));
    }
  }
  return max;
}

function typeFamily(t: string, enumNames: Set<string>): string {
  if (t === "bool") return "bool";
  if (NUMERIC_TYPES.has(t)) return "number";
  if (TEXT_TYPES.has(t)) return "text";
  if (t === "json") return "json";
  if (t === "__actor_role__" || t === "__actor_kind__") return "text";
  if (enumNames.has(t)) return `enum:${t}`;
  return "unknown";
}

function typesCompatible(a: string, b: string, enumNames: Set<string>): boolean {
  if (a === "unknown" || b === "unknown" || a === "null" || b === "null") return true;
  const fa = typeFamily(a, enumNames);
  const fb = typeFamily(b, enumNames);
  if (fa === "unknown" || fb === "unknown") return true;
  if (fa === fb) return true;
  // Comparing an enum field against a plain string literal is valid (enum value is checked separately).
  if ((fa.startsWith("enum:") && fb === "text") || (fb.startsWith("enum:") && fa === "text")) {
    return true;
  }
  return false;
}

export function validateSpec(doc: unknown): ValidationResult {
  const errors: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];

  const err = (code: string, path: string, message: string) => {
    errors.push({ severity: "error", code, path, message });
  };
  const warn = (code: string, path: string, message: string) => {
    warnings.push({ severity: "warning", code, path, message });
  };

  const checkDuplicates = (arr: unknown[], path: string, label: string) => {
    const seen = new Set<string>();
    for (let i = 0; i < arr.length; i++) {
      const val = arr[i];
      if (typeof val !== "string") continue;
      if (seen.has(val)) {
        err("DUPLICATE_VALUE", `${path}[${i}]`, `Duplicate ${label} "${val}".`);
      }
      seen.add(val);
    }
  };

  if (!isRecord(doc)) {
    err("INVALID_ROOT", "$", "Specification must be a JSON object.");
    return { valid: false, errors, warnings };
  }

  // Required top-level keys
  const requiredTop = ["format", "service", "clients", "auth", "entities", "views", "commands"];
  for (const key of requiredTop) {
    if (!(key in doc) || doc[key] === undefined) {
      err("MISSING_REQUIRED_KEY", `$.${key}`, `Missing required top-level key "${key}".`);
    }
  }

  const allowedTop = new Set([
    ...requiredTop,
    "types",
    "choice_sets",
    "events",
    "ports",
    "derived",
  ]);
  for (const key of Object.keys(doc)) {
    if (!allowedTop.has(key)) {
      err(
        "UNKNOWN_TOP_LEVEL_KEY",
        `$.${key}`,
        `Unknown top-level key "${key}" in srv/1.${didYouMean(key, allowedTop)}`,
      );
    }
  }

  if (doc.format !== "srv/1") {
    err(
      "UNSUPPORTED_FORMAT",
      "$.format",
      `Expected format "srv/1", got ${JSON.stringify(doc.format)}.`,
    );
  }

  if (errors.length > 0 && !isRecord(doc.entities)) {
    return { valid: false, errors, warnings };
  }

  const spec = doc as unknown as SrvSpec;

  // Validate service info
  if (!isRecord(spec.service)) {
    err("INVALID_SERVICE", "$.service", "service must be an object.");
  } else {
    for (const k of ["id", "name", "version"] as const) {
      if (typeof spec.service[k] !== "string" || spec.service[k].length === 0) {
        err("INVALID_SERVICE_FIELD", `$.service.${k}`, `service.${k} must be a non-empty string.`);
      }
    }
  }

  // Validate clients
  const clientIds = new Set<string>();
  const anonClients = new Set<string>();
  if (!isRecord(spec.clients) || Object.keys(spec.clients).length === 0) {
    err("INVALID_CLIENTS", "$.clients", "clients must be a non-empty object.");
  } else {
    for (const [cid, cdef] of Object.entries(spec.clients)) {
      const p = `$.clients.${cid}`;
      clientIds.add(cid);
      if (!SNAKE_CASE.test(cid)) {
        err("INVALID_CLIENT_NAME", p, `Client id "${cid}" should be snake_case.`);
      }
      if (!isRecord(cdef)) {
        err("INVALID_CLIENT", p, `Client "${cid}" must be an object.`);
        continue;
      }
      if (typeof cdef.label !== "string" || cdef.label.length === 0) {
        err("INVALID_CLIENT_FIELD", `${p}.label`, "label must be a non-empty string.");
      }
      if (!AUTH_METHODS.has(cdef.auth)) {
        err(
          "INVALID_AUTH_METHOD",
          `${p}.auth`,
          `Invalid auth method "${String(cdef.auth)}".${didYouMean(String(cdef.auth), AUTH_METHODS)}`,
        );
      }
      if (!ACTOR_KINDS.has(cdef.actor_kind)) {
        err(
          "INVALID_ACTOR_KIND",
          `${p}.actor_kind`,
          `Invalid actor_kind "${String(cdef.actor_kind)}".${didYouMean(String(cdef.actor_kind), ACTOR_KINDS)}`,
        );
      }
      if (cdef.auth === "none" && cdef.actor_kind === "anonymous") {
        anonClients.add(cid);
      } else if (cdef.auth === "none" && cdef.actor_kind !== "anonymous") {
        warn(
          "UNAUTHENTICATED_NON_ANON_CLIENT",
          p,
          `Client "${cid}" has auth: "none" with actor_kind: "${String(cdef.actor_kind)}". Use actor_kind: "anonymous" for unauthenticated clients.`,
        );
      }
      if (typeof cdef.default_exposed !== "boolean") {
        err("INVALID_CLIENT_FIELD", `${p}.default_exposed`, "default_exposed must be a boolean.");
      } else if (cdef.actor_kind === "agent" && cdef.default_exposed) {
        warn(
          "AGENT_DEFAULT_EXPOSED",
          `${p}.default_exposed`,
          `Agent client "${cid}" has default_exposed: true. Explicit opt-in is recommended.`,
        );
      }
    }
  }

  // Validate auth
  const roles = new Set<string>();
  if (!isRecord(spec.auth)) {
    err("INVALID_AUTH", "$.auth", "auth must be an object.");
  } else {
    if (!Array.isArray(spec.auth.roles) || spec.auth.roles.length === 0) {
      err("INVALID_AUTH_ROLES", "$.auth.roles", "auth.roles must be a non-empty array.");
    } else {
      checkDuplicates(spec.auth.roles, "$.auth.roles", "role");
      for (const r of spec.auth.roles) {
        if (typeof r !== "string" || r.length === 0) {
          err("INVALID_AUTH_ROLE", "$.auth.roles", "Each role must be a non-empty string.");
        } else {
          roles.add(r);
        }
      }
    }
    if (typeof spec.auth.default_role !== "string" || !roles.has(spec.auth.default_role)) {
      err(
        "INVALID_DEFAULT_ROLE",
        "$.auth.default_role",
        `default_role "${String(spec.auth.default_role)}" is not listed in auth.roles.${didYouMean(String(spec.auth.default_role), roles)}`,
      );
    }
  }
  const validExprRoles = new Set<string>([...roles]);
  if (anonClients.size > 0) validExprRoles.add("anonymous");

  // Validate enum types
  const enumNames = new Set<string>();
  if (spec.types !== undefined) {
    if (!isRecord(spec.types)) {
      err("INVALID_TYPES", "$.types", "types must be an object.");
    } else {
      for (const [tname, tdef] of Object.entries(spec.types)) {
        const p = `$.types.${tname}`;
        if (!PASCAL_CASE.test(tname)) {
          err("INVALID_TYPE_NAME", p, `Type name "${tname}" must be PascalCase.`);
        }
        enumNames.add(tname);
        if (
          !isRecord(tdef) ||
          tdef.kind !== "enum" ||
          !Array.isArray(tdef.values) ||
          tdef.values.length === 0
        ) {
          err("INVALID_ENUM_DEF", p, `Enum "${tname}" must have kind "enum" and non-empty values.`);
        } else {
          checkDuplicates(tdef.values, `${p}.values`, `enum value in "${tname}"`);
        }
      }
    }
  }

  // Validate choice_sets
  const choiceSetKeys = new Set<string>();
  if (spec.choice_sets !== undefined) {
    if (!isRecord(spec.choice_sets)) {
      err("INVALID_CHOICE_SETS", "$.choice_sets", "choice_sets must be an object.");
    } else {
      for (const [ckey, cdef] of Object.entries(spec.choice_sets)) {
        const p = `$.choice_sets.${ckey}`;
        choiceSetKeys.add(ckey);
        if (!SNAKE_CASE.test(ckey)) {
          err("INVALID_CHOICE_SET_KEY", p, `Choice set key "${ckey}" must be snake_case.`);
        }
        if (!isRecord(cdef) || cdef.key !== ckey) {
          err("INVALID_CHOICE_SET", p, `Choice set "${ckey}" must have matching key field.`);
        }
        if (isRecord(cdef) && Array.isArray(cdef.managed_by_roles)) {
          checkDuplicates(cdef.managed_by_roles, `${p}.managed_by_roles`, "role");
          for (const r of cdef.managed_by_roles) {
            if (!roles.has(r)) {
              err(
                "UNKNOWN_ROLE",
                `${p}.managed_by_roles`,
                `Role "${String(r)}" is not defined in auth.roles.${didYouMean(String(r), roles)}`,
              );
            }
          }
        }
      }
    }
  }

  const entities = isRecord(spec.entities) ? spec.entities : {};
  const entityNames = new Set(Object.keys(entities));

  const isValidFieldType = (type: string): boolean => SCALAR_TYPES.has(type) || enumNames.has(type);

  const getEntityFields = (entityName: string): Record<string, FieldDef> | undefined => {
    if (entityName === SRV_OPTION_ENTITY) return SRV_OPTION_FIELDS;
    return entities[entityName]?.fields;
  };

  const validateQueryLimits = (limits: unknown, path: string) => {
    if (limits === undefined) return;
    if (!isRecord(limits)) {
      err("INVALID_QUERY_LIMITS", path, "query_limits must be an object.");
      return;
    }
    if (limits.max_limit !== undefined) {
      if (!Number.isInteger(limits.max_limit) || (limits.max_limit as number) < 1) {
        err(
          "INVALID_QUERY_LIMITS",
          `${path}.max_limit`,
          "query_limits.max_limit must be an integer >= 1.",
        );
      }
    }
    if (limits.default_limit !== undefined) {
      if (!Number.isInteger(limits.default_limit) || (limits.default_limit as number) < 1) {
        err(
          "INVALID_QUERY_LIMITS",
          `${path}.default_limit`,
          "query_limits.default_limit must be an integer >= 1.",
        );
      }
    }
    if (
      typeof limits.default_limit === "number" &&
      typeof limits.max_limit === "number" &&
      limits.default_limit > limits.max_limit
    ) {
      err(
        "INVALID_QUERY_LIMITS",
        `${path}.default_limit`,
        `query_limits.default_limit (${limits.default_limit}) cannot exceed max_limit (${limits.max_limit}).`,
      );
    }
    if (limits.max_depth !== undefined) {
      if (!Number.isInteger(limits.max_depth) || (limits.max_depth as number) < 0) {
        err(
          "INVALID_QUERY_LIMITS",
          `${path}.max_depth`,
          "query_limits.max_depth must be an integer >= 0.",
        );
      }
    }
  };

  const validateFieldDefault = (fdef: FieldDef, path: string, compiledRegex?: RegExp) => {
    if (fdef.default === undefined) return;
    if (fdef.default === null) {
      if (!fdef.nullable) {
        err(
          "INVALID_DEFAULT_TYPE",
          `${path}.default`,
          `Default value is null, but field is not nullable.`,
        );
      }
      return;
    }
    const v = fdef.default;
    const enumDef = spec.types?.[fdef.type];
    if (enumDef) {
      if (typeof v !== "string") {
        err(
          "INVALID_DEFAULT_TYPE",
          `${path}.default`,
          `Default value for enum "${fdef.type}" must be a string, got ${typeof v}.`,
        );
      } else if (!enumDef.values.includes(v)) {
        err(
          "UNKNOWN_ENUM_VALUE",
          `${path}.default`,
          `Default value "${v}" is not a member of enum "${fdef.type}" (${enumDef.values.join(", ")}).${didYouMean(v, enumDef.values)}`,
        );
      }
      return;
    }
    switch (fdef.type) {
      case "bool":
        if (typeof v !== "boolean") {
          err(
            "INVALID_DEFAULT_TYPE",
            `${path}.default`,
            `Default value for "bool" must be a boolean, got ${typeof v}.`,
          );
        }
        break;
      case "int":
        if (typeof v !== "number" || !Number.isInteger(v)) {
          err(
            "INVALID_DEFAULT_TYPE",
            `${path}.default`,
            `Default value for "int" must be an integer, got ${JSON.stringify(v)}.`,
          );
        } else {
          if (fdef.constraints?.min !== undefined && v < fdef.constraints.min) {
            err(
              "INVALID_DEFAULT_CONSTRAINT",
              `${path}.default`,
              `Default value ${v} is less than constraints.min (${fdef.constraints.min}).`,
            );
          }
          if (fdef.constraints?.max !== undefined && v > fdef.constraints.max) {
            err(
              "INVALID_DEFAULT_CONSTRAINT",
              `${path}.default`,
              `Default value ${v} exceeds constraints.max (${fdef.constraints.max}).`,
            );
          }
        }
        break;
      case "float":
        if (typeof v !== "number" || !Number.isFinite(v)) {
          err(
            "INVALID_DEFAULT_TYPE",
            `${path}.default`,
            `Default value for "float" must be a finite number, got ${JSON.stringify(v)}.`,
          );
        } else {
          if (fdef.constraints?.min !== undefined && v < fdef.constraints.min) {
            err(
              "INVALID_DEFAULT_CONSTRAINT",
              `${path}.default`,
              `Default value ${v} is less than constraints.min (${fdef.constraints.min}).`,
            );
          }
          if (fdef.constraints?.max !== undefined && v > fdef.constraints.max) {
            err(
              "INVALID_DEFAULT_CONSTRAINT",
              `${path}.default`,
              `Default value ${v} exceeds constraints.max (${fdef.constraints.max}).`,
            );
          }
        }
        break;
      case "string":
      case "email":
      case "timestamp":
      case "uuid":
        if (typeof v !== "string") {
          err(
            "INVALID_DEFAULT_TYPE",
            `${path}.default`,
            `Default value for "${fdef.type}" must be a string, got ${typeof v}.`,
          );
        } else {
          if (fdef.constraints?.min_len !== undefined && v.length < fdef.constraints.min_len) {
            err(
              "INVALID_DEFAULT_CONSTRAINT",
              `${path}.default`,
              `Default value length (${v.length}) is less than constraints.min_len (${fdef.constraints.min_len}).`,
            );
          }
          if (fdef.constraints?.max_len !== undefined && v.length > fdef.constraints.max_len) {
            err(
              "INVALID_DEFAULT_CONSTRAINT",
              `${path}.default`,
              `Default value length (${v.length}) exceeds constraints.max_len (${fdef.constraints.max_len}).`,
            );
          }
          if (compiledRegex && !compiledRegex.test(v)) {
            err(
              "INVALID_DEFAULT_CONSTRAINT",
              `${path}.default`,
              `Default value "${v}" does not match constraints.pattern (${fdef.constraints?.pattern}).`,
            );
          }
        }
        break;
    }
  };

  const validateFieldMap = (
    fields: Record<string, FieldDef> | undefined,
    basePath: string,
    opts: { requireEntityRefs?: boolean; isEntity?: boolean } = {},
  ) => {
    if (!fields) return;
    for (const [fname, fdef] of Object.entries(fields)) {
      const p = `${basePath}.${fname}`;
      if (!SNAKE_CASE.test(fname)) {
        err("INVALID_FIELD_NAME", p, `Field name "${fname}" must be snake_case.`);
      }
      if (!isRecord(fdef) || typeof fdef.type !== "string") {
        err("INVALID_FIELD_DEF", p, `Field "${fname}" must have a string type.`);
        continue;
      }
      if (opts.isEntity && fdef.array === true) {
        err(
          "ARRAY_NOT_ALLOWED_ON_ENTITY",
          `${p}.array`,
          `Array fields are not allowed on entity "${basePath}". Use a normalized child entity with has_many relation or type "json".`,
        );
      }
      if (!isValidFieldType(fdef.type)) {
        err(
          "UNKNOWN_TYPE",
          `${p}.type`,
          `Unknown field type "${fdef.type}". Expected a scalar type or declared enum.${didYouMean(fdef.type, [...SCALAR_TYPES, ...enumNames])}`,
        );
      }
      if (fdef.references !== undefined) {
        if (!isRecord(fdef.references)) {
          err("INVALID_REFERENCE", `${p}.references`, "references must be an object.");
        } else {
          const refTarget = fdef.references.entity;
          if (refTarget !== SRV_OPTION_ENTITY && !entityNames.has(refTarget)) {
            err(
              "UNKNOWN_REF_ENTITY",
              `${p}.references.entity`,
              `Referenced entity "${String(refTarget)}" does not exist.${didYouMean(String(refTarget), entityNames)}`,
            );
          } else if (opts.requireEntityRefs !== false) {
            const targetFields = getEntityFields(refTarget);
            if (targetFields && !(fdef.references.field in targetFields)) {
              err(
                "UNKNOWN_REF_FIELD",
                `${p}.references.field`,
                `Referenced field "${fdef.references.field}" does not exist on "${refTarget}".${didYouMean(fdef.references.field, Object.keys(targetFields))}`,
              );
            }
          }
        }
      }
      if (fdef.choice_set !== undefined) {
        if (!choiceSetKeys.has(fdef.choice_set)) {
          err(
            "UNKNOWN_CHOICE_SET",
            `${p}.choice_set`,
            `Choice set "${fdef.choice_set}" is not declared in choice_sets.${didYouMean(fdef.choice_set, choiceSetKeys)}`,
          );
        }
        if (fdef.type !== "uuid") {
          err(
            "INVALID_CHOICE_SET_FIELD_TYPE",
            `${p}.type`,
            `Field "${fname}" uses choice_set "${fdef.choice_set}" and must have type "uuid" (got "${fdef.type}").`,
          );
        }
      }
      let compiledRegex: RegExp | undefined;
      if (fdef.constraints !== undefined) {
        const hasNumericConstraint =
          fdef.constraints.min !== undefined || fdef.constraints.max !== undefined;
        const hasStringConstraint =
          fdef.constraints.min_len !== undefined ||
          fdef.constraints.max_len !== undefined ||
          fdef.constraints.pattern !== undefined;
        if (hasNumericConstraint && fdef.type !== "int" && fdef.type !== "float") {
          err(
            "INCOMPATIBLE_FIELD_CONSTRAINT",
            `${p}.constraints`,
            `Numeric constraints (min/max) are only valid on "int" or "float" fields, got "${fdef.type}".${fdef.type === "string" || fdef.type === "email" ? " Use .length(min, max) (min_len/max_len) for string lengths." : ""}`,
          );
        }
        if (hasStringConstraint && fdef.type !== "string" && fdef.type !== "email") {
          err(
            "INCOMPATIBLE_FIELD_CONSTRAINT",
            `${p}.constraints`,
            `String constraints (min_len/max_len/pattern) are only valid on "string" or "email" fields, got "${fdef.type}".`,
          );
        }
        if (
          (fdef.constraints.min_len !== undefined && fdef.constraints.min_len < 0) ||
          (fdef.constraints.max_len !== undefined && fdef.constraints.max_len < 0)
        ) {
          err(
            "INVALID_CONSTRAINT_RANGE",
            `${p}.constraints`,
            "constraints.min_len and constraints.max_len must be >= 0.",
          );
        }
        if (
          fdef.constraints.min !== undefined &&
          fdef.constraints.max !== undefined &&
          fdef.constraints.min > fdef.constraints.max
        ) {
          err(
            "INVALID_CONSTRAINT_RANGE",
            `${p}.constraints`,
            `constraints.min (${fdef.constraints.min}) cannot exceed constraints.max (${fdef.constraints.max}).`,
          );
        }
        if (
          fdef.constraints.min_len !== undefined &&
          fdef.constraints.max_len !== undefined &&
          fdef.constraints.min_len > fdef.constraints.max_len
        ) {
          err(
            "INVALID_CONSTRAINT_RANGE",
            `${p}.constraints`,
            `constraints.min_len (${fdef.constraints.min_len}) cannot exceed constraints.max_len (${fdef.constraints.max_len}).`,
          );
        }
        if (fdef.constraints.pattern !== undefined) {
          try {
            compiledRegex = new RegExp(fdef.constraints.pattern);
          } catch {
            err(
              "INVALID_REGEX",
              `${p}.constraints.pattern`,
              `Invalid regex pattern "${fdef.constraints.pattern}".`,
            );
          }
        }
      }
      if (isValidFieldType(fdef.type)) {
        validateFieldDefault(fdef, p, compiledRegex);
      }
    }
  };

  const resolveRelationPath = (
    startEntity: EntityDef,
    relationPath: string,
    path: string,
  ): { fields: Record<string, FieldDef>; entity?: EntityDef } | undefined => {
    const parts = relationPath.split(".");
    let curEntity: EntityDef | undefined = startEntity;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (!curEntity) {
        err(
          "INVALID_RELATION_HOP",
          path,
          `Cannot traverse relation "${part}" from non-entity target.`,
        );
        return undefined;
      }
      const rel: NonNullable<EntityDef["relations"]>[string] | undefined =
        curEntity.relations?.[part];
      if (!rel) {
        err(
          "UNKNOWN_RELATION",
          path,
          `Relation "${part}" in "${relationPath}" does not exist.${didYouMean(part, Object.keys(curEntity.relations ?? {}))}`,
        );
        return undefined;
      }
      if (rel.target === SRV_OPTION_ENTITY) {
        if (i < parts.length - 1) {
          err(
            "INVALID_RELATION_HOP",
            path,
            `Cannot traverse past "${part}" because it targets built-in ${SRV_OPTION_ENTITY}.`,
          );
          return undefined;
        }
        return { fields: SRV_OPTION_FIELDS };
      }
      curEntity = entities[rel.target];
      if (!curEntity) {
        err(
          "UNKNOWN_RELATION_TARGET",
          path,
          `Relation target "${rel.target}" does not exist.${didYouMean(rel.target, entityNames)}`,
        );
        return undefined;
      }
    }
    return curEntity ? { fields: curEntity.fields, entity: curEntity } : undefined;
  };

  const validateVarPath = (varPath: string, scope: ExprScope, path: string) => {
    const dot = varPath.indexOf(".");
    if (dot === -1) {
      err("INVALID_VAR_PATH", path, `Variable path "${varPath}" must be root.field.`);
      return;
    }
    const root = varPath.slice(0, dot);
    const rest = varPath.slice(dot + 1);

    if (root === "actor") {
      if (!scope.allowActor) {
        err("VAR_OUT_OF_SCOPE", path, `"actor.*" is not allowed in this expression scope.`);
      } else if (!ACTOR_FIELDS.has(rest)) {
        err(
          "UNKNOWN_ACTOR_FIELD",
          path,
          `Unknown actor field "${rest}". Allowed: id, role, kind.${didYouMean(rest, ACTOR_FIELDS)}`,
        );
      }
      return;
    }
    if (root === "row") {
      if (!scope.allowRow || !scope.baseEntity) {
        err("VAR_OUT_OF_SCOPE", path, `"row.*" is not allowed in this expression scope.`);
      } else if (!(rest in scope.baseEntity.fields)) {
        const extraHint =
          rest === "created_by_id"
            ? ' (Entity has no "created_by_id" — did you set track_creator: false? Pass an explicit field to allow.owner("...").)'
            : "";
        err(
          "UNKNOWN_FIELD",
          path,
          `Field "${rest}" does not exist on entity.${didYouMean(rest, Object.keys(scope.baseEntity.fields))}${extraHint}`,
        );
      }
      return;
    }
    if (root === "param") {
      if (!scope.params) {
        err("VAR_OUT_OF_SCOPE", path, `"param.*" is not allowed in this expression scope.`);
      } else if (!(rest in scope.params)) {
        err(
          "UNKNOWN_PARAM",
          path,
          `Parameter "${rest}" is not declared on view.${didYouMean(rest, Object.keys(scope.params))}`,
        );
      }
      return;
    }
    if (root === "input") {
      if (!scope.input) {
        err("VAR_OUT_OF_SCOPE", path, `"input.*" is not allowed in this expression scope.`);
      } else if (!(rest in scope.input)) {
        err(
          "UNKNOWN_INPUT_FIELD",
          path,
          `Input field "${rest}" is not declared on command.${didYouMean(rest, Object.keys(scope.input))}`,
        );
      }
      return;
    }
    if (root === "target") {
      if (!scope.target) {
        const hint =
          scope.contextLabel === "command.access"
            ? " (Declare command.target to use target.*, allow.owner(), or allow.self() in command.access.)"
            : "";
        err("VAR_OUT_OF_SCOPE", path, `"target.*" is not allowed in this expression scope.${hint}`);
      } else if (!(rest in scope.target.entity.fields)) {
        const extraHint =
          rest === "created_by_id"
            ? ' (Target entity has no "created_by_id" — did you set track_creator: false? Pass an explicit field to allow.owner("...").)'
            : "";
        err(
          "UNKNOWN_TARGET_FIELD",
          path,
          `Field "${rest}" does not exist on target entity "${scope.target.entity.table}".${didYouMean(rest, Object.keys(scope.target.entity.fields))}${extraHint}`,
        );
      }
      return;
    }
    if (root === "loaded" && scope.target) {
      const subDot = rest.indexOf(".");
      const loadedName = subDot === -1 ? rest : rest.slice(0, subDot);
      const fieldName = subDot === -1 ? "" : rest.slice(subDot + 1);
      if (loadedName !== scope.target.name) {
        err(
          "UNKNOWN_LOADED_TARGET",
          path,
          `Unknown loaded target "${loadedName}". Declared target is "${scope.target.name}".`,
        );
      } else if (!(fieldName in scope.target.entity.fields)) {
        err(
          "UNKNOWN_TARGET_FIELD",
          path,
          `Field "${fieldName}" does not exist on target "${loadedName}".${didYouMean(fieldName, Object.keys(scope.target.entity.fields))}`,
        );
      }
      return;
    }
    const aliasFields = scope.aliases.get(root);
    if (aliasFields) {
      if (!(rest in aliasFields)) {
        err(
          "UNKNOWN_ALIAS_FIELD",
          path,
          `Field "${rest}" does not exist on alias "${root}".${didYouMean(rest, Object.keys(aliasFields))}`,
        );
      }
      return;
    }
    const availableRoots = [
      ...(scope.allowActor ? ["actor"] : []),
      ...(scope.allowRow ? ["row"] : []),
      ...(scope.params ? ["param"] : []),
      ...(scope.input ? ["input"] : []),
      ...(scope.target ? ["target", "loaded"] : []),
      ...scope.aliases.keys(),
    ];
    err(
      "UNKNOWN_VAR_ROOT",
      path,
      `Unknown variable root "${root}" in "${varPath}".${didYouMean(root, availableRoots)}`,
    );
  };

  const inferExprType = (expr: unknown, scope: ExprScope): InferredType => {
    if (!isRecord(expr)) return { type: "unknown" };
    if ("lit" in expr) {
      const v = expr.lit;
      if (v === null) return { type: "null" };
      if (typeof v === "boolean") return { type: "bool" };
      if (typeof v === "number") return { type: Number.isInteger(v) ? "int" : "float" };
      if (typeof v === "string") return { type: "string" };
      if (Array.isArray(v)) return { type: "array", array: true };
      return { type: "unknown" };
    }
    if ("var" in expr && typeof expr.var === "string") {
      const dot = expr.var.indexOf(".");
      if (dot === -1) return { type: "unknown" };
      const root = expr.var.slice(0, dot);
      const rest = expr.var.slice(dot + 1);
      if (root === "actor") {
        if (rest === "id") return { type: "uuid" };
        if (rest === "role") return { type: "__actor_role__" };
        if (rest === "kind") return { type: "__actor_kind__" };
        return { type: "unknown" };
      }
      if (root === "row" && scope.baseEntity) {
        const f = scope.baseEntity.fields[rest];
        return f ? { type: f.type, array: f.array } : { type: "unknown" };
      }
      if (root === "param" && scope.params) {
        const f = scope.params[rest];
        return f ? { type: f.type, array: f.array } : { type: "unknown" };
      }
      if (root === "input" && scope.input) {
        const f = scope.input[rest];
        return f ? { type: f.type, array: f.array } : { type: "unknown" };
      }
      if (root === "target" && scope.target) {
        const f = scope.target.entity.fields[rest];
        return f ? { type: f.type, array: f.array } : { type: "unknown" };
      }
      if (root === "loaded" && scope.target) {
        const subDot = rest.indexOf(".");
        const field = subDot === -1 ? "" : rest.slice(subDot + 1);
        const f = scope.target.entity.fields[field];
        return f ? { type: f.type, array: f.array } : { type: "unknown" };
      }
      const af = scope.aliases.get(root);
      if (af && rest in af) {
        return { type: af[rest]!.type, array: af[rest]!.array };
      }
    }
    return { type: "unknown" };
  };

  const checkLiteralDomainForVar = (
    varType: InferredType,
    litValue: unknown,
    path: string,
    isInOp: boolean,
  ) => {
    const vals = isInOp && Array.isArray(litValue) ? litValue : [litValue];
    if (varType.type === "__actor_role__") {
      for (const v of vals) {
        if (typeof v === "string" && !validExprRoles.has(v)) {
          err(
            "UNKNOWN_ROLE",
            path,
            `Role "${v}" is not declared in auth.roles (${[...roles].join(", ")}).${didYouMean(v, validExprRoles)}`,
          );
        }
      }
      return;
    }
    if (varType.type === "__actor_kind__") {
      for (const v of vals) {
        if (typeof v === "string" && !ACTOR_KINDS.has(v)) {
          err(
            "UNKNOWN_ACTOR_KIND",
            path,
            `Actor kind "${v}" is invalid. Allowed: ${[...ACTOR_KINDS].join(", ")}.${didYouMean(v, ACTOR_KINDS)}`,
          );
        }
      }
      return;
    }
    const enumDef = spec.types?.[varType.type];
    if (enumDef) {
      for (const v of vals) {
        if (typeof v === "string" && !enumDef.values.includes(v)) {
          err(
            "UNKNOWN_ENUM_VALUE",
            path,
            `Value "${v}" is not a member of enum "${varType.type}" (${enumDef.values.join(", ")}).${didYouMean(v, enumDef.values)}`,
          );
        }
      }
    }
  };

  const validateExpr = (expr: unknown, scope: ExprScope, path: string) => {
    if (!isRecord(expr)) {
      err("INVALID_EXPR", path, "Expression node must be an object.");
      return;
    }
    if ("lit" in expr) {
      if (Object.keys(expr).length !== 1) {
        err("INVALID_EXPR_LIT", path, "Literal node must only contain 'lit'.");
      }
      const v = expr.lit;
      if (
        v !== null &&
        typeof v !== "string" &&
        typeof v !== "number" &&
        typeof v !== "boolean" &&
        !Array.isArray(v)
      ) {
        err("INVALID_LITERAL_VALUE", path, "Literal value must be a scalar or array of scalars.");
      } else if (typeof v === "string" && scope.aliases.size > 0) {
        const dot = v.indexOf(".");
        if (dot > 0) {
          const maybeAlias = v.slice(0, dot);
          const maybeField = v.slice(dot + 1);
          const af = scope.aliases.get(maybeAlias);
          if (af && maybeField in af) {
            err(
              "LIKELY_UNBOUND_ALIAS_LITERAL",
              path,
              `String literal "${v}" matches active exists alias "${maybeAlias}.${maybeField}". Use the callback form e.exists(rel, "${maybeAlias}", (${maybeAlias}) => ...) or e.col("${maybeAlias}", "${maybeField}").`,
            );
          }
        }
      }
      return;
    }
    if ("var" in expr) {
      if (typeof expr.var !== "string") {
        err("INVALID_EXPR_VAR", path, "Variable node must have a string 'var' property.");
      } else {
        validateVarPath(expr.var, scope, path);
      }
      return;
    }
    const op = expr.op;
    if (op === "and" || op === "or") {
      if (!Array.isArray(expr.args) || expr.args.length === 0) {
        err("INVALID_EXPR_LOGIC", path, `"${op}" requires a non-empty args array.`);
        return;
      }
      expr.args.forEach((arg, idx) => {
        validateExpr(arg, scope, `${path}.args[${idx}]`);
      });
      return;
    }
    if (op === "not" || op === "is_null") {
      if (!("arg" in expr)) {
        err("INVALID_EXPR_UNARY", path, `"${op}" requires an "arg" property.`);
        return;
      }
      validateExpr(expr.arg, scope, `${path}.arg`);
      return;
    }
    if (typeof op === "string" && CMP_OPS.has(op)) {
      if (!("left" in expr) || !("right" in expr)) {
        err("INVALID_EXPR_CMP", path, `"${op}" requires "left" and "right" properties.`);
        return;
      }
      validateExpr(expr.left, scope, `${path}.left`);
      validateExpr(expr.right, scope, `${path}.right`);

      const lt = inferExprType(expr.left, scope);
      const rt = inferExprType(expr.right, scope);

      if (op === "in") {
        const rightIsArray =
          (isRecord(expr.right) && "lit" in expr.right && Array.isArray(expr.right.lit)) ||
          rt.array === true;
        if (!rightIsArray && rt.type !== "unknown") {
          err(
            "INVALID_IN_RIGHT_OPERAND",
            `${path}.right`,
            `"in" right operand must be an array literal or an array: true variable.`,
          );
        }
        if (isRecord(expr.right) && "lit" in expr.right && Array.isArray(expr.right.lit)) {
          checkLiteralDomainForVar(lt, expr.right.lit, `${path}.right`, true);
        }
      } else if (op === "contains" || op === "starts_with") {
        if (lt.type !== "unknown" && lt.type !== "string" && lt.type !== "email") {
          err(
            "INVALID_STRING_OP",
            `${path}.left`,
            `"${op}" requires a string or email left operand (got "${lt.type}").`,
          );
        }
        if (rt.type !== "unknown" && rt.type !== "string" && rt.type !== "email") {
          err(
            "INVALID_STRING_OP",
            `${path}.right`,
            `"${op}" requires a string right operand (got "${rt.type}").`,
          );
        }
      } else if (op === "lt" || op === "lte" || op === "gt" || op === "gte") {
        if (lt.type !== "unknown" && lt.type !== "null" && !ORDERABLE_TYPES.has(lt.type)) {
          err(
            "INVALID_ORDERING_TYPE",
            `${path}.left`,
            `Operator "${op}" cannot be used on type "${lt.type}".`,
          );
        }
        if (rt.type !== "unknown" && rt.type !== "null" && !ORDERABLE_TYPES.has(rt.type)) {
          err(
            "INVALID_ORDERING_TYPE",
            `${path}.right`,
            `Operator "${op}" cannot be used on type "${rt.type}".`,
          );
        }
        if (!typesCompatible(lt.type, rt.type, enumNames)) {
          err(
            "TYPE_MISMATCH",
            path,
            `Cannot compare "${lt.type}" with "${rt.type}" using "${op}".`,
          );
        }
      } else {
        // eq / neq
        if (!typesCompatible(lt.type, rt.type, enumNames)) {
          err(
            "TYPE_MISMATCH",
            path,
            `Cannot compare "${lt.type}" with "${rt.type}" using "${op}".`,
          );
        }
        if (isRecord(expr.right) && "lit" in expr.right) {
          checkLiteralDomainForVar(lt, expr.right.lit, `${path}.right`, false);
        }
        if (isRecord(expr.left) && "lit" in expr.left) {
          checkLiteralDomainForVar(rt, expr.left.lit, `${path}.left`, false);
        }
      }
      return;
    }
    if (op === "exists") {
      if (scope.allowExists === false) {
        err(
          "EXISTS_NOT_ALLOWED_IN_VIEW_ACCESS",
          path,
          `"exists" is not allowed in view.access. Move row-level relation checks to view.row_scope or entity.visibility.row.`,
        );
        return;
      }
      if (
        typeof expr.relation !== "string" ||
        typeof expr.alias !== "string" ||
        !("where" in expr)
      ) {
        err("INVALID_EXPR_EXISTS", path, `"exists" requires relation, alias, and where.`);
        return;
      }
      if (scope.aliases.has(expr.alias)) {
        err(
          "DUPLICATE_EXISTS_ALIAS",
          `${path}.alias`,
          `Alias "${expr.alias}" is already in scope. Choose a unique alias name for nested exists.`,
        );
        return;
      }
      let startEntity: EntityDef | undefined;
      if (typeof expr.root === "string") {
        if (expr.root === "row") {
          startEntity = scope.baseEntity;
        } else if (
          expr.root === "target" ||
          (scope.target && expr.root === `loaded.${scope.target.name}`)
        ) {
          startEntity = scope.target?.entity;
        } else if (scope.aliasEntities.has(expr.root)) {
          startEntity = scope.aliasEntities.get(expr.root);
        } else {
          err("UNKNOWN_EXISTS_ROOT", `${path}.root`, `Invalid exists root "${expr.root}".`);
          return;
        }
      } else {
        startEntity = scope.baseEntity ?? scope.target?.entity;
      }
      if (!startEntity) {
        err("EXISTS_NO_BASE_ENTITY", path, `"exists" cannot be used without an entity in scope.`);
        return;
      }
      const resolved = resolveRelationPath(startEntity, expr.relation, `${path}.relation`);
      if (resolved) {
        const childAliases = new Map(scope.aliases);
        childAliases.set(expr.alias, resolved.fields);
        const childAliasEntities = new Map(scope.aliasEntities);
        if (resolved.entity) {
          childAliasEntities.set(expr.alias, resolved.entity);
        }
        validateExpr(
          expr.where,
          { ...scope, aliases: childAliases, aliasEntities: childAliasEntities },
          `${path}.where`,
        );
      }
      return;
    }
    err("UNKNOWN_EXPR_OP", path, `Unknown expression node / operator: ${JSON.stringify(expr)}.`);
  };

  const validatePolicy = (policy: unknown, scope: ExprScope, path: string, warnEmpty = false) => {
    if (!isRecord(policy)) {
      err("INVALID_POLICY", path, "Policy must be an object with permit and forbid arrays.");
      return;
    }
    if (!Array.isArray(policy.permit)) {
      err("INVALID_POLICY_PERMIT", `${path}.permit`, "policy.permit must be an array.");
    } else {
      if (warnEmpty && policy.permit.length === 0) {
        warn(
          "EMPTY_PERMIT_POLICY",
          `${path}.permit`,
          "Empty permit array means default-deny (no rows will ever be visible).",
        );
      }
      policy.permit.forEach((ex, i) => {
        validateExpr(ex, scope, `${path}.permit[${i}]`);
      });
    }
    if (!Array.isArray(policy.forbid)) {
      err("INVALID_POLICY_FORBID", `${path}.forbid`, "policy.forbid must be an array.");
    } else {
      policy.forbid.forEach((ex, i) => {
        validateExpr(ex, scope, `${path}.forbid[${i}]`);
      });
    }
  };

  // Validate entities
  const tableToEntity = new Map<string, string>();
  if (!isRecord(spec.entities) || Object.keys(spec.entities).length === 0) {
    err("INVALID_ENTITIES", "$.entities", "entities must be a non-empty object.");
  } else {
    for (const [ename, edef] of Object.entries(entities)) {
      const p = `$.entities.${ename}`;
      if (!PASCAL_CASE.test(ename)) {
        err("INVALID_ENTITY_NAME", p, `Entity name "${ename}" must be PascalCase.`);
      }
      if (!isRecord(edef) || !isRecord(edef.fields)) {
        err("INVALID_ENTITY", p, `Entity "${ename}" must have fields object.`);
        continue;
      }
      if (typeof edef.table !== "string" || !SNAKE_CASE.test(edef.table)) {
        err(
          "INVALID_TABLE_NAME",
          `${p}.table`,
          `Table name "${String(edef.table)}" must be snake_case.`,
        );
      } else if (tableToEntity.has(edef.table)) {
        err(
          "DUPLICATE_TABLE_NAME",
          `${p}.table`,
          `Table name "${edef.table}" is already used by entity "${tableToEntity.get(edef.table)}".`,
        );
      } else {
        tableToEntity.set(edef.table, ename);
      }

      validateFieldMap(edef.fields, `${p}.fields`, { isEntity: true });
      validateQueryLimits(edef.query_limits, `${p}.query_limits`);

      // Exactly one primary key
      const pkFields = Object.entries(edef.fields).filter(([, f]) => f.primary === true);
      if (pkFields.length !== 1) {
        err(
          "INVALID_PRIMARY_KEY_COUNT",
          `${p}.fields`,
          `Entity "${ename}" must have exactly 1 primary key field (found ${pkFields.length}).`,
        );
      }
      const pkName = pkFields[0]?.[0];

      // Relations
      const belongsToFks = new Set<string>();
      if (edef.relations !== undefined) {
        for (const [rname, rdef] of Object.entries(edef.relations)) {
          const rp = `${p}.relations.${rname}`;
          if (!SNAKE_CASE.test(rname)) {
            err("INVALID_RELATION_NAME", rp, `Relation name "${rname}" must be snake_case.`);
          }
          if (rdef.target !== SRV_OPTION_ENTITY && !entityNames.has(rdef.target)) {
            err(
              "UNKNOWN_RELATION_TARGET",
              `${rp}.target`,
              `Relation "${rname}" targets unknown entity "${rdef.target}".${didYouMean(rdef.target, entityNames)}`,
            );
          }
          if (rdef.kind === "belongs_to") {
            belongsToFks.add(rdef.foreign_key);
            const fkField = edef.fields[rdef.foreign_key];
            if (!fkField) {
              err(
                "UNKNOWN_FOREIGN_KEY",
                `${rp}.foreign_key`,
                `belongs_to relation "${rname}" references missing foreign_key "${rdef.foreign_key}" on "${ename}".${didYouMean(rdef.foreign_key, Object.keys(edef.fields))}`,
              );
            } else if (rdef.on_delete === "set_null" && fkField.nullable !== true) {
              err(
                "INVALID_ON_DELETE_SET_NULL",
                `${rp}.on_delete`,
                `Relation "${rname}" uses on_delete: "set_null", but foreign key "${rdef.foreign_key}" is not nullable. Add .optional()/.nullable() or use "cascade"/"restrict".`,
              );
            }
          }
          if (rdef.kind === "has_many") {
            const targetFields = getEntityFields(rdef.target);
            if (targetFields && !(rdef.foreign_key in targetFields)) {
              err(
                "UNKNOWN_FOREIGN_KEY",
                `${rp}.foreign_key`,
                `has_many relation "${rname}" references missing foreign_key "${rdef.foreign_key}" on "${rdef.target}".${didYouMean(rdef.foreign_key, Object.keys(targetFields))}`,
              );
            } else if (targetFields) {
              const targetFk = targetFields[rdef.foreign_key];
              if (targetFk?.references && targetFk.references.entity !== ename) {
                err(
                  "HAS_MANY_FK_MISMATCH",
                  `${rp}.foreign_key`,
                  `has_many relation "${rname}" targets "${rdef.target}.${rdef.foreign_key}", which references "${targetFk.references.entity}" instead of "${ename}".`,
                );
              }
            }
          }
          if (rdef.choice_set !== undefined && !choiceSetKeys.has(rdef.choice_set)) {
            err(
              "UNKNOWN_CHOICE_SET",
              `${rp}.choice_set`,
              `Relation "${rname}" references unknown choice_set "${rdef.choice_set}".${didYouMean(rdef.choice_set, choiceSetKeys)}`,
            );
          }
        }
      }

      // Warn on FK fields missing an automatic belongs_to relation (typically missing _id suffix)
      for (const [fname, fdef] of Object.entries(edef.fields)) {
        if (isRecord(fdef) && fdef.references && !belongsToFks.has(fname)) {
          warn(
            "FK_MISSING_ID_SUFFIX",
            `${p}.fields.${fname}`,
            `Foreign key field "${fname}" has no matching belongs_to relation. Name foreign keys "<name>_id" to synthesize relation "<name>".`,
          );
        }
      }

      // Indexes
      if (edef.indexes !== undefined) {
        edef.indexes.forEach((idx, i) => {
          for (const fname of idx.fields) {
            if (!(fname in edef.fields)) {
              err(
                "UNKNOWN_INDEX_FIELD",
                `${p}.indexes[${i}].fields`,
                `Index field "${fname}" does not exist on entity "${ename}".${didYouMean(fname, Object.keys(edef.fields))}`,
              );
            }
          }
        });
      }

      // Invariants
      if (edef.invariants !== undefined) {
        for (const [iname, invExpr] of Object.entries(edef.invariants)) {
          if (exprContainsExists(invExpr)) {
            err(
              "INVARIANT_EXISTS_NOT_ALLOWED",
              `${p}.invariants.${iname}`,
              `Entity invariant "${iname}" cannot use "exists" because invariants compile to row-level DB CHECK constraints.`,
            );
          }
          validateExpr(
            invExpr,
            {
              baseEntity: edef,
              allowRow: true,
              allowActor: false,
              aliases: new Map(),
              aliasEntities: new Map(),
            },
            `${p}.invariants.${iname}`,
          );
        }
      }

      // Visibility
      if (!isRecord(edef.visibility)) {
        err("MISSING_VISIBILITY", `${p}.visibility`, `Entity "${ename}" must declare visibility.`);
      } else {
        const visScope: ExprScope = {
          baseEntity: edef,
          allowRow: true,
          allowActor: true,
          aliases: new Map(),
          aliasEntities: new Map(),
        };
        validatePolicy(edef.visibility.row, visScope, `${p}.visibility.row`, true);
        if (edef.visibility.fields !== undefined) {
          for (const [fname, fpol] of Object.entries(edef.visibility.fields)) {
            if (!(fname in edef.fields)) {
              err(
                "UNKNOWN_VISIBILITY_FIELD",
                `${p}.visibility.fields.${fname}`,
                `Field policy targets unknown field "${fname}" on "${ename}".${didYouMean(fname, Object.keys(edef.fields))}`,
              );
            } else if (fname === pkName) {
              warn(
                "PROTECTED_PRIMARY_KEY",
                `${p}.visibility.fields.${fname}`,
                `Field policy hides primary key "${fname}" on "${ename}". Primary keys should normally remain visible for row identity and includes.`,
              );
            }
            validatePolicy(fpol, visScope, `${p}.visibility.fields.${fname}`);
          }
        }
      }
    }

    // Circular non-nullable FK cycle detection (3-color O(V+E) DFS)
    const reportedCycles = new Set<string>();
    const color = new Map<string, 0 | 1 | 2>();
    const stack: string[] = [];
    const edgeLabels: string[] = [];
    const dfs = (current: string) => {
      color.set(current, 1);
      stack.push(current);
      const ent = entities[current];
      if (isRecord(ent) && isRecord(ent.fields)) {
        for (const [fname, fdef] of Object.entries(ent.fields)) {
          if (!isRecord(fdef) || !fdef.references || fdef.nullable === true) continue;
          const target = fdef.references.entity;
          if (target === SRV_OPTION_ENTITY || !(target in entities)) continue;
          const edge = `${current}.${fname}`;
          const targetColor = color.get(target) ?? 0;
          if (targetColor === 1) {
            const idx = stack.indexOf(target);
            const cycle = `${[...edgeLabels.slice(idx), edge].join(" -> ")} -> ${target}`;
            const key = [...edgeLabels.slice(idx), edge].sort().join("|");
            if (!reportedCycles.has(key)) {
              reportedCycles.add(key);
              err(
                "CIRCULAR_REQUIRED_FK",
                `$.entities.${current}.fields.${fname}`,
                `Circular non-nullable foreign key cycle detected: ${cycle}. Make at least one FK .optional()/.nullable().`,
              );
            }
          } else if (targetColor === 0) {
            edgeLabels.push(edge);
            dfs(target);
            edgeLabels.pop();
          }
        }
      }
      stack.pop();
      color.set(current, 2);
    };
    for (const ename of Object.keys(entities).sort()) {
      if ((color.get(ename) ?? 0) === 0) {
        dfs(ename);
      }
    }
  }

  // Recursive view include validator
  const validateInclude = (
    sourceEntity: EntityDef,
    includes: Record<string, ViewIncludeDef> | undefined,
    basePath: string,
  ) => {
    if (!includes) return;
    for (const [relName, incDef] of Object.entries(includes)) {
      const ip = `${basePath}.${relName}`;
      const rel = sourceEntity.relations?.[relName];
      if (!rel) {
        err(
          "UNKNOWN_INCLUDE_RELATION",
          ip,
          `Include relation "${relName}" does not exist.${didYouMean(relName, Object.keys(sourceEntity.relations ?? {}))}`,
        );
        continue;
      }
      const targetFields = getEntityFields(rel.target);
      if (!targetFields) {
        err(
          "UNKNOWN_RELATION_TARGET",
          ip,
          `Include target "${rel.target}" does not exist.${didYouMean(rel.target, entityNames)}`,
        );
        continue;
      }
      if (!Array.isArray(incDef.fields) || incDef.fields.length === 0) {
        err(
          "INVALID_INCLUDE_FIELDS",
          `${ip}.fields`,
          `Include "${relName}" must list at least one field.`,
        );
      } else {
        checkDuplicates(incDef.fields, `${ip}.fields`, "include field");
        for (const f of incDef.fields) {
          if (!(f in targetFields)) {
            err(
              "UNKNOWN_INCLUDE_FIELD",
              `${ip}.fields`,
              `Include field "${f}" does not exist on "${rel.target}".${didYouMean(f, Object.keys(targetFields))}`,
            );
          }
        }
      }
      if (incDef.limit !== undefined) {
        if (!Number.isInteger(incDef.limit) || incDef.limit < 1) {
          err(
            "INVALID_INCLUDE_LIMIT",
            `${ip}.limit`,
            `Include "${relName}" limit must be an integer >= 1.`,
          );
        } else if (rel.kind === "belongs_to") {
          warn(
            "LIMIT_ON_BELONGS_TO",
            `${ip}.limit`,
            `Include "${relName}" is belongs_to; limit only applies to has_many relations.`,
          );
        }
      }
      if (incDef.sort_by !== undefined) {
        if (!Array.isArray(incDef.sort_by)) {
          err(
            "UNKNOWN_INCLUDE_SORT_FIELD",
            `${ip}.sort_by`,
            `Include "${relName}" sort_by must be an array.`,
          );
        } else {
          for (const s of incDef.sort_by) {
            if (!isRecord(s) || !(s.field in targetFields)) {
              err(
                "UNKNOWN_INCLUDE_SORT_FIELD",
                `${ip}.sort_by`,
                `Include "${relName}" sort_by field "${String(s?.field)}" does not exist on "${rel.target}".${didYouMean(String(s?.field ?? ""), Object.keys(targetFields))}`,
              );
            } else if (targetFields[s.field]?.type === "json") {
              err(
                "UNSORTABLE_FIELD_TYPE",
                `${ip}.sort_by`,
                `Cannot sort include "${relName}" by json field "${s.field}".`,
              );
            } else if (s.dir !== "asc" && s.dir !== "desc") {
              err(
                "UNKNOWN_INCLUDE_SORT_FIELD",
                `${ip}.sort_by`,
                `Include "${relName}" sort_by dir must be "asc" or "desc".`,
              );
            }
          }
        }
      }
      if (incDef.include !== undefined) {
        const targetEntity = rel.target === SRV_OPTION_ENTITY ? undefined : entities[rel.target];
        if (!targetEntity) {
          err(
            "INVALID_NESTED_INCLUDE",
            `${ip}.include`,
            `Cannot nest includes inside "${rel.target}".`,
          );
        } else {
          validateInclude(targetEntity, incDef.include, `${ip}.include`);
        }
      }
    }
  };

  // Validate views
  const viewNames = new Set<string>();
  if (isRecord(spec.views)) {
    for (const [vname, vdef] of Object.entries(spec.views)) {
      const p = `$.views.${vname}`;
      viewNames.add(vname);
      if (!CAMEL_CASE.test(vname)) {
        err("INVALID_VIEW_NAME", p, `View name "${vname}" must be camelCase.`);
      }
      const fromEntity = entities[vdef.from];
      if (!fromEntity) {
        err(
          "UNKNOWN_VIEW_ENTITY",
          `${p}.from`,
          `View "${vname}" references unknown entity "${vdef.from}".${didYouMean(vdef.from, entityNames)}`,
        );
        continue;
      }
      let hasAnonClient = false;
      if (!Array.isArray(vdef.clients)) {
        err("INVALID_VIEW_CLIENTS", `${p}.clients`, "view.clients must be an array.");
      } else {
        checkDuplicates(vdef.clients, `${p}.clients`, "client");
        if (vdef.clients.length === 0) {
          warn(
            "EMPTY_CLIENTS",
            `${p}.clients`,
            `View "${vname}" exposes no clients and can never be called.`,
          );
        }
        for (const cid of vdef.clients) {
          if (!clientIds.has(cid)) {
            err(
              "UNKNOWN_CLIENT",
              `${p}.clients`,
              `Unknown client "${cid}" in view "${vname}".${didYouMean(cid, clientIds)}`,
            );
          } else if (anonClients.has(cid)) {
            hasAnonClient = true;
          }
        }
      }
      validateQueryLimits(vdef.query_limits, `${p}.query_limits`);
      const maxDepth = vdef.query_limits?.max_depth ?? fromEntity.query_limits?.max_depth ?? 2;
      const actualDepth = getIncludeDepth(vdef.include);
      if (actualDepth > maxDepth) {
        err(
          "INCLUDE_DEPTH_EXCEEDS_MAX_DEPTH",
          `${p}.include`,
          `View "${vname}" include depth (${actualDepth}) exceeds max_depth (${maxDepth}). Raise query_limits.max_depth to at least ${actualDepth}.`,
        );
      }

      validateFieldMap(vdef.params, `${p}.params`);
      validatePolicy(
        vdef.access,
        {
          allowActor: true,
          allowRow: false,
          allowExists: false,
          params: vdef.params ?? {},
          aliases: new Map(),
          aliasEntities: new Map(),
          contextLabel: "view.access",
        },
        `${p}.access`,
      );
      const viewPermitsPublic = policyContainsPublicLiteral(vdef.access);
      if (viewPermitsPublic && anonClients.size > 0 && !hasAnonClient) {
        warn(
          "PUBLIC_POLICY_WITHOUT_ANON_CLIENT",
          `${p}.clients`,
          `View "${vname}" permits allow.public(), but none of its clients use auth: "none".`,
        );
      }
      if (hasAnonClient && !viewPermitsPublic) {
        warn(
          "ANON_CLIENT_DENIED_BY_POLICY",
          `${p}.access`,
          `View "${vname}" includes an anonymous client, but access does not contain allow.public().`,
        );
      }

      if (vdef.row_scope !== undefined) {
        validatePolicy(
          vdef.row_scope,
          {
            baseEntity: fromEntity,
            allowActor: true,
            allowRow: true,
            params: vdef.params ?? {},
            aliases: new Map(),
            aliasEntities: new Map(),
          },
          `${p}.row_scope`,
        );
      }
      if (!Array.isArray(vdef.fields) || vdef.fields.length === 0) {
        err(
          "INVALID_VIEW_FIELDS",
          `${p}.fields`,
          `View "${vname}" must declare at least one field.`,
        );
      } else {
        checkDuplicates(vdef.fields, `${p}.fields`, "view field");
        for (const f of vdef.fields) {
          if (!(f in fromEntity.fields)) {
            err(
              "UNKNOWN_VIEW_FIELD",
              `${p}.fields`,
              `View field "${f}" does not exist on entity "${vdef.from}".${didYouMean(f, Object.keys(fromEntity.fields))}`,
            );
          }
        }
      }
      if (vdef.where !== undefined) {
        vdef.where.forEach((w, i) => {
          const wField = fromEntity.fields[w.field];
          const wParam = vdef.params?.[w.param];
          if (!wField) {
            err(
              "UNKNOWN_WHERE_FIELD",
              `${p}.where[${i}].field`,
              `Where field "${w.field}" does not exist on "${vdef.from}".${didYouMean(w.field, Object.keys(fromEntity.fields))}`,
            );
          }
          if (!wParam) {
            err(
              "UNKNOWN_WHERE_PARAM",
              `${p}.where[${i}].param`,
              `Where param "${w.param}" is not declared in view.params.${didYouMean(w.param, Object.keys(vdef.params ?? {}))}`,
            );
          }
          if (!CMP_OPS.has(w.op)) {
            err("INVALID_WHERE_OP", `${p}.where[${i}].op`, `Invalid where op "${w.op}".`);
          }
          if (wParam && !w.optional && wParam.optional === true) {
            err(
              "WHERE_OPTIONAL_MISMATCH",
              `${p}.where[${i}].optional`,
              `Where clause for param "${w.param}" is required, but param "${w.param}" is optional. Set optional: true on the where clause.`,
            );
          }
          if (w.op === "in" && wParam && wParam.array !== true) {
            err(
              "INVALID_IN_PARAM",
              `${p}.where[${i}].param`,
              `Where op "in" requires parameter "${w.param}" to have array: true.`,
            );
          }
          if (w.op === "contains" || w.op === "starts_with") {
            if (wField && wField.type !== "string" && wField.type !== "email") {
              err(
                "INVALID_STRING_OP",
                `${p}.where[${i}].field`,
                `Where op "${w.op}" requires a string or email field (got "${wField.type}").`,
              );
            }
            if (wParam && (wParam.type !== "string" || wParam.array === true)) {
              err(
                "INVALID_STRING_OP",
                `${p}.where[${i}].param`,
                `Where op "${w.op}" requires a non-array string parameter.`,
              );
            }
          }
          if (wField && (w.op === "lt" || w.op === "lte" || w.op === "gt" || w.op === "gte")) {
            if (!ORDERABLE_TYPES.has(wField.type)) {
              err(
                "INVALID_WHERE_OP_FOR_TYPE",
                `${p}.where[${i}].op`,
                `Where op "${w.op}" cannot be used on field "${w.field}" of type "${wField.type}".`,
              );
            }
          }
          if (
            wField &&
            wParam &&
            w.op !== "contains" &&
            w.op !== "starts_with" &&
            !typesCompatible(wField.type, wParam.type, enumNames)
          ) {
            err(
              "WHERE_TYPE_MISMATCH",
              `${p}.where[${i}]`,
              `Where field "${w.field}" (${wField.type}) is incompatible with param "${w.param}" (${wParam.type}).`,
            );
          }
        });
      }
      if (vdef.sort_by !== undefined) {
        checkDuplicates(vdef.sort_by, `${p}.sort_by`, "sort_by field");
        for (const sf of vdef.sort_by) {
          const sField = fromEntity.fields[sf];
          if (!sField) {
            err(
              "UNKNOWN_SORT_FIELD",
              `${p}.sort_by`,
              `sort_by field "${sf}" does not exist on "${vdef.from}".${didYouMean(sf, Object.keys(fromEntity.fields))}`,
            );
          } else if (sField.type === "json") {
            err(
              "UNSORTABLE_FIELD_TYPE",
              `${p}.sort_by`,
              `Cannot sort view "${vname}" by json field "${sf}".`,
            );
          }
        }
      }
      validateInclude(fromEntity, vdef.include, `${p}.include`);
    }
  }

  // Validate events
  const eventNames = new Set<string>();
  if (spec.events !== undefined) {
    for (const [evName, evDef] of Object.entries(spec.events)) {
      const p = `$.events.${evName}`;
      if (!PASCAL_CASE.test(evName)) {
        err("INVALID_EVENT_NAME", p, `Event name "${evName}" must be PascalCase.`);
      }
      eventNames.add(evName);
      validateFieldMap(evDef.payload, `${p}.payload`);
    }
  }

  // Validate ports
  const portNames = new Set<string>();
  if (spec.ports !== undefined) {
    for (const [portName, portDef] of Object.entries(spec.ports)) {
      const p = `$.ports.${portName}`;
      if (!PASCAL_CASE.test(portName)) {
        err("INVALID_PORT_NAME", p, `Port name "${portName}" must be PascalCase.`);
      }
      portNames.add(portName);
      for (const [mname, mdef] of Object.entries(portDef.methods ?? {})) {
        validateFieldMap(mdef.input, `${p}.methods.${mname}.input`);
        validateFieldMap(mdef.output, `${p}.methods.${mname}.output`);
      }
    }
  }

  // Validate commands
  if (isRecord(spec.commands)) {
    for (const [cname, cdef] of Object.entries(spec.commands)) {
      const p = `$.commands.${cname}`;
      if (!CAMEL_CASE.test(cname)) {
        err("INVALID_COMMAND_NAME", p, `Command name "${cname}" must be camelCase.`);
      }
      let hasAnonClient = false;
      if (!Array.isArray(cdef.clients)) {
        err("INVALID_COMMAND_CLIENTS", `${p}.clients`, "command.clients must be an array.");
      } else {
        checkDuplicates(cdef.clients, `${p}.clients`, "client");
        if (cdef.clients.length === 0) {
          warn(
            "EMPTY_CLIENTS",
            `${p}.clients`,
            `Command "${cname}" exposes no clients and can never be called.`,
          );
        }
        for (const cid of cdef.clients) {
          if (!clientIds.has(cid)) {
            err(
              "UNKNOWN_CLIENT",
              `${p}.clients`,
              `Unknown client "${cid}" in command "${cname}".${didYouMean(cid, clientIds)}`,
            );
          } else if (anonClients.has(cid)) {
            hasAnonClient = true;
          }
        }
      }
      if (!IDEMPOTENCY_MODES.has(cdef.idempotency)) {
        err(
          "INVALID_IDEMPOTENCY_MODE",
          `${p}.idempotency`,
          `Invalid idempotency mode "${String(cdef.idempotency)}".`,
        );
      }
      if (cdef.idempotency_ttl_seconds !== undefined) {
        if (!Number.isInteger(cdef.idempotency_ttl_seconds) || cdef.idempotency_ttl_seconds < 1) {
          err(
            "INVALID_IDEMPOTENCY_TTL",
            `${p}.idempotency_ttl_seconds`,
            `idempotency_ttl_seconds must be an integer >= 1.`,
          );
        }
      }
      if (
        cdef.idempotency === "none" &&
        (cdef.idempotency_ttl_seconds !== undefined || cdef.cache_domain_errors === true)
      ) {
        warn(
          "IDEMPOTENCY_OPTION_IGNORED",
          p,
          `Command "${cname}" sets idempotency_ttl_seconds or cache_domain_errors, which are ignored when idempotency is "none".`,
        );
      }

      if (isRecord(cdef.errors)) {
        for (const [errCode, status] of Object.entries(cdef.errors)) {
          if (!Number.isInteger(status) || status < 400 || status > 599) {
            err(
              "INVALID_ERROR_STATUS",
              `${p}.errors.${errCode}`,
              `Error "${errCode}" HTTP status must be an integer between 400 and 599 (got ${String(status)}).`,
            );
          }
        }
      }

      validateFieldMap(cdef.input, `${p}.input`);
      validateFieldMap(cdef.output, `${p}.output`);

      let targetScope: { name: string; entity: EntityDef } | undefined;
      if (cdef.target !== undefined) {
        const tp = `${p}.target`;
        const targetEntity = entities[cdef.target.entity];
        if (cdef.target.lock !== undefined && !TARGET_LOCKS.has(cdef.target.lock)) {
          err(
            "INVALID_TARGET_LOCK",
            `${tp}.lock`,
            `Invalid target.lock "${String(cdef.target.lock)}". Expected "none" or "for_update".`,
          );
        }
        if (
          cdef.target.on_not_found !== undefined &&
          !ON_NOT_FOUND_MODES.has(cdef.target.on_not_found)
        ) {
          err(
            "INVALID_ON_NOT_FOUND",
            `${tp}.on_not_found`,
            `Invalid target.on_not_found "${String(cdef.target.on_not_found)}". Expected "not_found" or "forbid".`,
          );
        }
        if (!targetEntity) {
          err(
            "UNKNOWN_TARGET_ENTITY",
            `${tp}.entity`,
            `Command target entity "${cdef.target.entity}" does not exist.${didYouMean(cdef.target.entity, entityNames)}`,
          );
        } else {
          targetScope = { name: cdef.target.name, entity: targetEntity };
          const byParam = cdef.input?.[cdef.target.by];
          if (!byParam) {
            err(
              "MISSING_TARGET_BY_PARAM",
              `${tp}.by`,
              `target.by "${cdef.target.by}" is not declared in command.input.${didYouMean(cdef.target.by, Object.keys(cdef.input ?? {}))}`,
            );
          }
          const lookupFieldName = cdef.target.field ?? "id";
          const tf = targetEntity.fields[lookupFieldName];
          if (cdef.target.field !== undefined) {
            if (!tf) {
              err(
                "INVALID_TARGET_FIELD",
                `${tp}.field`,
                `target.field "${cdef.target.field}" does not exist on entity "${cdef.target.entity}".${didYouMean(cdef.target.field, Object.keys(targetEntity.fields))}`,
              );
            } else if (!tf.primary && !tf.unique) {
              err(
                "INVALID_TARGET_FIELD",
                `${tp}.field`,
                `target.field "${cdef.target.field}" on "${cdef.target.entity}" must be primary or unique.`,
              );
            }
          }
          if (byParam && tf) {
            if (byParam.array === true || !typesCompatible(byParam.type, tf.type, enumNames)) {
              err(
                "TARGET_BY_TYPE_MISMATCH",
                `${tp}.by`,
                `target.by "${cdef.target.by}" (${byParam.array ? "array" : byParam.type}) does not match target field "${cdef.target.entity}.${lookupFieldName}" (${tf.type}).`,
              );
            }
          }
          if (!(cdef.target.not_found_error in cdef.errors)) {
            err(
              "MISSING_NOT_FOUND_ERROR",
              `${tp}.not_found_error`,
              `target.not_found_error "${cdef.target.not_found_error}" is not declared in command.errors.`,
            );
          }
          if (cdef.target.optimistic_lock_param !== undefined) {
            const lockParam = cdef.input?.[cdef.target.optimistic_lock_param];
            if (!lockParam) {
              err(
                "MISSING_OPTIMISTIC_LOCK_PARAM",
                `${tp}.optimistic_lock_param`,
                `optimistic_lock_param "${cdef.target.optimistic_lock_param}" is not declared in command.input.${didYouMean(cdef.target.optimistic_lock_param, Object.keys(cdef.input ?? {}))}`,
              );
            } else if (lockParam.type !== "int" || lockParam.array === true) {
              err(
                "INVALID_OPTIMISTIC_LOCK_PARAM_TYPE",
                `${tp}.optimistic_lock_param`,
                `optimistic_lock_param "${cdef.target.optimistic_lock_param}" must have type "int" (got "${lockParam.type}").`,
              );
            }
            const hasOptLock = Object.values(targetEntity.fields).some(
              (f) => f.optimistic_lock === true,
            );
            if (!hasOptLock) {
              err(
                "MISSING_OPTIMISTIC_LOCK_FIELD",
                `${tp}.optimistic_lock_param`,
                `Entity "${cdef.target.entity}" has no field marked optimistic_lock: true.`,
              );
            }
            if (!cdef.target.conflict_error || !(cdef.target.conflict_error in cdef.errors)) {
              err(
                "MISSING_CONFLICT_ERROR",
                `${tp}.conflict_error`,
                `optimistic_lock requires conflict_error to be declared in command.errors.`,
              );
            }
            if (!(cdef.writes ?? []).includes(cdef.target.entity)) {
              warn(
                "OPTIMISTIC_LOCK_WITHOUT_WRITE",
                `${tp}.optimistic_lock_param`,
                `Command "${cname}" checks optimistic lock on "${cdef.target.entity}", but "${cdef.target.entity}" is not listed in command.writes.`,
              );
            }
          }
        }
      }

      validatePolicy(
        cdef.access,
        {
          allowActor: true,
          allowRow: false,
          input: cdef.input ?? {},
          target: targetScope,
          aliases: new Map(),
          aliasEntities: new Map(),
          contextLabel: "command.access",
        },
        `${p}.access`,
      );

      const permitsPublic = policyContainsPublicLiteral(cdef.access);
      if (permitsPublic) {
        if (anonClients.size > 0 && !hasAnonClient) {
          warn(
            "PUBLIC_POLICY_WITHOUT_ANON_CLIENT",
            `${p}.clients`,
            `Command "${cname}" permits allow.public(), but none of its clients use auth: "none".`,
          );
        }
        for (const w of cdef.writes ?? []) {
          const wEnt = entities[w];
          const creator = wEnt?.fields.created_by_id;
          if (creator?.system && creator.nullable !== true) {
            warn(
              "PUBLIC_COMMAND_TRACKS_CREATOR",
              `${p}.writes`,
              `Public command "${cname}" writes "${w}" which has non-null system created_by_id. Consider track_creator: false.`,
            );
          }
        }
      }
      if (hasAnonClient && !permitsPublic) {
        warn(
          "ANON_CLIENT_DENIED_BY_POLICY",
          `${p}.access`,
          `Command "${cname}" includes an anonymous client, but access does not contain allow.public().`,
        );
      }

      checkDuplicates(cdef.reads ?? [], `${p}.reads`, "read entity");
      checkDuplicates(cdef.writes ?? [], `${p}.writes`, "write entity");
      checkDuplicates(cdef.emits ?? [], `${p}.emits`, "emitted event");
      checkDuplicates(cdef.uses_ports ?? [], `${p}.uses_ports`, "port");

      for (const r of cdef.reads ?? []) {
        if (!entityNames.has(r)) {
          err(
            "UNKNOWN_READ_ENTITY",
            `${p}.reads`,
            `Command reads unknown entity "${r}".${didYouMean(r, entityNames)}`,
          );
        }
      }
      for (const w of cdef.writes ?? []) {
        if (!entityNames.has(w)) {
          err(
            "UNKNOWN_WRITE_ENTITY",
            `${p}.writes`,
            `Command writes unknown entity "${w}".${didYouMean(w, entityNames)}`,
          );
        }
      }
      for (const ev of cdef.emits ?? []) {
        if (!eventNames.has(ev)) {
          err(
            "UNKNOWN_EMIT_EVENT",
            `${p}.emits`,
            `Command emits unknown event "${ev}".${didYouMean(ev, eventNames)}`,
          );
        }
      }
      for (const port of cdef.uses_ports ?? []) {
        if (!portNames.has(port)) {
          err(
            "UNKNOWN_PORT",
            `${p}.uses_ports`,
            `Command uses unknown port "${port}".${didYouMean(port, portNames)}`,
          );
        }
      }
    }
  }

  // Validate derived invalidation_map if present
  if (spec.derived?.invalidation_map !== undefined) {
    for (const [cmdName, vlist] of Object.entries(spec.derived.invalidation_map)) {
      if (!spec.commands || !(cmdName in spec.commands)) {
        err(
          "UNKNOWN_INVALIDATION_COMMAND",
          `$.derived.invalidation_map.${cmdName}`,
          `Invalidation map references unknown command "${cmdName}".`,
        );
      }
      for (const vname of vlist) {
        if (!viewNames.has(vname)) {
          err(
            "UNKNOWN_INVALIDATION_VIEW",
            `$.derived.invalidation_map.${cmdName}`,
            `Invalidation map references unknown view "${vname}".`,
          );
        }
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}
