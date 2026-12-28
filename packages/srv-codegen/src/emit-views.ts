import type { SrvSpec } from "@srv/format";
import { GENERATED_HEADER, pascalCase } from "./util.js";

export function emitViews(spec: SrvSpec): string {
  const viewNames = Object.keys(spec.views).sort();
  const typeImports = [
    "Actor",
    "ClientId",
    ...viewNames.flatMap((v) => {
      const p = pascalCase(v);
      return [`${p}Request`, `${p}Response`];
    }),
  ];

  const viewMethods = viewNames.map((v) => {
    const p = pascalCase(v);
    return `  ${v}: (db: DbExecutor, req: ${p}Request, ctx: ViewExecContext): Promise<${p}Response> =>
    executeView<${p}Response>(db, ${JSON.stringify(v)}, req as unknown as Record<string, unknown>, ctx),`;
  });

  return `${GENERATED_HEADER}import type { FieldDef, SrvSpec } from "@srv/format";
import {
  type DbExecutor,
  evaluatePolicyInMemory,
  executeViewQuery,
  policyHasExists,
  type ViewExtraFilter,
} from "@srv/sql";
import { SrvDomainError, type ${typeImports.join(", type ")} } from "./types.js";

export const SRV_SPEC: SrvSpec = ${JSON.stringify(spec, null, 2)};

export interface ViewExecContext {
  actor: Actor;
  clientId: ClientId;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
const REGEX_CACHE = new Map<string, RegExp>();

function getCompiledRegex(pattern: string): RegExp {
  let cached = REGEX_CACHE.get(pattern);
  if (!cached) {
    cached = new RegExp(pattern);
    REGEX_CACHE.set(pattern, cached);
  }
  return cached;
}

function validateScalarValue(
  name: string,
  val: unknown,
  def: FieldDef,
  types: SrvSpec["types"],
  errors: Array<{ field: string; message: string }>,
): void {
  const enumDef = types?.[def.type];
  if (enumDef) {
    if (typeof val !== "string" || !enumDef.values.includes(val)) {
      errors.push({
        field: name,
        message: \`Expected one of: \${enumDef.values.join(", ")}.\`,
      });
    }
    return;
  }
  switch (def.type) {
    case "uuid":
      if (typeof val !== "string" || val.length === 0) {
        errors.push({ field: name, message: \`Field "\${name}" must be a non-empty string/UUID.\` });
      } else if (val.length >= 32 && !UUID_RE.test(val)) {
        errors.push({ field: name, message: \`Field "\${name}" must be a valid UUID.\` });
      }
      break;
    case "email":
      if (typeof val !== "string" || !EMAIL_RE.test(val)) {
        errors.push({ field: name, message: \`Field "\${name}" must be a valid email.\` });
      }
      break;
    case "timestamp":
      if (typeof val !== "string" || Number.isNaN(Date.parse(val))) {
        errors.push({ field: name, message: \`Field "\${name}" must be a valid ISO timestamp.\` });
      }
      break;
    case "string":
      if (typeof val !== "string") {
        errors.push({ field: name, message: \`Field "\${name}" must be a string.\` });
      } else {
        if (def.constraints?.min_len !== undefined && val.length < def.constraints.min_len) {
          errors.push({ field: name, message: \`Minimum length is \${def.constraints.min_len}.\` });
        }
        if (def.constraints?.max_len !== undefined && val.length > def.constraints.max_len) {
          errors.push({ field: name, message: \`Maximum length is \${def.constraints.max_len}.\` });
        }
        if (def.constraints?.pattern !== undefined && !getCompiledRegex(def.constraints.pattern).test(val)) {
          errors.push({ field: name, message: \`Value does not match required pattern.\` });
        }
      }
      break;
    case "int":
      if (typeof val !== "number" || !Number.isInteger(val)) {
        errors.push({ field: name, message: \`Field "\${name}" must be an integer.\` });
      } else {
        if (def.constraints?.min !== undefined && val < def.constraints.min) {
          errors.push({ field: name, message: \`Minimum value is \${def.constraints.min}.\` });
        }
        if (def.constraints?.max !== undefined && val > def.constraints.max) {
          errors.push({ field: name, message: \`Maximum value is \${def.constraints.max}.\` });
        }
      }
      break;
    case "float":
      if (typeof val !== "number" || Number.isNaN(val)) {
        errors.push({ field: name, message: \`Field "\${name}" must be a number.\` });
      } else {
        if (def.constraints?.min !== undefined && val < def.constraints.min) {
          errors.push({ field: name, message: \`Minimum value is \${def.constraints.min}.\` });
        }
        if (def.constraints?.max !== undefined && val > def.constraints.max) {
          errors.push({ field: name, message: \`Maximum value is \${def.constraints.max}.\` });
        }
      }
      break;
    case "bool":
      if (typeof val !== "boolean") {
        errors.push({ field: name, message: \`Field "\${name}" must be a boolean.\` });
      }
      break;
  }
}

export function applyFieldDefaults(
  schema: Record<string, FieldDef>,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  for (const [name, def] of Object.entries(schema)) {
    if (out[name] === undefined && def.default !== undefined) {
      out[name] = def.default;
    }
  }
  return out;
}

export function validateFieldValues(
  schema: Record<string, FieldDef>,
  data: Record<string, unknown>,
  types: SrvSpec["types"],
): Array<{ field: string; message: string }> {
  const errors: Array<{ field: string; message: string }> = [];
  for (const [name, def] of Object.entries(schema)) {
    const val = data[name];
    const isOptional = def.optional === true || def.nullable === true;
    if (val === undefined) {
      if (!isOptional && def.default === undefined) {
        errors.push({ field: name, message: \`Field "\${name}" is required.\` });
      }
      continue;
    }
    if (val === null) {
      if (!def.nullable) {
        errors.push({ field: name, message: \`Field "\${name}" cannot be null.\` });
      }
      continue;
    }
    if (def.array) {
      if (!Array.isArray(val)) {
        errors.push({ field: name, message: \`Field "\${name}" must be an array.\` });
        continue;
      }
      for (let i = 0; i < val.length; i++) {
        validateScalarValue(\`\${name}[\${i}]\`, val[i], def, types, errors);
      }
      continue;
    }
    validateScalarValue(name, val, def, types, errors);
  }
  return errors;
}

export async function executeView<T = Record<string, unknown>>(
  db: DbExecutor,
  viewName: string,
  req: {
    params?: Record<string, unknown>;
    sort_by?: Array<{ field: string; dir: "asc" | "desc" }>;
    cursor?: string;
    limit?: number;
    extra_where?: ViewExtraFilter[];
  },
  ctx: ViewExecContext,
): Promise<T> {
  const view = SRV_SPEC.views[viewName];
  if (!view) {
    throw new SrvDomainError("ViewNotFound", 404, \`View "\${viewName}" does not exist.\`);
  }
  // 1. Client allowlist check
  if (!view.clients.includes(ctx.clientId)) {
    throw new SrvDomainError(
      "ClientNotAllowed",
      403,
      \`Client "\${ctx.clientId}" is not allowed to call view "\${viewName}".\`,
    );
  }
  // 2. Param & request-envelope validation & defaults
  const rawParams = (req.params ?? {}) as Record<string, unknown>;
  if (typeof rawParams !== "object" || rawParams === null || Array.isArray(rawParams)) {
    throw new SrvDomainError("ValidationError", 422, "View params must be a JSON object.");
  }
  const params = view.params ? applyFieldDefaults(view.params, rawParams) : rawParams;
  if (view.params) {
    const errs = validateFieldValues(view.params, params, SRV_SPEC.types);
    if (errs.length > 0) {
      throw new SrvDomainError("ValidationError", 422, "Invalid view parameters.", errs);
    }
  }
  if (req.limit !== undefined && (typeof req.limit !== "number" || !Number.isInteger(req.limit) || req.limit < 1)) {
    throw new SrvDomainError("ValidationError", 422, "limit must be a positive integer.", [
      { field: "limit", message: "Expected an integer >= 1." },
    ]);
  }
  if (req.cursor !== undefined && typeof req.cursor !== "string") {
    throw new SrvDomainError("ValidationError", 422, "cursor must be a string.", [
      { field: "cursor", message: "Expected a string." },
    ]);
  }
  if (req.sort_by !== undefined) {
    if (!Array.isArray(req.sort_by)) {
      throw new SrvDomainError("ValidationError", 422, "sort_by must be an array.", [
        { field: "sort_by", message: "Expected an array of { field, dir }." },
      ]);
    }
    const allowedSort = new Set(view.sort_by ?? ["id"]);
    for (let i = 0; i < req.sort_by.length; i++) {
      const s = req.sort_by[i];
      if (!s || typeof s !== "object" || typeof s.field !== "string" || !allowedSort.has(s.field)) {
        throw new SrvDomainError("ValidationError", 422, \`Invalid sort_by field on view "\${viewName}".\`, [
          { field: \`sort_by[\${i}].field\`, message: \`Allowed sort fields: \${[...allowedSort].join(", ")}.\` },
        ]);
      }
      if (s.dir !== "asc" && s.dir !== "desc") {
        throw new SrvDomainError("ValidationError", 422, "Invalid sort_by direction.", [
          { field: \`sort_by[\${i}].dir\`, message: 'Expected "asc" or "desc".' },
        ]);
      }
    }
  }
  // 3. View access policy check (view.access cannot use exists — fail closed!)
  if (policyHasExists(view.access)) {
    throw new SrvDomainError(
      "Forbidden",
      403,
      \`View "\${viewName}" access policy uses exists which is unsupported at view access level.\`,
    );
  }
  const allowed = evaluatePolicyInMemory(view.access, {
    actor: ctx.actor,
    param: params,
  });
  if (!allowed) {
    throw new SrvDomainError("Forbidden", 403, \`Actor is not allowed to access view "\${viewName}".\`);
  }
  // 4. Execute Guarded CTE query
  try {
    const result = await executeViewQuery(
      db,
      SRV_SPEC,
      viewName,
      {
        params,
        sort_by: req.sort_by,
        cursor: req.cursor,
        limit: req.limit,
        extra_where: req.extra_where,
      },
      ctx.actor,
    );
    return result as unknown as T;
  } catch (err) {
    if (err instanceof Error && (err.message.includes("cursor") || err.message.includes("JSON"))) {
      throw new SrvDomainError("ValidationError", 422, "Invalid pagination cursor.", [
        { field: "cursor", message: "Cursor could not be decoded." },
      ]);
    }
    throw err;
  }
}

export const views = {
${viewMethods.join("\n")}
};
`;
}
