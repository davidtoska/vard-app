import type { SrvSpec } from "@srv/format";
import { choiceSetReaders, GENERATED_HEADER } from "./util.js";

export function emitRouter(spec: SrvSpec): string {
  const hasPorts = Boolean(spec.ports && Object.keys(spec.ports).length > 0);
  const portsImport = hasPorts ? ", ServicePorts" : "";
  const portsField = hasPorts ? "  ports: ServicePorts;\n" : "";

  return `${GENERATED_HEADER}import { createHash } from "node:crypto";
import type { EntityDef, FieldDef } from "@srv/format";
import {
  compilePolicy,
  type DbAdapter,
  type DbExecutor,
  evaluatePolicyInMemory,
  generateUuidV7,
  ParamCollector,
  policyHasExists,
  quoteIdent,
} from "@srv/sql";
import type { CommandHandlers, FindManyOptions, ReadRepo, ReadWriteRepo${portsImport} } from "./handlers.js";
import { type AuthResult, type ProblemDetails, SrvDomainError } from "./types.js";
import {
  applyFieldDefaults,
  canonicalizeTimestamps,
  canonicalTimestamp,
  executeView,
  SRV_SPEC,
  validateFieldValues,
} from "./views.js";

/** Which clients may read each choice set: default-exposed clients plus those whose views or commands use it. */
const CHOICE_SET_READERS: Record<string, string[]> = ${JSON.stringify(choiceSetReaders(spec))};

export interface ErrorInfo {
  route: "view" | "command" | "options" | "router";
  name: string;
  /** Correlates the log line with "error_id" in the problem response. */
  errorId: string;
}

export interface ServerConfig {
  db: DbAdapter;
  authenticate: (req: Request) => Promise<AuthResult | null>;
  handlers: CommandHandlers;
${portsField}  /** Called for every unexpected error. Defaults to console.error. */
  onError?: (err: unknown, info: ErrorInfo) => void;
  /** When set, POST requests that carry an Origin header must come from one of these origins. */
  allowedOrigins?: string[];
  /** How long an unfinished command holds its Idempotency-Key. Must exceed the slowest handler. Default 60. */
  idempotencyLeaseSeconds?: number;
  /** Clock behind request.now in policies. For tests; defaults to the system clock. */
  now?: () => Date;
}

const SECURITY_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

const PROBLEM_BASE = "https://srv-dsl.dev/problems";

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function problemResponse(
  status: number,
  code: string,
  detail: string,
  errors?: Array<{ field: string; message: string }>,
  errorId?: string,
): Response {
  const problem: ProblemDetails = {
    type: \`\${PROBLEM_BASE}/\${code}\`,
    title: code,
    status,
    detail,
    code,
    ...(errors && errors.length > 0 ? { errors } : {}),
    ...(errorId ? { error_id: errorId } : {}),
  };
  return new Response(JSON.stringify(problem), {
    status,
    headers: {
      "Content-Type": "application/problem+json; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

function isJsonRequest(req: Request): boolean {
  const type = (req.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  return type === "application/json" || type.endsWith("+json");
}

/** Browsers can send other content types across origins without a preflight, so only JSON is accepted. */
function rejectUnsafePost(req: Request, config: ServerConfig): Response | null {
  if (!isJsonRequest(req)) {
    return problemResponse(415, "UnsupportedMediaType", "Content-Type must be application/json.");
  }
  const origin = req.headers.get("origin");
  if (config.allowedOrigins && origin && !config.allowedOrigins.includes(origin)) {
    return problemResponse(403, "OriginNotAllowed", "Requests from this origin are not allowed.");
  }
  return null;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return \`[\${value.map(canonicalJson).join(",")}]\`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  return \`{\${keys.map((k) => \`\${JSON.stringify(k)}:\${canonicalJson(rec[k])}\`).join(",")}}\`;
}

function sha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

function toEpochMs(v: unknown): number {
  return v instanceof Date ? v.getTime() : Date.parse(String(v ?? ""));
}

function parseIdempotencyKey(header: string | null): string | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  // Accept RFC 9651 quoted structured item ("...") or plain token
  const unwrapped =
    trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2
      ? trimmed.slice(1, -1)
      : trimmed;
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(unwrapped)) {
    throw new SrvDomainError(
      "InvalidIdempotencyKey",
      400,
      "Idempotency-Key header contains invalid characters or exceeds 128 chars.",
    );
  }
  return unwrapped;
}

function convertRow(row: Record<string, unknown>, entity: EntityDef, dialect: DbExecutor["dialect"]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const [k, fdef] of Object.entries(entity.fields)) {
    if (out[k] instanceof Date) {
      out[k] = (out[k] as Date).toISOString();
    }
    if (dialect === "postgres" && fdef.type === "int" && typeof out[k] === "string") {
      out[k] = Number(out[k]); // node-postgres returns BIGINT as text
    }
    if (dialect === "sqlite") {
      if (fdef.type === "bool" && k in out && out[k] !== null && out[k] !== undefined) {
        out[k] = out[k] === 1 || out[k] === true;
      }
      if (fdef.type === "json" && typeof out[k] === "string") {
        try {
          out[k] = JSON.parse(out[k] as string);
        } catch {
          // keep raw string
        }
      }
    }
  }
  return out;
}

function mapDbError(err: unknown): Response | null {
  if (!err || typeof err !== "object") return null;
  const rec = err as { code?: unknown; message?: unknown };
  const msg = typeof rec.message === "string" ? rec.message : "";
  if (rec.code === "23514" || msg.includes("CHECK constraint failed")) {
    return problemResponse(422, "InvariantViolation", "Database constraint check failed.");
  }
  if (rec.code === "23505" || msg.includes("UNIQUE constraint failed")) {
    return problemResponse(409, "UniqueConflict", "A record with this unique value already exists.");
  }
  if (rec.code === "23503" || msg.includes("FOREIGN KEY constraint failed")) {
    return problemResponse(422, "ForeignKeyViolation", "Referenced record constraint failed.");
  }
  if (rec.code === "22P02" || rec.code === "22003" || rec.code === "22007" || rec.code === "22008") {
    return problemResponse(422, "ValidationError", "A value was rejected by the database type check.");
  }
  if (msg.includes("database is locked")) {
    return problemResponse(503, "DatabaseBusy", "The database is busy. Retry the request.");
  }
  return null;
}

function hasKnownRole(auth: AuthResult): boolean {
  return auth.actor.kind === "anonymous" || (SRV_SPEC.auth.roles as readonly string[]).includes(auth.actor.role);
}

function resolveAnonymousAuth(allowedClients?: string[]): AuthResult | null {
  const candidates = allowedClients ?? Object.keys(SRV_SPEC.clients);
  for (const cid of candidates) {
    const cdef = SRV_SPEC.clients[cid];
    if (cdef && cdef.auth === "none" && cdef.actor_kind === "anonymous") {
      return {
        actor: {
          id: null,
          role: "anonymous" as AuthResult["actor"]["role"],
          kind: "anonymous",
        },
        clientId: cid as AuthResult["clientId"],
        authMethod: "none",
      };
    }
  }
  return null;
}

function buildWhereClause(
  entityName: string,
  entity: EntityDef,
  where: Partial<Record<string, unknown>> | undefined,
  col: ParamCollector,
): string {
  const keys = Object.keys(where ?? {}).filter((k) => where?.[k] !== undefined);
  if (keys.length === 0) return "";
  return \` WHERE \${keys
    .map((k) => {
      if (!Object.hasOwn(entity.fields, k)) throw new Error(\`Unknown column "\${k}" on "\${entityName}".\`);
      const v = where![k];
      return v === null
        ? \`\${quoteIdent(k)} IS NULL\`
        : \`\${quoteIdent(k)} = \${col.add(v)}\`;
    })
    .join(" AND ")}\`;
}

function makeReadRepo(tx: DbExecutor, entityName: string): ReadRepo<Record<string, unknown>> {
  const entity = SRV_SPEC.entities[entityName]!;
  const tbl = quoteIdent(entity.table);
  const repo: ReadRepo<Record<string, unknown>> = {
    async findByIdForUpdate(id: string) {
      const col = new ParamCollector(tx.dialect);
      const lockSql = tx.dialect === "postgres" ? " FOR UPDATE" : "";
      const rows = await tx.query<Record<string, unknown>>(
        \`SELECT * FROM \${tbl} WHERE "id" = \${col.add(id)} LIMIT 1\${lockSql}\`,
        col.values,
      );
      return rows[0] ? convertRow(rows[0], entity, tx.dialect) : null;
    },
    async findById(id: string) {
      const col = new ParamCollector(tx.dialect);
      const rows = await tx.query<Record<string, unknown>>(
        \`SELECT * FROM \${tbl} WHERE "id" = \${col.add(id)} LIMIT 1\`,
        col.values,
      );
      return rows[0] ? convertRow(rows[0], entity, tx.dialect) : null;
    },
    async findOne(where: Partial<Record<string, unknown>>) {
      const rows = await repo.findMany(where, { limit: 1 });
      return rows[0] ?? null;
    },
    async findMany(
      where?: Partial<Record<string, unknown>>,
      opts?: FindManyOptions<Record<string, unknown>>,
    ) {
      const col = new ParamCollector(tx.dialect);
      const whereSql = buildWhereClause(entityName, entity, where, col);
      let orderSql = "";
      if (opts?.orderBy && opts.orderBy.length > 0) {
        const parts = opts.orderBy.map((o) => {
          if (!Object.hasOwn(entity.fields, o.field)) {
            throw new Error(\`Unknown orderBy column "\${o.field}" on "\${entityName}".\`);
          }
          const dir = o.dir === "desc" ? "DESC" : "ASC";
          return \`\${quoteIdent(o.field)} \${dir}\`;
        });
        orderSql = \` ORDER BY \${parts.join(", ")}\`;
      }
      let limitSql = "";
      if (opts?.limit !== undefined) {
        if (!Number.isInteger(opts.limit) || opts.limit < 1) {
          throw new Error(\`Invalid limit "\${String(opts.limit)}"; must be integer >= 1.\`);
        }
        limitSql = \` LIMIT \${col.add(opts.limit)}\`;
      }
      const rows = await tx.query<Record<string, unknown>>(
        \`SELECT * FROM \${tbl}\${whereSql}\${orderSql}\${limitSql}\`,
        col.values,
      );
      return rows.map((r) => convertRow(r, entity, tx.dialect));
    },
    async count(where?: Partial<Record<string, unknown>>) {
      const col = new ParamCollector(tx.dialect);
      const whereSql = buildWhereClause(entityName, entity, where, col);
      const rows = await tx.query<Record<string, unknown>>(
        \`SELECT COUNT(*) AS cnt FROM \${tbl}\${whereSql}\`,
        col.values,
      );
      return Number(rows[0]?.cnt ?? 0);
    },
    async exists(where: Partial<Record<string, unknown>>) {
      const col = new ParamCollector(tx.dialect);
      const whereSql = buildWhereClause(entityName, entity, where, col);
      const rows = await tx.query<Record<string, unknown>>(
        \`SELECT 1 AS ok FROM \${tbl}\${whereSql} LIMIT 1\`,
        col.values,
      );
      return rows.length > 0;
    },
  };
  return repo;
}

/** Write boundary: ints stay exact and every timestamp is stored in one sortable form. */
function normalizeForWrite(row: Record<string, unknown>, entity: EntityDef, entityName: string): void {
  for (const [k, fdef] of Object.entries(entity.fields)) {
    const v = row[k];
    if (v === undefined || v === null || fdef.array) continue;
    if (fdef.type === "int" && typeof v === "number" && !Number.isSafeInteger(v)) {
      throw new Error(\`Unsafe integer for "\${entityName}.\${k}": \${String(v)}\`);
    }
    if (fdef.type === "timestamp") {
      const iso = v instanceof Date ? v.toISOString() : canonicalTimestamp(v);
      if (iso === null) {
        throw new Error(\`Invalid timestamp for "\${entityName}.\${k}": \${String(v)}\`);
      }
      row[k] = iso;
    }
  }
}

function makeReadWriteRepo(
  tx: DbExecutor,
  entityName: string,
  actorId: string | null,
): ReadWriteRepo<Record<string, unknown>> {
  const entity = SRV_SPEC.entities[entityName]!;
  const tbl = quoteIdent(entity.table);
  const read = makeReadRepo(tx, entityName);

  return {
    ...read,
    async insert(data: Partial<Record<string, unknown>>) {
      const now = new Date().toISOString();
      const row: Record<string, unknown> = { ...data };
      for (const [fname, fdef] of Object.entries(entity.fields)) {
        if (row[fname] === undefined) {
          if (fdef.generated === "uuidv7") {
            row[fname] = generateUuidV7();
          } else if (fdef.generated === "now") {
            row[fname] = now;
          } else if (fdef.default !== undefined) {
            row[fname] = fdef.default;
          } else if (fname === "created_by_id" && fdef.system && actorId) {
            row[fname] = actorId;
          } else if (fdef.nullable) {
            row[fname] = null;
          }
        }
      }
      normalizeForWrite(row, entity, entityName);
      const cols = Object.keys(row).filter((k) => Object.hasOwn(entity.fields, k));
      const collector = new ParamCollector(tx.dialect);
      const colSql = cols.map(quoteIdent).join(", ");
      const valSql = cols
        .map((k) => {
          const fdef = entity.fields[k]!;
          const v = row[k];
          if (fdef.type === "json" && v !== null && typeof v !== "string") {
            return collector.add(JSON.stringify(v));
          }
          return collector.add(v);
        })
        .join(", ");
      await tx.execute(\`INSERT INTO \${tbl} (\${colSql}) VALUES (\${valSql})\`, collector.values);
      return convertRow(row, entity, tx.dialect);
    },
    async update(
      id: string,
      patch: Partial<Record<string, unknown>>,
      opts?: { expectedVersion?: number },
    ) {
      const updates: Record<string, unknown> = { ...patch };
      if ("updated_at" in entity.fields && updates.updated_at === undefined) {
        updates.updated_at = new Date().toISOString();
      }
      const optLockField = Object.entries(entity.fields).find(
        ([, f]) => f.optimistic_lock === true,
      )?.[0];
      normalizeForWrite(updates, entity, entityName);
      const cols = Object.keys(updates).filter((k) => Object.hasOwn(entity.fields, k) && k !== "id");
      const collector = new ParamCollector(tx.dialect);
      const setParts = cols.map((k) => {
        const fdef = entity.fields[k]!;
        const v = updates[k];
        const bound =
          fdef.type === "json" && v !== null && typeof v !== "string"
            ? collector.add(JSON.stringify(v))
            : collector.add(v);
        return \`\${quoteIdent(k)} = \${bound}\`;
      });
      if (optLockField && !(optLockField in updates)) {
        setParts.push(\`\${quoteIdent(optLockField)} = \${quoteIdent(optLockField)} + 1\`);
      }
      const setSql = setParts.join(", ");
      let whereSql = \`"id" = \${collector.add(id)}\`;
      if (opts?.expectedVersion !== undefined) {
        if (!optLockField) throw new Error(\`Entity "\${entityName}" has no optimistic_lock field.\`);
        whereSql += \` AND \${quoteIdent(optLockField)} = \${collector.add(opts.expectedVersion)}\`;
      }
      const res = await tx.execute(\`UPDATE \${tbl} SET \${setSql} WHERE \${whereSql}\`, collector.values);
      if (res.changes === 0 && opts?.expectedVersion !== undefined) {
        throw new SrvDomainError(
          "VersionConflict",
          409,
          \`"\${entityName}" row "\${id}" was changed by another request.\`,
        );
      }
      const updated = await read.findById(id);
      if (!updated) throw new Error(\`Updated row "\${id}" not found in "\${entityName}".\`);
      return updated;
    },
    async delete(id: string) {
      const collector = new ParamCollector(tx.dialect);
      await tx.execute(\`DELETE FROM \${tbl} WHERE "id" = \${collector.add(id)}\`, collector.values);
    },
  };
}

function own<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
}

function canManageChoiceSet(setKey: string, role: string): boolean {
  const cs = own(SRV_SPEC.choice_sets, setKey);
  if (!cs) return false;
  return cs.managed_by_roles.includes(role);
}

const OPTION_INPUTS: Record<string, Record<string, FieldDef>> = {
  create: {
    set_key: { type: "string" },
    key: { type: "string", constraints: { min_len: 1, max_len: 64 } },
    label: { type: "string", constraints: { min_len: 1, max_len: 200 } },
    color: { type: "string", nullable: true, constraints: { max_len: 32 } },
    sort_order: { type: "int", optional: true, constraints: { min: 0 } },
  },
  update: {
    id: { type: "uuid" },
    label: { type: "string", optional: true, constraints: { min_len: 1, max_len: 200 } },
    color: { type: "string", nullable: true, constraints: { max_len: 32 } },
    sort_order: { type: "int", optional: true, constraints: { min: 0 } },
  },
  reorder: { set_key: { type: "string" }, ordered_ids: { type: "uuid", array: true } },
  archive: { id: { type: "uuid" } },
};

async function handleSystemOptions(
  req: Request,
  url: URL,
  config: ServerConfig,
): Promise<Response | null> {
  if (!url.pathname.startsWith("/v1/system/options/")) return null;
  const segment = decodeURIComponent(url.pathname.slice("/v1/system/options/".length));
  const readers = req.method === "GET" ? own(CHOICE_SET_READERS, segment) : undefined;
  const auth =
    (await config.authenticate(req)) ?? (readers ? resolveAnonymousAuth(readers) : null);
  if (!auth) {
    return problemResponse(401, "Unauthorized", "Authentication required.");
  }
  const clientDef = own(SRV_SPEC.clients, auth.clientId);
  if (!clientDef || clientDef.auth !== auth.authMethod) {
    return problemResponse(401, "Unauthorized", "Client authentication method mismatch.");
  }
  if (clientDef.actor_kind !== auth.actor.kind) {
    return problemResponse(403, "ActorKindNotAllowed", "Actor kind does not match client profile.");
  }
  if (!hasKnownRole(auth)) {
    return problemResponse(401, "Unauthorized", "Unknown actor role.");
  }

  // GET /v1/system/options/{set_key}
  if (req.method === "GET") {
    const setKey = segment;
    if (!own(SRV_SPEC.choice_sets, setKey) || !readers) {
      return problemResponse(404, "ChoiceSetNotFound", \`Choice set "\${setKey}" does not exist.\`);
    }
    if (!readers.includes(auth.clientId)) {
      return problemResponse(
        403,
        "ClientNotAllowed",
        \`Client "\${auth.clientId}" is not allowed to read "\${setKey}".\`,
      );
    }
    const includeArchived = url.searchParams.get("include_archived") === "true";
    if (includeArchived && !canManageChoiceSet(setKey, auth.actor.role)) {
      return problemResponse(403, "Forbidden", "Only roles that manage the choice set can list archived options.");
    }
    const col = new ParamCollector(config.db.dialect);
    const activeClause = includeArchived
      ? ""
      : config.db.dialect === "postgres"
        ? ' AND "active" = TRUE'
        : ' AND "active" = 1';
    const rows = await config.db.query<Record<string, unknown>>(
      \`SELECT "id", "set_key", "key", "label", "color", "sort_order", "active", "created_at", "updated_at" FROM "_srv_options" WHERE "set_key" = \${col.add(setKey)}\${activeClause} ORDER BY "sort_order" ASC, "key" ASC\`,
      col.values,
    );
    const items = rows.map((r) => ({
      ...r,
      active: r.active === 1 || r.active === true,
    }));
    return jsonResponse({ items });
  }

  if (req.method !== "POST") {
    return problemResponse(405, "MethodNotAllowed", "Unsupported HTTP method.");
  }
  if (auth.actor.kind === "anonymous") {
    return problemResponse(403, "Forbidden", "Anonymous actors cannot modify options.");
  }
  // A choice set cannot declare its own clients, so writes follow the safe default: default-exposed only.
  if (clientDef.default_exposed !== true) {
    return problemResponse(403, "ClientNotAllowed", \`Client "\${auth.clientId}" cannot modify options.\`);
  }

  const action = segment;
  const inputSchema = own(OPTION_INPUTS, action);
  if (!inputSchema) {
    return problemResponse(404, "NotFound", \`Unknown options action "\${action}".\`);
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return problemResponse(422, "ValidationError", "Expected JSON object body.");
  }
  const bodyErrors = validateFieldValues(inputSchema, body, SRV_SPEC.types);
  if (bodyErrors.length > 0) {
    return problemResponse(422, "ValidationError", "Input validation failed.", bodyErrors);
  }

  if (action === "create") {
    const setKey = String(body.set_key ?? "");
    const key = String(body.key ?? "");
    const label = String(body.label ?? "");
    const color = body.color === undefined || body.color === null ? null : String(body.color);
    const sortOrder = typeof body.sort_order === "number" ? body.sort_order : 0;
    if (!own(SRV_SPEC.choice_sets, setKey)) {
      return problemResponse(404, "ChoiceSetNotFound", \`Choice set "\${setKey}" does not exist.\`);
    }
    if (!canManageChoiceSet(setKey, auth.actor.role)) {
      return problemResponse(403, "Forbidden", \`Role "\${auth.actor.role}" cannot manage "\${setKey}".\`);
    }
    if (!key || !label) {
      return problemResponse(422, "ValidationError", "key and label are required.");
    }
    const id = generateUuidV7();
    const now = new Date().toISOString();
    const col = new ParamCollector(config.db.dialect);
    try {
      await config.db.execute(
        \`INSERT INTO "_srv_options" ("id", "set_key", "key", "label", "color", "sort_order", "active", "created_at", "updated_at") VALUES (\${col.add(id)}, \${col.add(setKey)}, \${col.add(key)}, \${col.add(label)}, \${col.add(color)}, \${col.add(sortOrder)}, \${col.add(true)}, \${col.add(now)}, \${col.add(now)})\`,
        col.values,
      );
    } catch (err) {
      if (mapDbError(err)?.status !== 409) throw err;
      return problemResponse(409, "OptionExists", \`Option "\${key}" already exists in "\${setKey}".\`);
    }
    return jsonResponse({ id, set_key: setKey, key, label, color, sort_order: sortOrder, active: true, created_at: now, updated_at: now }, 201);
  }

  if (action === "update") {
    const id = String(body.id ?? "");
    if (!id) return problemResponse(422, "ValidationError", "id is required.");
    const colFind = new ParamCollector(config.db.dialect);
    const found = await config.db.query<Record<string, unknown>>(
      \`SELECT * FROM "_srv_options" WHERE "id" = \${colFind.add(id)} LIMIT 1\`,
      colFind.values,
    );
    const existing = found[0];
    if (!existing) return problemResponse(404, "OptionNotFound", \`Option "\${id}" not found.\`);
    if (!canManageChoiceSet(String(existing.set_key), auth.actor.role)) {
      return problemResponse(403, "Forbidden", "Not allowed to update this option.");
    }
    const label = body.label !== undefined ? String(body.label) : String(existing.label);
    const color = body.color !== undefined ? (body.color === null ? null : String(body.color)) : (existing.color ?? null);
    const sortOrder = typeof body.sort_order === "number" ? body.sort_order : Number(existing.sort_order ?? 0);
    const now = new Date().toISOString();
    const colUpd = new ParamCollector(config.db.dialect);
    await config.db.execute(
      \`UPDATE "_srv_options" SET "label" = \${colUpd.add(label)}, "color" = \${colUpd.add(color)}, "sort_order" = \${colUpd.add(sortOrder)}, "updated_at" = \${colUpd.add(now)} WHERE "id" = \${colUpd.add(id)}\`,
      colUpd.values,
    );
    return jsonResponse({
      id,
      set_key: existing.set_key,
      key: existing.key,
      label,
      color,
      sort_order: sortOrder,
      active: existing.active === 1 || existing.active === true,
      created_at: existing.created_at,
      updated_at: now,
    });
  }

  if (action === "reorder") {
    const setKey = String(body.set_key ?? "");
    const ids = Array.isArray(body.ordered_ids) ? body.ordered_ids.map(String) : [];
    if (!own(SRV_SPEC.choice_sets, setKey)) {
      return problemResponse(404, "ChoiceSetNotFound", \`Choice set "\${setKey}" does not exist.\`);
    }
    if (!canManageChoiceSet(setKey, auth.actor.role)) {
      return problemResponse(403, "Forbidden", "Not allowed to reorder options.");
    }
    const now = new Date().toISOString();
    await config.db.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) {
        const col = new ParamCollector(tx.dialect);
        await tx.execute(
          \`UPDATE "_srv_options" SET "sort_order" = \${col.add(i)}, "updated_at" = \${col.add(now)} WHERE "id" = \${col.add(ids[i]!)} AND "set_key" = \${col.add(setKey)}\`,
          col.values,
        );
      }
    });
    return jsonResponse({ ok: true, set_key: setKey, ordered_ids: ids });
  }

  if (action === "archive") {
    const id = String(body.id ?? "");
    if (!id) return problemResponse(422, "ValidationError", "id is required.");
    const colFind = new ParamCollector(config.db.dialect);
    const found = await config.db.query<Record<string, unknown>>(
      \`SELECT * FROM "_srv_options" WHERE "id" = \${colFind.add(id)} LIMIT 1\`,
      colFind.values,
    );
    const existing = found[0];
    if (!existing) return problemResponse(404, "OptionNotFound", \`Option "\${id}" not found.\`);
    if (!canManageChoiceSet(String(existing.set_key), auth.actor.role)) {
      return problemResponse(403, "Forbidden", "Not allowed to archive this option.");
    }
    const now = new Date().toISOString();
    const colUpd = new ParamCollector(config.db.dialect);
    await config.db.execute(
      \`UPDATE "_srv_options" SET "active" = \${colUpd.add(false)}, "updated_at" = \${colUpd.add(now)} WHERE "id" = \${colUpd.add(id)}\`,
      colUpd.values,
    );
    return jsonResponse({ id, set_key: existing.set_key, active: false });
  }

  return problemResponse(404, "NotFound", \`Unknown options action "\${action}".\`);
}

export function createServer(config: ServerConfig): { fetch(req: Request): Promise<Response> } {
  const { db, authenticate, handlers } = config;

  const requestTime = (): string => (config.now?.() ?? new Date()).toISOString();

  const internalError = (err: unknown, info: Omit<ErrorInfo, "errorId">): Response => {
    const errorId = generateUuidV7();
    try {
      if (config.onError) config.onError(err, { ...info, errorId });
      else console.error("[srv] InternalError", { ...info, errorId }, err);
    } catch {
      // a throwing log hook must not change the response
    }
    return problemResponse(
      500,
      "InternalError",
      "An unexpected internal error occurred.",
      undefined,
      errorId,
    );
  };

  const route = async (req: Request): Promise<Response> => {
    const url = new URL(req.url, "http://localhost");

    // Health check
    if (req.method === "GET" && url.pathname === "/v1/health") {
      try {
        await db.query("SELECT 1 AS ok");
      } catch {
        return problemResponse(503, "DatabaseUnavailable", "The database does not respond.");
      }
      return jsonResponse({ status: "ok", service: SRV_SPEC.service });
    }

    if (req.method === "POST") {
      const rejected = rejectUnsafePost(req, config);
      if (rejected) return rejected;
    }

    // Built-in dynamic choice_sets (_srv_options) endpoints
    if (url.pathname.startsWith("/v1/system/options/")) {
      const res = await handleSystemOptions(req, url, config);
      if (res) return res;
    }

    // POST /v1/views/{viewName}
    if (req.method === "POST" && url.pathname.startsWith("/v1/views/")) {
      const viewName = decodeURIComponent(url.pathname.slice("/v1/views/".length));
      try {
        const viewDef = own(SRV_SPEC.views, viewName);
        const auth =
          (await authenticate(req)) ??
          (viewDef ? resolveAnonymousAuth(viewDef.clients) : null);
        if (!auth) return problemResponse(401, "Unauthorized", "Authentication required.");
        const clientDef = own(SRV_SPEC.clients, auth.clientId);
        if (!clientDef) return problemResponse(403, "ClientNotAllowed", "Unknown client.");
        if (clientDef.auth !== auth.authMethod) {
          return problemResponse(401, "Unauthorized", "Client authentication method mismatch.");
        }
        if (clientDef.actor_kind !== auth.actor.kind) {
          return problemResponse(403, "ActorKindNotAllowed", "Actor kind does not match client profile.");
        }
        if (!hasKnownRole(auth)) {
          return problemResponse(401, "Unauthorized", "Unknown actor role.");
        }
        const text = await req.text();
        let rawBody: unknown = {};
        try {
          if (text.trim() !== "") rawBody = JSON.parse(text);
        } catch {
          rawBody = null;
        }
        if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
          return problemResponse(422, "ValidationError", "Request body must be a JSON object.");
        }
        const body = rawBody as Record<string, unknown>;
        // Security: NEVER forward untrusted extra_where from HTTP bodies!
        const result = await executeView(
          db,
          viewName,
          {
            params: body.params as Record<string, unknown> | undefined,
            sort_by: body.sort_by as Array<{ field: string; dir: "asc" | "desc" }> | undefined,
            cursor: body.cursor as string | undefined,
            limit: body.limit as number | undefined,
          },
          {
            actor: auth.actor,
            clientId: auth.clientId,
            now: requestTime(),
          },
        );
        return jsonResponse(result);
      } catch (err) {
        if (err instanceof SrvDomainError) {
          return problemResponse(err.httpStatus, err.code, err.message, err.fieldErrors);
        }
        return mapDbError(err) ?? internalError(err, { route: "view", name: viewName });
      }
    }

    // POST /v1/commands/{commandName} — Deterministic 10-step command pipeline
    if (req.method === "POST" && url.pathname.startsWith("/v1/commands/")) {
      const commandName = decodeURIComponent(url.pathname.slice("/v1/commands/".length));
      const cmdDef = own(SRV_SPEC.commands, commandName);
      if (!cmdDef) {
        return problemResponse(404, "CommandNotFound", \`Command "\${commandName}" does not exist.\`);
      }

      // One Forbidden for "not allowed" and for a missing target with on_not_found: "forbid",
      // so the two responses are byte-identical.
      const forbidden = () =>
        new SrvDomainError(
          "Forbidden",
          403,
          \`Actor is not allowed to execute command "\${commandName}".\`,
        );

      let claimedKey: string | null = null;
      let actorIdForKey = "anonymous";
      let claimStamp = "";
      let completedExpiresAt = "";

      try {
        // Step 1: Authenticate & verify client auth method + actor kind
        const auth = (await authenticate(req)) ?? resolveAnonymousAuth(cmdDef.clients);
        if (!auth) return problemResponse(401, "Unauthorized", "Authentication required.");
        const clientDef = own(SRV_SPEC.clients, auth.clientId);
        if (!clientDef) return problemResponse(403, "ClientNotAllowed", "Unknown client.");
        if (clientDef.auth !== auth.authMethod) {
          return problemResponse(401, "Unauthorized", "Client authentication method mismatch.");
        }
        if (clientDef.actor_kind !== auth.actor.kind) {
          return problemResponse(403, "ActorKindNotAllowed", "Actor kind does not match client profile.");
        }
        if (!hasKnownRole(auth)) {
          return problemResponse(401, "Unauthorized", "Unknown actor role.");
        }

        // Step 2: Client allowlist check
        if (!cmdDef.clients.includes(auth.clientId)) {
          return problemResponse(
            403,
            "ClientNotAllowed",
            \`Client "\${auth.clientId}" is not allowed to execute "\${commandName}".\`,
          );
        }

        // Step 3: Validate Idempotency-Key header
        const idemKey = parseIdempotencyKey(req.headers.get("Idempotency-Key"));
        if (cmdDef.idempotency === "required" && !idemKey) {
          return problemResponse(
            400,
            "MissingIdempotencyKey",
            \`Command "\${commandName}" requires an Idempotency-Key header.\`,
          );
        }

        // Step 4: Parse & validate input schema, then apply defaults
        const rawBody = await req.json().catch(() => null);
        if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
          return problemResponse(422, "ValidationError", "Request body must be a JSON object.");
        }
        const validationErrors = validateFieldValues(
          cmdDef.input,
          rawBody as Record<string, unknown>,
          SRV_SPEC.types,
        );
        if (validationErrors.length > 0) {
          return problemResponse(422, "ValidationError", "Input validation failed.", validationErrors);
        }
        const input = canonicalizeTimestamps(
          cmdDef.input,
          applyFieldDefaults(cmdDef.input, rawBody as Record<string, unknown>),
        );

        const invalidates = SRV_SPEC.derived?.invalidation_map?.[commandName] ?? [];
        const requestHash = sha256(canonicalJson(input));
        actorIdForKey = auth.actor.id ?? "anonymous";

        // Step 5: Atomic idempotency claim (INSERT ... ON CONFLICT DO NOTHING, with TTL reclaim)
        if (idemKey && cmdDef.idempotency !== "none") {
          const ttlSec = cmdDef.idempotency_ttl_seconds ?? 86400;
          const now = new Date();
          const nowIso = now.toISOString();
          const expiresAt = new Date(now.getTime() + ttlSec * 1000).toISOString();
          // An unfinished claim only holds a short lease, so a crashed process cannot lock the key for the full TTL.
          const leaseSec = Math.min(ttlSec, config.idempotencyLeaseSeconds ?? 60);
          const leaseExpiresAt = new Date(now.getTime() + leaseSec * 1000).toISOString();

          const tryClaim = async () => {
            const claimCol = new ParamCollector(db.dialect);
            return db.execute(
              \`INSERT INTO "_srv_idempotency" ("actor_id", "command", "idem_key", "request_hash", "status", "created_at", "expires_at") VALUES (\${claimCol.add(actorIdForKey)}, \${claimCol.add(commandName)}, \${claimCol.add(idemKey)}, \${claimCol.add(requestHash)}, 'in_progress', \${claimCol.add(nowIso)}, \${claimCol.add(leaseExpiresAt)}) ON CONFLICT ("actor_id", "command", "idem_key") DO NOTHING\`,
              claimCol.values,
            );
          };

          let claimRes = await tryClaim();
          if (claimRes.changes === 0) {
            const lookCol = new ParamCollector(db.dialect);
            let existingRows = await db.query<Record<string, unknown>>(
              \`SELECT * FROM "_srv_idempotency" WHERE "actor_id" = \${lookCol.add(actorIdForKey)} AND "command" = \${lookCol.add(commandName)} AND "idem_key" = \${lookCol.add(idemKey)} LIMIT 1\`,
              lookCol.values,
            );
            let existing = existingRows[0];
            if (existing && toEpochMs(existing.expires_at) <= now.getTime()) {
              const delExpCol = new ParamCollector(db.dialect);
              await db.execute(
                \`DELETE FROM "_srv_idempotency" WHERE "actor_id" = \${delExpCol.add(actorIdForKey)} AND "command" = \${delExpCol.add(commandName)} AND "idem_key" = \${delExpCol.add(idemKey)} AND "expires_at" <= \${delExpCol.add(nowIso)}\`,
                delExpCol.values,
              );
              claimRes = await tryClaim();
              if (claimRes.changes === 0) {
                const relookCol = new ParamCollector(db.dialect);
                existingRows = await db.query<Record<string, unknown>>(
                  \`SELECT * FROM "_srv_idempotency" WHERE "actor_id" = \${relookCol.add(actorIdForKey)} AND "command" = \${relookCol.add(commandName)} AND "idem_key" = \${relookCol.add(idemKey)} LIMIT 1\`,
                  relookCol.values,
                );
                existing = existingRows[0];
              }
            }
            if (claimRes.changes === 0) {
              if (!existing) {
                return problemResponse(409, "IdempotencyConflict", "Concurrent request in progress.");
              }
              if (existing.request_hash !== requestHash) {
                return problemResponse(
                  422,
                  "IdempotencyKeyReused",
                  "Idempotency-Key was already used with a different request payload.",
                );
              }
              if (existing.status === "completed") {
                const replayStatus = Number(existing.response_status ?? 200);
                const isProblem = replayStatus >= 400;
                const savedInv = existing.invalidates_json
                  ? String(existing.invalidates_json)
                  : JSON.stringify(invalidates);
                return new Response(String(existing.response_body ?? "{}"), {
                  status: replayStatus,
                  headers: {
                    "Content-Type": isProblem
                      ? "application/problem+json; charset=utf-8"
                      : "application/json; charset=utf-8",
                    ...SECURITY_HEADERS,
                    "Idempotent-Replayed": "true",
                    ...(isProblem ? {} : { "X-Srv-Invalidates": savedInv }),
                  },
                });
              }
              return problemResponse(
                409,
                "IdempotencyConflict",
                "A request with this Idempotency-Key is currently in progress. Retry with the same key.",
              );
            }
          }
          claimedKey = idemKey;
          claimStamp = nowIso;
          completedExpiresAt = expiresAt;
        }

        // Steps 6–10 inside database transaction
        const result = await db.transaction(async (tx) => {
          // Validate choice_set fields against _srv_options (reject unknown or archived options!)
          for (const [fname, fdef] of Object.entries(cmdDef.input)) {
            if (!fdef.choice_set) continue;
            const val = input[fname];
            if (val === undefined || val === null) continue;
            const optCol = new ParamCollector(tx.dialect);
            const optRows = await tx.query<Record<string, unknown>>(
              \`SELECT "id", "set_key", "active" FROM "_srv_options" WHERE "id" = \${optCol.add(val)} LIMIT 1\`,
              optCol.values,
            );
            const opt = optRows[0];
            if (!opt || opt.set_key !== fdef.choice_set) {
              throw new SrvDomainError(
                "InvalidOption",
                422,
                \`Option "\${String(val)}" does not exist in choice set "\${fdef.choice_set}".\`,
              );
            }
            if (opt.active !== 1 && opt.active !== true) {
              throw new SrvDomainError(
                "OptionArchived",
                422,
                \`Option "\${String(val)}" in choice set "\${fdef.choice_set}" is archived.\`,
              );
            }
          }

          // Step 7: Pre-load target (with FOR UPDATE on PostgreSQL)
          let targetRow: Record<string, unknown> | undefined;
          let targetEntity: EntityDef | undefined;
          if (cmdDef.target) {
            targetEntity = SRV_SPEC.entities[cmdDef.target.entity]!;
            const targetField = cmdDef.target.field ?? "id";
            const needsRowLock =
              cmdDef.target.lock === "for_update" || cmdDef.target.optimistic_lock_param !== undefined;
            const lockSql = tx.dialect === "postgres" && needsRowLock ? " FOR UPDATE" : "";
            const tCol = new ParamCollector(tx.dialect);
            const targetRows = await tx.query<Record<string, unknown>>(
              \`SELECT * FROM \${quoteIdent(targetEntity.table)} WHERE \${quoteIdent(targetField)} = \${tCol.add(input[cmdDef.target.by])} LIMIT 1\${lockSql}\`,
              tCol.values,
            );
            if (!targetRows[0]) {
              if (cmdDef.target.on_not_found === "forbid") {
                throw forbidden();
              }
              const status = cmdDef.errors[cmdDef.target.not_found_error] ?? 404;
              throw new SrvDomainError(
                cmdDef.target.not_found_error,
                status,
                \`Target "\${cmdDef.target.name}" not found.\`,
              );
            }
            targetRow = convertRow(targetRows[0], targetEntity, tx.dialect);
          }

          // Step 8: Evaluate command.access BEFORE optimistic lock check
          // (prevents leaking version conflicts to unauthorized callers)
          let allowed = false;
          if (policyHasExists(cmdDef.access) && cmdDef.target && targetEntity && targetRow) {
            const pCol = new ParamCollector(tx.dialect);
            const targetIdPh = pCol.add(targetRow.id);
            const policySql = compilePolicy(cmdDef.access, {
              spec: SRV_SPEC,
              baseEntity: targetEntity,
              baseAlias: "_tgt",
              actor: auth.actor,
              input,
              now: requestTime(),
              target: { name: cmdDef.target.name, entity: targetEntity, row: targetRow, alias: "_tgt" },
              collector: pCol,
              hopCounter: { value: 0 },
            });
            const checkRows = await tx.query<Record<string, unknown>>(
              \`SELECT 1 AS ok FROM \${quoteIdent(targetEntity.table)} "_tgt" WHERE "_tgt"."id" = \${targetIdPh} AND \${policySql} LIMIT 1\`,
              pCol.values,
            );
            allowed = checkRows.length > 0;
          } else {
            allowed = evaluatePolicyInMemory(cmdDef.access, {
              actor: auth.actor,
              input,
              now: requestTime(),
              target:
                cmdDef.target && targetRow
                  ? { name: cmdDef.target.name, row: targetRow }
                  : undefined,
            });
          }
          if (!allowed) throw forbidden();

          // Step 9: Optimistic lock check (only for authorized callers!)
          if (cmdDef.target?.optimistic_lock_param && targetEntity && targetRow) {
            const optLockEntry = Object.entries(targetEntity.fields).find(
              ([, f]) => f.optimistic_lock === true,
            );
            const optLockField = optLockEntry?.[0] ?? "version";
            const expected = input[cmdDef.target.optimistic_lock_param];
            if (targetRow[optLockField] !== expected) {
              const errCode = cmdDef.target.conflict_error ?? "VersionConflict";
              const status = cmdDef.errors[errCode] ?? 409;
              throw new SrvDomainError(
                errCode,
                status,
                \`Version conflict: expected \${String(expected)}, actual \${String(targetRow[optLockField])}.\`,
              );
            }
          }

          // Step 10: Build capability-sandboxed context & invoke manual handler
          const txRepos: Record<string, unknown> = {};
          const writeSet = new Set(cmdDef.writes);
          for (const ename of new Set([...cmdDef.reads, ...cmdDef.writes])) {
            txRepos[ename] = writeSet.has(ename)
              ? makeReadWriteRepo(tx, ename, auth.actor.id)
              : makeReadRepo(tx, ename);
          }

          const emitFns: Record<string, (payload: unknown) => Promise<void>> = {};
          for (const evName of cmdDef.emits) {
            emitFns[evName] = async (payload: unknown) => {
              const payloadErrors = validateFieldValues(
                own(SRV_SPEC.events, evName)?.payload ?? {},
                (payload ?? {}) as Record<string, unknown>,
                SRV_SPEC.types,
              );
              if (payloadErrors.length > 0) {
                throw new Error(\`Invalid payload for event "\${evName}": \${JSON.stringify(payloadErrors)}\`);
              }
              const eCol = new ParamCollector(tx.dialect);
              await tx.execute(
                \`INSERT INTO "_srv_outbox" ("id", "event_name", "payload_json", "actor_id", "command", "idempotency_key", "created_at") VALUES (\${eCol.add(generateUuidV7())}, \${eCol.add(evName)}, \${eCol.add(JSON.stringify(payload))}, \${eCol.add(auth.actor.id)}, \${eCol.add(commandName)}, \${eCol.add(idemKey)}, \${eCol.add(new Date().toISOString())})\`,
                eCol.values,
              );
            };
          }

          const ctx: Record<string, unknown> = {
            actor: auth.actor,
            client: auth.clientId,
            tx: txRepos,
            emit: emitFns,
          };
          if (cmdDef.target && targetRow) {
            ctx.target = { [cmdDef.target.name]: targetRow };
          }
          if (cmdDef.uses_ports && cmdDef.uses_ports.length > 0) {
            const scopedPorts: Record<string, unknown> = {};
            const allPorts = (config as unknown as { ports?: Record<string, unknown> }).ports ?? {};
            for (const pName of cmdDef.uses_ports) {
              scopedPorts[pName] = allPorts[pName];
            }
            ctx.ports = scopedPorts;
          }

          const handler = (handlers as unknown as Record<string, (i: unknown, c: unknown) => Promise<unknown>>)[
            commandName
          ];
          if (!handler) {
            throw new Error(\`No handler registered for command "\${commandName}".\`);
          }
          let raw: unknown;
          try {
            raw = await handler(input, ctx);
          } catch (err) {
            // The declared errors are a closed contract: an undeclared code is a handler bug, not an API response.
            if (
              err instanceof SrvDomainError &&
              err.code !== "VersionConflict" &&
              !Object.hasOwn(cmdDef.errors, err.code)
            ) {
              throw new Error(\`Handler "\${commandName}" threw undeclared error code "\${err.code}".\`, {
                cause: err,
              });
            }
            throw err;
          }
          // Only declared output fields leave the server: ctx.tx reads bypass row and field policies.
          const data: Record<string, unknown> = {};
          if (raw !== null && typeof raw === "object") {
            for (const key of Object.keys(cmdDef.output)) {
              const v = (raw as Record<string, unknown>)[key];
              if (v !== undefined) data[key] = v;
            }
          }
          const responseBody = JSON.stringify({
            data,
            meta: {
              command: commandName,
              invalidates,
            },
          });

          // Mark idempotency row completed atomically inside the same TX
          if (claimedKey) {
            const updCol = new ParamCollector(tx.dialect);
            const done = await tx.execute(
              \`UPDATE "_srv_idempotency" SET "status" = 'completed', "response_status" = 200, "response_body" = \${updCol.add(responseBody)}, "invalidates_json" = \${updCol.add(JSON.stringify(invalidates))}, "expires_at" = \${updCol.add(completedExpiresAt)} WHERE "actor_id" = \${updCol.add(actorIdForKey)} AND "command" = \${updCol.add(commandName)} AND "idem_key" = \${updCol.add(claimedKey)} AND "status" = 'in_progress' AND "created_at" = \${updCol.add(claimStamp)}\`,
              updCol.values,
            );
            if (done.changes !== 1) {
              throw new SrvDomainError(
                "IdempotencyConflict",
                409,
                "The idempotency claim expired and was taken over by a retry.",
              );
            }
          }

          return responseBody;
        });

        return new Response(result, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...SECURITY_HEADERS,
            "X-Srv-Invalidates": JSON.stringify(invalidates),
          },
        });
      } catch (err) {
        // The status declared by the executing command wins over the one baked into the shared error class.
        const statusOf = (e: SrvDomainError): number =>
          Object.hasOwn(cmdDef.errors, e.code) ? (cmdDef.errors[e.code] ?? e.httpStatus) : e.httpStatus;
        if (claimedKey) {
          const isDomain = err instanceof SrvDomainError && err.code !== "IdempotencyConflict";
          if (isDomain && cmdDef.cache_domain_errors) {
            const problem: ProblemDetails = {
              type: \`\${PROBLEM_BASE}/\${err.code}\`,
              title: err.code,
              status: statusOf(err),
              detail: err.message,
              code: err.code,
              ...(err.fieldErrors && err.fieldErrors.length > 0 ? { errors: err.fieldErrors } : {}),
            };
            const updCol = new ParamCollector(db.dialect);
            await db
              .execute(
                \`UPDATE "_srv_idempotency" SET "status" = 'completed', "response_status" = \${updCol.add(statusOf(err))}, "response_body" = \${updCol.add(JSON.stringify(problem))}, "invalidates_json" = '[]', "expires_at" = \${updCol.add(completedExpiresAt)} WHERE "actor_id" = \${updCol.add(actorIdForKey)} AND "command" = \${updCol.add(commandName)} AND "idem_key" = \${updCol.add(claimedKey)} AND "status" = 'in_progress' AND "created_at" = \${updCol.add(claimStamp)}\`,
                updCol.values,
              )
              .catch(() => {});
          } else {
            // Release key on rollback so retries can succeed cleanly
            const delCol = new ParamCollector(db.dialect);
            await db
              .execute(
                \`DELETE FROM "_srv_idempotency" WHERE "actor_id" = \${delCol.add(actorIdForKey)} AND "command" = \${delCol.add(commandName)} AND "idem_key" = \${delCol.add(claimedKey)} AND "status" = 'in_progress' AND "created_at" = \${delCol.add(claimStamp)}\`,
                delCol.values,
              )
              .catch(() => {});
          }
        }
        if (err instanceof SrvDomainError) {
          return problemResponse(statusOf(err), err.code, err.message, err.fieldErrors);
        }
        const sqlState = (err as { code?: unknown } | null)?.code;
        if (sqlState === "40001" || sqlState === "40P01") {
          const code = cmdDef.target?.conflict_error ?? "ConcurrentUpdate";
          return problemResponse(
            cmdDef.errors[code] ?? 409,
            code,
            "Concurrent update detected. Retry the request.",
          );
        }
        return mapDbError(err) ?? internalError(err, { route: "command", name: commandName });
      }
    }

    if (url.pathname.startsWith("/v1/views/") || url.pathname.startsWith("/v1/commands/")) {
      return problemResponse(405, "MethodNotAllowed", "Use POST for views and commands.");
    }
    return problemResponse(404, "NotFound", \`Route not found: \${req.method} \${url.pathname}\`);
  };

  // fetch() never rejects: anything route() throws becomes a problem response.
  const fetch = async (req: Request): Promise<Response> => {
    try {
      return await route(req);
    } catch (err) {
      if (err instanceof URIError) {
        return problemResponse(400, "BadRequest", "Malformed percent-encoding in request path.");
      }
      if (err instanceof SrvDomainError) {
        return problemResponse(err.httpStatus, err.code, err.message, err.fieldErrors);
      }
      return mapDbError(err) ?? internalError(err, { route: "router", name: "" });
    }
  };

  return { fetch };
}
`;
}
