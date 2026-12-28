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
const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;
const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;
const AUTH_METHODS = new Set(["session", "bearer", "api_key", "none"]);
const ACTOR_KINDS = new Set(["user", "service", "agent", "anonymous"]);
const IDEMPOTENCY_MODES = new Set(["none", "optional", "required"]);
const CMP_OPS = new Set(["eq", "neq", "lt", "lte", "gt", "gte", "in", "contains", "starts_with"]);
const ACTOR_FIELDS = new Set(["id", "role", "kind"]);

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

interface ExprScope {
  baseEntity?: EntityDef;
  allowRow?: boolean;
  allowActor?: boolean;
  params?: Record<string, FieldDef>;
  input?: Record<string, FieldDef>;
  target?: { name: string; entity: EntityDef };
  aliases: Map<string, Record<string, FieldDef>>;
  aliasEntities: Map<string, EntityDef>;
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

export function validateSpec(doc: unknown): ValidationResult {
  const errors: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];

  const err = (code: string, path: string, message: string) => {
    errors.push({ severity: "error", code, path, message });
  };
  const warn = (code: string, path: string, message: string) => {
    warnings.push({ severity: "warning", code, path, message });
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
      err("UNKNOWN_TOP_LEVEL_KEY", `$.${key}`, `Unknown top-level key "${key}" in srv/1.`);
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
        err("INVALID_AUTH_METHOD", `${p}.auth`, `Invalid auth method "${String(cdef.auth)}".`);
      }
      if (!ACTOR_KINDS.has(cdef.actor_kind)) {
        err(
          "INVALID_ACTOR_KIND",
          `${p}.actor_kind`,
          `Invalid actor_kind "${String(cdef.actor_kind)}".`,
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
        `default_role "${String(spec.auth.default_role)}" is not listed in auth.roles.`,
      );
    }
  }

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
          for (const r of cdef.managed_by_roles) {
            if (!roles.has(r)) {
              err(
                "UNKNOWN_ROLE",
                `${p}.managed_by_roles`,
                `Role "${String(r)}" is not defined in auth.roles.`,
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
              `Referenced entity "${String(refTarget)}" does not exist.`,
            );
          } else if (opts.requireEntityRefs !== false) {
            const targetFields = getEntityFields(refTarget);
            if (targetFields && !(fdef.references.field in targetFields)) {
              err(
                "UNKNOWN_REF_FIELD",
                `${p}.references.field`,
                `Referenced field "${fdef.references.field}" does not exist on "${refTarget}".`,
              );
            }
          }
        }
      }
      if (fdef.choice_set !== undefined && !choiceSetKeys.has(fdef.choice_set)) {
        err(
          "UNKNOWN_CHOICE_SET",
          `${p}.choice_set`,
          `Choice set "${fdef.choice_set}" is not declared in choice_sets.`,
        );
      }
      if (fdef.constraints?.pattern !== undefined) {
        try {
          new RegExp(fdef.constraints.pattern);
        } catch {
          err(
            "INVALID_REGEX",
            `${p}.constraints.pattern`,
            `Invalid regex pattern "${fdef.constraints.pattern}".`,
          );
        }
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
        err("UNKNOWN_RELATION_TARGET", path, `Relation target "${rel.target}" does not exist.`);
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
        err("UNKNOWN_ACTOR_FIELD", path, `Unknown actor field "${rest}". Allowed: id, role, kind.`);
      }
      return;
    }
    if (root === "row") {
      if (!scope.allowRow || !scope.baseEntity) {
        err("VAR_OUT_OF_SCOPE", path, `"row.*" is not allowed in this expression scope.`);
      } else if (!(rest in scope.baseEntity.fields)) {
        err(
          "UNKNOWN_FIELD",
          path,
          `Field "${rest}" does not exist on entity.${didYouMean(rest, Object.keys(scope.baseEntity.fields))}`,
        );
      }
      return;
    }
    if (root === "param") {
      if (!scope.params) {
        err("VAR_OUT_OF_SCOPE", path, `"param.*" is not allowed in this expression scope.`);
      } else if (!(rest in scope.params)) {
        err("UNKNOWN_PARAM", path, `Parameter "${rest}" is not declared on view.`);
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
        err("VAR_OUT_OF_SCOPE", path, `"target.*" is not allowed in this expression scope.`);
      } else if (!(rest in scope.target.entity.fields)) {
        err(
          "UNKNOWN_TARGET_FIELD",
          path,
          `Field "${rest}" does not exist on target entity "${scope.target.entity.table}".${didYouMean(rest, Object.keys(scope.target.entity.fields))}`,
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
        err("UNKNOWN_ALIAS_FIELD", path, `Field "${rest}" does not exist on alias "${root}".`);
      }
      return;
    }
    err("UNKNOWN_VAR_ROOT", path, `Unknown variable root "${root}" in "${varPath}".`);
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
      return;
    }
    if (op === "exists") {
      if (
        typeof expr.relation !== "string" ||
        typeof expr.alias !== "string" ||
        !("where" in expr)
      ) {
        err("INVALID_EXPR_EXISTS", path, `"exists" requires relation, alias, and where.`);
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
      }

      validateFieldMap(edef.fields, `${p}.fields`, { isEntity: true });

      // Exactly one primary key
      const pkFields = Object.entries(edef.fields).filter(([, f]) => f.primary === true);
      if (pkFields.length !== 1) {
        err(
          "INVALID_PRIMARY_KEY_COUNT",
          `${p}.fields`,
          `Entity "${ename}" must have exactly 1 primary key field (found ${pkFields.length}).`,
        );
      }

      // Relations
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
              `Relation "${rname}" targets unknown entity "${rdef.target}".`,
            );
          }
          if (rdef.kind === "belongs_to" && !(rdef.foreign_key in edef.fields)) {
            err(
              "UNKNOWN_FOREIGN_KEY",
              `${rp}.foreign_key`,
              `belongs_to relation "${rname}" references missing foreign_key "${rdef.foreign_key}" on "${ename}".`,
            );
          }
          if (rdef.kind === "has_many") {
            const targetFields = getEntityFields(rdef.target);
            if (targetFields && !(rdef.foreign_key in targetFields)) {
              err(
                "UNKNOWN_FOREIGN_KEY",
                `${rp}.foreign_key`,
                `has_many relation "${rname}" references missing foreign_key "${rdef.foreign_key}" on "${rdef.target}".`,
              );
            }
          }
          if (rdef.choice_set !== undefined && !choiceSetKeys.has(rdef.choice_set)) {
            err(
              "UNKNOWN_CHOICE_SET",
              `${rp}.choice_set`,
              `Relation "${rname}" references unknown choice_set "${rdef.choice_set}".`,
            );
          }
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
                `Index field "${fname}" does not exist on entity "${ename}".`,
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
                `Field policy targets unknown field "${fname}" on "${ename}".`,
              );
            }
            validatePolicy(fpol, visScope, `${p}.visibility.fields.${fname}`);
          }
        }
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
        err("UNKNOWN_INCLUDE_RELATION", ip, `Include relation "${relName}" does not exist.`);
        continue;
      }
      const targetFields = getEntityFields(rel.target);
      if (!targetFields) {
        err("UNKNOWN_RELATION_TARGET", ip, `Include target "${rel.target}" does not exist.`);
        continue;
      }
      if (!Array.isArray(incDef.fields) || incDef.fields.length === 0) {
        err(
          "INVALID_INCLUDE_FIELDS",
          `${ip}.fields`,
          `Include "${relName}" must list at least one field.`,
        );
      } else {
        for (const f of incDef.fields) {
          if (!(f in targetFields)) {
            err(
              "UNKNOWN_INCLUDE_FIELD",
              `${ip}.fields`,
              `Include field "${f}" does not exist on "${rel.target}".`,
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
                `Include "${relName}" sort_by field "${String(s?.field)}" does not exist on "${rel.target}".`,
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
          `View "${vname}" references unknown entity "${vdef.from}".`,
        );
        continue;
      }
      if (!Array.isArray(vdef.clients)) {
        err("INVALID_VIEW_CLIENTS", `${p}.clients`, "view.clients must be an array.");
      } else {
        for (const cid of vdef.clients) {
          if (!clientIds.has(cid)) {
            err(
              "UNKNOWN_CLIENT",
              `${p}.clients`,
              `Unknown client "${cid}" in view "${vname}".${didYouMean(cid, clientIds)}`,
            );
          }
        }
      }
      validateFieldMap(vdef.params, `${p}.params`);
      validatePolicy(
        vdef.access,
        {
          allowActor: true,
          allowRow: false,
          params: vdef.params ?? {},
          aliases: new Map(),
          aliasEntities: new Map(),
        },
        `${p}.access`,
      );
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
          if (!(w.field in fromEntity.fields)) {
            err(
              "UNKNOWN_WHERE_FIELD",
              `${p}.where[${i}].field`,
              `Where field "${w.field}" does not exist on "${vdef.from}".${didYouMean(w.field, Object.keys(fromEntity.fields))}`,
            );
          }
          if (!vdef.params || !(w.param in vdef.params)) {
            err(
              "UNKNOWN_WHERE_PARAM",
              `${p}.where[${i}].param`,
              `Where param "${w.param}" is not declared in view.params.`,
            );
          }
          if (!CMP_OPS.has(w.op)) {
            err("INVALID_WHERE_OP", `${p}.where[${i}].op`, `Invalid where op "${w.op}".`);
          }
          const wField = fromEntity.fields[w.field];
          const wParam = vdef.params?.[w.param];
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
        });
      }
      if (vdef.sort_by !== undefined) {
        for (const sf of vdef.sort_by) {
          if (!(sf in fromEntity.fields)) {
            err(
              "UNKNOWN_SORT_FIELD",
              `${p}.sort_by`,
              `sort_by field "${sf}" does not exist on "${vdef.from}".${didYouMean(sf, Object.keys(fromEntity.fields))}`,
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
      if (!Array.isArray(cdef.clients)) {
        err("INVALID_COMMAND_CLIENTS", `${p}.clients`, "command.clients must be an array.");
      } else {
        for (const cid of cdef.clients) {
          if (!clientIds.has(cid)) {
            err(
              "UNKNOWN_CLIENT",
              `${p}.clients`,
              `Unknown client "${cid}" in command "${cname}".${didYouMean(cid, clientIds)}`,
            );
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

      validateFieldMap(cdef.input, `${p}.input`);
      validateFieldMap(cdef.output, `${p}.output`);

      let targetScope: { name: string; entity: EntityDef } | undefined;
      if (cdef.target !== undefined) {
        const tp = `${p}.target`;
        const targetEntity = entities[cdef.target.entity];
        if (!targetEntity) {
          err(
            "UNKNOWN_TARGET_ENTITY",
            `${tp}.entity`,
            `Command target entity "${cdef.target.entity}" does not exist.`,
          );
        } else {
          targetScope = { name: cdef.target.name, entity: targetEntity };
          if (!(cdef.target.by in cdef.input)) {
            err(
              "MISSING_TARGET_BY_PARAM",
              `${tp}.by`,
              `target.by "${cdef.target.by}" is not declared in command.input.`,
            );
          }
          if (cdef.target.field !== undefined) {
            const tf = targetEntity.fields[cdef.target.field];
            if (!tf) {
              err(
                "INVALID_TARGET_FIELD",
                `${tp}.field`,
                `target.field "${cdef.target.field}" does not exist on entity "${cdef.target.entity}".`,
              );
            } else if (!tf.primary && !tf.unique) {
              err(
                "INVALID_TARGET_FIELD",
                `${tp}.field`,
                `target.field "${cdef.target.field}" on "${cdef.target.entity}" must be primary or unique.`,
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
            if (!(cdef.target.optimistic_lock_param in cdef.input)) {
              err(
                "MISSING_OPTIMISTIC_LOCK_PARAM",
                `${tp}.optimistic_lock_param`,
                `optimistic_lock_param "${cdef.target.optimistic_lock_param}" is not declared in command.input.`,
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
        },
        `${p}.access`,
      );

      const permitsPublic =
        Array.isArray(cdef.access?.permit) &&
        cdef.access.permit.some((ex) => isRecord(ex) && "lit" in ex && ex.lit === true);
      if (permitsPublic) {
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

      for (const r of cdef.reads ?? []) {
        if (!entityNames.has(r)) {
          err("UNKNOWN_READ_ENTITY", `${p}.reads`, `Command reads unknown entity "${r}".`);
        }
      }
      for (const w of cdef.writes ?? []) {
        if (!entityNames.has(w)) {
          err("UNKNOWN_WRITE_ENTITY", `${p}.writes`, `Command writes unknown entity "${w}".`);
        }
      }
      for (const ev of cdef.emits ?? []) {
        if (!eventNames.has(ev)) {
          err("UNKNOWN_EMIT_EVENT", `${p}.emits`, `Command emits unknown event "${ev}".`);
        }
      }
      for (const port of cdef.uses_ports ?? []) {
        if (!portNames.has(port)) {
          err("UNKNOWN_PORT", `${p}.uses_ports`, `Command uses unknown port "${port}".`);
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
