import {
  type EntityDef,
  type FieldDef,
  has,
  own,
  SRV_OPTION_ENTITY,
  SRV_OPTION_FIELDS,
  type SrvSpec,
  type ViewIncludeDef,
} from "@srv/format";
import type { DbExecutor } from "./adapter.js";
import { ParamCollector, quoteIdent, type SqlDialect } from "./dialect.js";
import { compilePolicy, escapeLikePattern, type RuntimeActor } from "./expr.js";

export interface ViewExtraFilter {
  field: string;
  op: "eq" | "neq" | "lt" | "lte" | "gt" | "gte" | "in" | "contains" | "starts_with";
  value: unknown;
}

export interface ViewQueryRequest {
  params?: Record<string, unknown>;
  sort_by?: Array<{ field: string; dir: "asc" | "desc" }>;
  cursor?: string;
  limit?: number;
  /** Optional extra filters executed strictly against "_guarded" CTE (never base table). */
  extra_where?: ViewExtraFilter[];
  /** Value of request.now in policies: UTC with milliseconds. Defaults to the current time. */
  now?: string;
}

export interface PageInfo {
  has_more: boolean;
  next_cursor: string | null;
}

export interface ViewQueryResult<T = Record<string, unknown>> {
  items: T[];
  page_info: PageInfo;
}

export interface CompiledQuery {
  sql: string;
  params: unknown[];
  protectedFields: string[];
  projectedFields: string[];
  sortFields: Array<{ field: string; dir: "asc" | "desc" }>;
  limit: number;
}

interface CursorPayload {
  /** View and sort order the cursor was issued for. */
  v: string;
  o: string;
  s: unknown[];
  id: string;
}

function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeCursor(cursor: string): CursorPayload {
  let parsed: CursorPayload | undefined;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as CursorPayload;
  } catch {
    // Reported below.
  }
  if (
    !parsed ||
    typeof parsed.id !== "string" ||
    !Array.isArray(parsed.s) ||
    parsed.s.some((v) => typeof v === "object" && v !== null)
  ) {
    throw new Error("Invalid pagination cursor.");
  }
  return parsed;
}

type SortField = { field: string; dir: "asc" | "desc" };
const sortKey = (fields: SortField[]): string => fields.map((s) => `${s.field}:${s.dir}`).join(",");

function convertFieldValue(
  value: unknown,
  fieldDef: FieldDef | undefined,
  dialect: SqlDialect,
): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (!fieldDef) return value;
  if (fieldDef.type === "bool" && dialect === "sqlite") {
    return value === 1 || value === true;
  }
  // The pg driver returns BIGINT as a string, and parses JSONB itself.
  if (fieldDef.type === "int" && typeof value === "string") return Number(value);
  if (fieldDef.type === "json" && typeof value === "string" && dialect === "sqlite") {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

const OP_SQL: Record<string, string> = {
  eq: "=",
  neq: "<>",
  lt: "<",
  lte: "<=",
  gt: ">",
  gte: ">=",
};

function compileGuardedCteParts(
  spec: SrvSpec,
  entityName: string,
  entity: EntityDef,
  actor: RuntimeActor,
  now: string,
  params: Record<string, unknown>,
  requestedFields: string[],
  neededColumns: Set<string>,
  buildRowScopeSql: ((collector: ParamCollector, hopCounter: { value: number }) => string) | null,
  collector: ParamCollector,
): { cteSql: string; outerCols: string[]; protectedFields: string[] } {
  const fieldPolicies = entity.visibility.fields ?? {};
  const protectedFields: string[] = [];
  const cteCols: string[] = [];
  const outerCols: string[] = [];
  const hopCounter = { value: 0 };

  const allCols = [...neededColumns].sort();
  // 1. CTE SELECT list params (collected first)
  for (const col of allCols) {
    const fpol = own(fieldPolicies, col);
    if (fpol) {
      protectedFields.push(col);
      const condVal = compilePolicy(fpol, {
        spec,
        baseEntity: entity,
        baseAlias: "_t",
        actor,
        now,
        params,
        collector,
        hopCounter,
      });
      const condVis = compilePolicy(fpol, {
        spec,
        baseEntity: entity,
        baseAlias: "_t",
        actor,
        now,
        params,
        collector,
        hopCounter,
      });
      cteCols.push(
        `CASE WHEN ${condVal} THEN "_t".${quoteIdent(col)} ELSE NULL END AS ${quoteIdent(col)}`,
      );
      cteCols.push(`CASE WHEN ${condVis} THEN 1 ELSE 0 END AS ${quoteIdent(`__vis_${col}`)}`);
      if (requestedFields.includes(col) || neededColumns.has(col)) {
        outerCols.push(quoteIdent(col));
        outerCols.push(quoteIdent(`__vis_${col}`));
      }
    } else {
      cteCols.push(`"_t".${quoteIdent(col)} AS ${quoteIdent(col)}`);
      outerCols.push(quoteIdent(col));
    }
  }

  // 2. CTE WHERE row policy + row_scope params (collected second)
  const rowPolicySql = compilePolicy(entity.visibility.row, {
    spec,
    baseEntity: entity,
    baseAlias: "_t",
    actor,
    now,
    params,
    collector,
    hopCounter,
  });
  const rowScopeSql = buildRowScopeSql ? buildRowScopeSql(collector, hopCounter) : null;

  const innerWhere = rowScopeSql ? `(${rowPolicySql} AND ${rowScopeSql})` : rowPolicySql;
  const cteSql = `WITH "_guarded" AS (\n  SELECT\n    ${cteCols.join(",\n    ")}\n  FROM ${quoteIdent(entity.table)} "_t"\n  WHERE ${innerWhere}\n)`;
  void entityName;
  return { cteSql, outerCols, protectedFields };
}

function compileGuardedSelect(
  spec: SrvSpec,
  entityName: string,
  entity: EntityDef,
  actor: RuntimeActor,
  now: string,
  params: Record<string, unknown>,
  requestedFields: string[],
  neededColumns: Set<string>,
  buildRowScopeSql: ((collector: ParamCollector, hopCounter: { value: number }) => string) | null,
  buildOuterWheres: (collector: ParamCollector) => string[],
  sortFields: Array<{ field: string; dir: "asc" | "desc" }>,
  limitPlusOne: number | null,
  collector: ParamCollector,
): { sql: string; protectedFields: string[] } {
  const { cteSql, outerCols, protectedFields } = compileGuardedCteParts(
    spec,
    entityName,
    entity,
    actor,
    now,
    params,
    requestedFields,
    neededColumns,
    buildRowScopeSql,
    collector,
  );

  // 3. Outer WHERE params (collected third — strictly after CTE params!)
  const outerWheres = buildOuterWheres(collector);
  const outerWhereSql = outerWheres.length > 0 ? `\nWHERE ${outerWheres.join(" AND ")}` : "";
  const orderParts = sortFields.map(
    (s) => `${quoteIdent(s.field)} ${s.dir.toUpperCase()} NULLS LAST`,
  );
  if (!sortFields.some((s) => s.field === "id")) {
    orderParts.push(`"id" ASC`);
  }
  const orderSql = `\nORDER BY ${orderParts.join(", ")}`;
  // 4. LIMIT param (collected last)
  const limitSql = limitPlusOne !== null ? `\nLIMIT ${collector.add(limitPlusOne)}` : "";

  const sql = `${cteSql}\nSELECT ${outerCols.join(", ")}\nFROM "_guarded"${outerWhereSql}${orderSql}${limitSql}`;
  return { sql, protectedFields };
}

function buildCursorCondition(
  sortFields: Array<{ field: string; dir: "asc" | "desc" }>,
  cursor: CursorPayload,
  collector: ParamCollector,
): string {
  // Tuples: (...sortFields, id)
  const fields = sortFields.some((s) => s.field === "id")
    ? sortFields
    : [...sortFields, { field: "id", dir: "asc" as const }];
  const values = sortFields.some((s) => s.field === "id") ? cursor.s : [...cursor.s, cursor.id];

  const orBranches: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    const eqParts: string[] = [];
    for (let j = 0; j < i; j++) {
      const col = quoteIdent(fields[j]!.field);
      if (values[j] === null || values[j] === undefined) {
        eqParts.push(`${col} IS NULL`);
      } else {
        eqParts.push(`${col} = ${collector.add(values[j])}`);
      }
    }
    const stepCol = quoteIdent(fields[i]!.field);
    if (values[i] === null || values[i] === undefined) {
      // With NULLS LAST, nothing sorts strictly after NULL on this column;
      // fall through to the next tie-breaker column / id.
      eqParts.push("(1 = 0)");
    } else {
      const cmp = fields[i]!.dir === "desc" ? "<" : ">";
      eqParts.push(`(${stepCol} ${cmp} ${collector.add(values[i])} OR ${stepCol} IS NULL)`);
    }
    orBranches.push(`(${eqParts.join(" AND ")})`);
  }
  return `(${orBranches.join(" OR ")})`;
}

export function compileViewQuery(
  spec: SrvSpec,
  viewName: string,
  req: ViewQueryRequest,
  actor: RuntimeActor,
  dialect: SqlDialect,
): CompiledQuery {
  const view = own(spec.views, viewName);
  if (!view) throw new Error(`Unknown view "${viewName}".`);
  const entity = spec.entities[view.from];
  if (!entity) throw new Error(`Unknown entity "${view.from}" for view "${viewName}".`);

  const params = req.params ?? {};
  const now = req.now ?? new Date().toISOString();
  const collector = new ParamCollector(dialect);
  const limits = view.query_limits ?? entity.query_limits ?? {};
  const defaultLimit = limits.default_limit ?? 25;
  const maxLimit = limits.max_limit ?? 100;
  const limit = Math.min(Math.max(1, Math.trunc(req.limit ?? defaultLimit) || 1), maxLimit);

  // Determine sort fields (default to ["id"] when sort_by is omitted)
  const allowedSort = new Set(view.sort_by ?? ["id"]);
  const sortFields: Array<{ field: string; dir: "asc" | "desc" }> = [];
  for (const s of req.sort_by ?? []) {
    if (!allowedSort.has(s.field)) {
      throw new Error(`Sorting by "${s.field}" is not allowed on view "${viewName}".`);
    }
    sortFields.push({ field: s.field, dir: s.dir === "desc" ? "desc" : "asc" });
  }
  if (sortFields.length === 0) {
    sortFields.push({ field: "id", dir: "asc" });
  }

  // Needed columns in CTE
  const neededColumns = new Set<string>(["id", ...view.fields]);
  for (const s of sortFields) neededColumns.add(s.field);
  for (const w of view.where ?? []) neededColumns.add(w.field);
  for (const ew of req.extra_where ?? []) neededColumns.add(ew.field);
  if (view.include) {
    for (const relName of Object.keys(view.include)) {
      const rel = entity.relations?.[relName];
      if (rel?.kind === "belongs_to") {
        neededColumns.add(rel.foreign_key);
      }
    }
  }

  // Row scope builder (evaluated strictly inside CTE WHERE, after SELECT params)
  const buildRowScopeSql = view.row_scope
    ? (c: ParamCollector, hc: { value: number }) =>
        compilePolicy(view.row_scope!, {
          spec,
          baseEntity: entity,
          baseAlias: "_t",
          actor,
          now,
          params,
          collector: c,
          hopCounter: hc,
        })
    : null;

  // Outer WHERE builder (evaluated strictly after CTE params)
  const parsedCursor = req.cursor ? decodeCursor(req.cursor) : null;
  if (
    parsedCursor &&
    (parsedCursor.v !== viewName ||
      parsedCursor.o !== sortKey(sortFields) ||
      parsedCursor.s.length !== sortFields.length)
  ) {
    throw new Error("Invalid pagination cursor.");
  }
  const buildOuterWheres = (c: ParamCollector): string[] => {
    const outerWheres: string[] = [];
    for (const w of view.where ?? []) {
      const val = params[w.param];
      if (val === undefined) {
        if (w.optional) continue;
        throw new Error(`Missing required view parameter "${w.param}".`);
      }
      if (w.op === "in") {
        if (!Array.isArray(val) || val.length === 0) {
          outerWheres.push("(1 = 0)");
        } else {
          const ph = val.map((v) => c.add(v)).join(", ");
          outerWheres.push(`${quoteIdent(w.field)} IN (${ph})`);
        }
      } else if (w.op === "contains" || w.op === "starts_with") {
        const needle = String(val ?? "");
        const pattern =
          w.op === "contains" ? `%${escapeLikePattern(needle)}%` : `${escapeLikePattern(needle)}%`;
        const ph = c.add(pattern);
        outerWheres.push(
          c.dialect === "postgres"
            ? `${quoteIdent(w.field)} ILIKE ${ph} ESCAPE '\\'`
            : `srv_lower(${quoteIdent(w.field)}) LIKE srv_lower(${ph}) ESCAPE '\\'`,
        );
      } else if (val === null && (w.op === "eq" || w.op === "neq")) {
        outerWheres.push(
          w.op === "eq" ? `${quoteIdent(w.field)} IS NULL` : `${quoteIdent(w.field)} IS NOT NULL`,
        );
      } else {
        outerWheres.push(`${quoteIdent(w.field)} ${OP_SQL[w.op]} ${c.add(val)}`);
      }
    }

    for (const ew of req.extra_where ?? []) {
      if (!Object.hasOwn(OP_SQL, ew.op) && !["in", "contains", "starts_with"].includes(ew.op)) {
        throw new Error(`Unknown filter operator "${ew.op}".`);
      }
      if (!has(entity.fields, ew.field)) {
        throw new Error(`Unknown filter field "${ew.field}" on entity "${view.from}".`);
      }
      if (ew.op === "in") {
        if (!Array.isArray(ew.value) || ew.value.length === 0) {
          outerWheres.push("(1 = 0)");
        } else {
          const ph = ew.value.map((v) => c.add(v)).join(", ");
          outerWheres.push(`${quoteIdent(ew.field)} IN (${ph})`);
        }
      } else if (ew.op === "contains" || ew.op === "starts_with") {
        const needle = String(ew.value ?? "");
        const pattern =
          ew.op === "contains" ? `%${escapeLikePattern(needle)}%` : `${escapeLikePattern(needle)}%`;
        const ph = c.add(pattern);
        outerWheres.push(
          c.dialect === "postgres"
            ? `${quoteIdent(ew.field)} ILIKE ${ph} ESCAPE '\\'`
            : `srv_lower(${quoteIdent(ew.field)}) LIKE srv_lower(${ph}) ESCAPE '\\'`,
        );
      } else if (ew.value === null && (ew.op === "eq" || ew.op === "neq")) {
        outerWheres.push(
          ew.op === "eq"
            ? `${quoteIdent(ew.field)} IS NULL`
            : `${quoteIdent(ew.field)} IS NOT NULL`,
        );
      } else {
        outerWheres.push(`${quoteIdent(ew.field)} ${OP_SQL[ew.op]} ${c.add(ew.value)}`);
      }
    }

    if (parsedCursor) {
      outerWheres.push(buildCursorCondition(sortFields, parsedCursor, c));
    }
    return outerWheres;
  };

  const { sql, protectedFields } = compileGuardedSelect(
    spec,
    view.from,
    entity,
    actor,
    now,
    params,
    view.fields,
    neededColumns,
    buildRowScopeSql,
    buildOuterWheres,
    sortFields,
    limit + 1,
    collector,
  );

  return {
    sql,
    params: collector.values,
    protectedFields,
    projectedFields: [...view.fields],
    sortFields,
    limit,
  };
}

function materializeRow(
  raw: Record<string, unknown>,
  fields: string[],
  fieldDefs: Readonly<Record<string, FieldDef>>,
  protectedFields: Set<string>,
  dialect: SqlDialect,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const col of fields) {
    if (protectedFields.has(col)) {
      const vis = raw[`__vis_${col}`];
      if (vis !== 1 && vis !== true) {
        // Key omission: redacted fields MUST NOT appear in JSON output.
        continue;
      }
    }
    out[col] = convertFieldValue(raw[col], fieldDefs[col], dialect);
  }
  return out;
}

async function resolveIncludes(
  db: DbExecutor,
  spec: SrvSpec,
  sourceEntity: EntityDef,
  rawRows: Record<string, unknown>[],
  materializedRows: Record<string, unknown>[],
  includes: Record<string, ViewIncludeDef> | undefined,
  actor: RuntimeActor,
  now: string,
  depth: number,
  maxDepth: number,
): Promise<void> {
  if (!includes || rawRows.length === 0) return;
  if (depth > maxDepth) {
    throw new Error(`Query include depth exceeds max_depth (${maxDepth}).`);
  }

  const sourceProtected = new Set(Object.keys(sourceEntity.visibility.fields ?? {}));

  for (const [relName, incDef] of Object.entries(includes)) {
    const rel = sourceEntity.relations?.[relName];
    if (!rel) continue;

    if (rel.kind === "has_many") {
      const parentIds = [
        ...new Set(
          rawRows
            .map((r) => r.id)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ];
      if (parentIds.length === 0) {
        for (const m of materializedRows) m[relName] = [];
        continue;
      }
      const targetEntity = spec.entities[rel.target];
      if (!targetEntity) continue;

      const sortFields =
        incDef.sort_by && incDef.sort_by.length > 0
          ? incDef.sort_by
          : [{ field: "id", dir: "asc" as const }];
      const needed = new Set<string>(["id", rel.foreign_key, ...incDef.fields]);
      for (const sf of sortFields) needed.add(sf.field);
      if (incDef.include) {
        for (const subRelName of Object.keys(incDef.include)) {
          const subRel = targetEntity.relations?.[subRelName];
          if (subRel?.kind === "belongs_to") needed.add(subRel.foreign_key);
        }
      }

      const perParentLimit = incDef.limit ?? 50;
      const collector = new ParamCollector(db.dialect);
      const { cteSql, outerCols, protectedFields } = compileGuardedCteParts(
        spec,
        rel.target,
        targetEntity,
        actor,
        now,
        {},
        incDef.fields,
        needed,
        null,
        collector,
      );
      const fkCol = quoteIdent(rel.foreign_key);
      const fkPhs = parentIds.map((id) => collector.add(id)).join(", ");
      const orderParts = sortFields.map(
        (s) => `${quoteIdent(s.field)} ${s.dir.toUpperCase()} NULLS LAST`,
      );
      if (!sortFields.some((s) => s.field === "id")) {
        orderParts.push(`"id" ASC`);
      }
      const orderExpr = orderParts.join(", ");
      const limitPh = collector.add(perParentLimit);
      const sql = `${cteSql}\nSELECT ${outerCols.join(", ")}\nFROM (\n  SELECT ${outerCols.join(", ")}, ROW_NUMBER() OVER (PARTITION BY ${fkCol} ORDER BY ${orderExpr}) AS "__srv_rn"\n  FROM "_guarded"\n  WHERE ${fkCol} IN (${fkPhs})\n) "_ranked"\nWHERE "_ranked"."__srv_rn" <= ${limitPh}\nORDER BY ${orderExpr}`;
      const targetRawRows = await db.query<Record<string, unknown>>(sql, collector.values);
      const protSet = new Set(protectedFields);
      const targetMatRows = targetRawRows.map((tr) =>
        materializeRow(tr, incDef.fields, targetEntity.fields, protSet, db.dialect),
      );

      if (incDef.include) {
        await resolveIncludes(
          db,
          spec,
          targetEntity,
          targetRawRows,
          targetMatRows,
          incDef.include,
          actor,
          now,
          depth + 1,
          maxDepth,
        );
      }

      const grouped = new Map<string, Record<string, unknown>[]>();
      for (let j = 0; j < targetRawRows.length; j++) {
        const tr = targetRawRows[j]!;
        if (protSet.has(rel.foreign_key)) {
          const vis = tr[`__vis_${rel.foreign_key}`];
          if (vis !== 1 && vis !== true) continue;
        }
        const pid = tr[rel.foreign_key];
        if (typeof pid !== "string") continue;
        let bucket = grouped.get(pid);
        if (!bucket) {
          bucket = [];
          grouped.set(pid, bucket);
        }
        bucket.push(targetMatRows[j]!);
      }

      for (let i = 0; i < rawRows.length; i++) {
        const pid = rawRows[i]!.id;
        materializedRows[i]![relName] = typeof pid === "string" ? (grouped.get(pid) ?? []) : [];
      }
      continue;
    }

    if (rel.kind !== "belongs_to") continue;

    // Collect distinct visible non-null foreign key IDs
    const fkSet = new Set<string>();
    for (const raw of rawRows) {
      if (sourceProtected.has(rel.foreign_key)) {
        const vis = raw[`__vis_${rel.foreign_key}`];
        if (vis !== 1 && vis !== true) continue;
      }
      const fkVal = raw[rel.foreign_key];
      if (typeof fkVal === "string" && fkVal.length > 0) {
        fkSet.add(fkVal);
      }
    }

    if (fkSet.size === 0) {
      for (const m of materializedRows) m[relName] = null;
      continue;
    }

    const fkIds = [...fkSet];
    const collector = new ParamCollector(db.dialect);

    if (rel.target === SRV_OPTION_ENTITY) {
      const cols = new Set<string>(["id", ...incDef.fields]);
      const colSql = [...cols].sort().map(quoteIdent).join(", ");
      const ph = fkIds.map((id) => collector.add(id)).join(", ");
      const optRows = await db.query<Record<string, unknown>>(
        `SELECT ${colSql} FROM "_srv_options" WHERE "id" IN (${ph})`,
        collector.values,
      );
      const map = new Map<string, Record<string, unknown>>();
      for (const opt of optRows) {
        const id = String(opt.id);
        map.set(id, materializeRow(opt, incDef.fields, SRV_OPTION_FIELDS, new Set(), db.dialect));
      }
      for (let i = 0; i < rawRows.length; i++) {
        const fkVal = rawRows[i]![rel.foreign_key];
        materializedRows[i]![relName] = typeof fkVal === "string" ? (map.get(fkVal) ?? null) : null;
      }
      continue;
    }

    // Batched Guarded CTE query for related entity (enforces target entity's own row + field policies!)
    const targetEntity = spec.entities[rel.target];
    if (!targetEntity) continue;
    const needed = new Set<string>(["id", ...incDef.fields]);
    if (incDef.include) {
      for (const subRelName of Object.keys(incDef.include)) {
        const subRel = targetEntity.relations?.[subRelName];
        if (subRel?.kind === "belongs_to") needed.add(subRel.foreign_key);
      }
    }
    const { sql, protectedFields } = compileGuardedSelect(
      spec,
      rel.target,
      targetEntity,
      actor,
      now,
      {},
      incDef.fields,
      needed,
      null,
      (c) => [`"id" IN (${fkIds.map((id) => c.add(id)).join(", ")})`],
      [{ field: "id", dir: "asc" }],
      null,
      collector,
    );
    const targetRawRows = await db.query<Record<string, unknown>>(sql, collector.values);
    const protSet = new Set(protectedFields);
    const targetMatRows = targetRawRows.map((tr) =>
      materializeRow(tr, incDef.fields, targetEntity.fields, protSet, db.dialect),
    );

    if (incDef.include) {
      await resolveIncludes(
        db,
        spec,
        targetEntity,
        targetRawRows,
        targetMatRows,
        incDef.include,
        actor,
        now,
        depth + 1,
        maxDepth,
      );
    }

    const byId = new Map<string, Record<string, unknown>>();
    for (let j = 0; j < targetRawRows.length; j++) {
      byId.set(String(targetRawRows[j]!.id), targetMatRows[j]!);
    }

    for (let i = 0; i < rawRows.length; i++) {
      const raw = rawRows[i]!;
      if (sourceProtected.has(rel.foreign_key)) {
        const vis = raw[`__vis_${rel.foreign_key}`];
        if (vis !== 1 && vis !== true) {
          materializedRows[i]![relName] = null;
          continue;
        }
      }
      const fkVal = raw[rel.foreign_key];
      materializedRows[i]![relName] = typeof fkVal === "string" ? (byId.get(fkVal) ?? null) : null;
    }
  }
}

function getIncludeDepth(includes: Record<string, ViewIncludeDef> | undefined): number {
  if (!includes) return 0;
  let max = 0;
  for (const inc of Object.values(includes)) {
    max = Math.max(max, 1 + getIncludeDepth(inc.include));
  }
  return max;
}

export async function executeViewQuery<T = Record<string, unknown>>(
  db: DbExecutor,
  spec: SrvSpec,
  viewName: string,
  req: ViewQueryRequest,
  actor: RuntimeActor,
): Promise<ViewQueryResult<T>> {
  const view = own(spec.views, viewName);
  if (!view) throw new Error(`Unknown view "${viewName}".`);
  const entity = spec.entities[view.from];
  if (!entity) throw new Error(`Unknown entity "${view.from}".`);

  const maxDepth = view.query_limits?.max_depth ?? entity.query_limits?.max_depth ?? 2;
  if (getIncludeDepth(view.include) > maxDepth) {
    throw new Error(`View "${viewName}" include depth exceeds max_depth (${maxDepth}).`);
  }

  const now = req.now ?? new Date().toISOString();
  const compiled = compileViewQuery(spec, viewName, { ...req, now }, actor, db.dialect);
  const rawRows = await db.query<Record<string, unknown>>(compiled.sql, compiled.params);

  const hasMore = rawRows.length > compiled.limit;
  const pageRaw = hasMore ? rawRows.slice(0, compiled.limit) : rawRows;
  const protSet = new Set(compiled.protectedFields);

  const items = pageRaw.map((raw) =>
    materializeRow(raw, view.fields, entity.fields, protSet, db.dialect),
  );

  await resolveIncludes(db, spec, entity, pageRaw, items, view.include, actor, now, 1, maxDepth);

  let nextCursor: string | null = null;
  if (hasMore && pageRaw.length > 0) {
    const last = pageRaw[pageRaw.length - 1]!;
    nextCursor = encodeCursor({
      v: viewName,
      o: sortKey(compiled.sortFields),
      s: compiled.sortFields.map((s) => last[s.field] ?? null),
      id: String(last.id),
    });
  }

  return {
    items: items as T[],
    page_info: {
      has_more: hasMore,
      next_cursor: nextCursor,
    },
  };
}
