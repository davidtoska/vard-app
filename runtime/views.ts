// Views: which rows and fields a caller gets. See "Views" in chapter 3 of the standard.
import { entityFields, entityRelations, parseValue } from "vard-format";
import {
  type Caller,
  type Ctx,
  canEverAllow,
  compile,
  createCtx,
  fieldReadable,
  outSql,
  policySql,
  readableColumn,
} from "./conditions.ts";
import type { Runtime } from "./runtime.ts";
import { fromDb, q } from "./schema.ts";
import { type FieldError, invalid, isObject, Problem, parseFields } from "./util.ts";

interface Sort {
  field: string;
  dir: "asc" | "desc";
}
interface Query {
  /** A condition that ties the rows to their parent, or `null` when there can be none. */
  link?: (c: Ctx, alias: string) => string | null;
  sort: Sort[];
  limit: number;
  after?: Record<string, any>;
  count?: boolean;
}
interface Found {
  row: Record<string, any>;
  canRead: (field: string) => boolean;
}

const ALIAS = "t0";

function select(rt: Runtime, caller: Caller, entity: string, node: any, params: any, o: Query) {
  const { doc } = rt;
  const c = createCtx(doc, caller);
  const fields = entityFields(doc, entity);
  const relations = entityRelations(doc, entity) as Record<string, any>;
  const empty = { found: [] as Found[], total: 0 };
  const where: string[] = [];
  const rows = { row: { alias: ALIAS, entity } };

  const visible = policySql(c, doc.entities[entity].visibility.row, { known: c.base, rows });
  if (visible.k === "sql") where.push(visible.sql);
  else if (!visible.v) return empty;
  if (node.where) {
    const filter = compile(c, node.where, { known: { ...c.base, param: params }, rows }, "read");
    if (filter.k === "sql") where.push(filter.sql);
    else if (filter.v !== true) return empty;
  }
  if (o.link) {
    const link = o.link(c, ALIAS);
    if (link === null) return empty;
    where.push(link);
  }

  // One column per field with a policy of its own, saying whether this row shows it.
  const keys = Object.keys(node.include ?? {})
    .map((name) => relations[name])
    .filter((r) => r.kind !== "many")
    .map((r) => r.foreign_key as string);
  const columns = [`${ALIAS}.*`];
  const fixed = new Map<string, boolean>();
  for (const field of new Set<string>([...node.fields, ...keys, ...o.sort.map((s) => s.field)])) {
    const readable = fieldReadable(c, entity, ALIAS, field);
    if (readable.k === "const") fixed.set(field, readable.v === true);
    else columns.push(`${outSql(readable)} AS ${q(`__read_${field}`)}`);
  }

  // A field that is not readable sorts as null, and null is last in both directions.
  const sortKeys = o.sort.map(({ field }) => {
    const column = readableColumn(c, entity, ALIAS, field);
    if (column === null) return "NULL";
    return fields[field]!.type === "decimal" ? `vard_dkey(${column})` : column;
  });
  const order = o.sort.flatMap(({ dir }, i) => [
    `(${sortKeys[i]} IS NULL)`,
    `${sortKeys[i]} ${dir === "desc" ? "DESC" : "ASC"}`,
  ]);
  order.push(`${ALIAS}."id"`);

  const table = `${q(entity)} AS ${ALIAS}`;
  const condition = (parts: string[]) => (parts.length ? ` WHERE ${parts.join(" AND ")}` : "");
  const total = o.count
    ? (rt.get(`SELECT count(*) AS n FROM ${table}${condition(where)}`, c.binder.params)!
        .n as number)
    : 0;

  const page = [...where];
  if (o.after) {
    const after = o.after;
    const later = (i: number): string => {
      const sort = o.sort[i];
      if (!sort) return `${ALIAS}."id" > ${c.binder.bind(after.id)}`;
      const key = sortKeys[i];
      const value = after[sort.field] ?? null;
      if (value === null) return `(${key} IS NULL AND ${later(i + 1)})`;
      const bound = c.binder.bind(value);
      const at = fields[sort.field]!.type === "decimal" ? `vard_dkey(${bound})` : bound;
      const beyond = sort.dir === "desc" ? "<" : ">";
      return `(${key} ${beyond} ${at} OR ${key} IS NULL OR (${key} = ${at} AND ${later(i + 1)}))`;
    };
    page.push(later(0));
  }
  const sql = `SELECT ${columns.join(", ")} FROM ${table}${condition(page)} ORDER BY ${order.join(", ")} LIMIT ${c.binder.bind(o.limit)}`;
  const found = rt.all(sql, c.binder.params).map((raw): Found => {
    const row: Record<string, any> = {};
    for (const [name, def] of Object.entries<any>(fields)) row[name] = fromDb(def, raw[name]);
    const canRead = (field: string) => fixed.get(field) ?? Boolean(raw[`__read_${field}`]);
    return { row, canRead };
  });
  return { found, total };
}

function project(rt: Runtime, caller: Caller, entity: string, hit: Found, node: any, params: any) {
  const { doc } = rt;
  const fields = entityFields(doc, entity);
  const relations = entityRelations(doc, entity) as Record<string, any>;
  const item: Record<string, any> = {};
  for (const field of node.fields as string[]) {
    if (!hit.canRead(field)) continue;
    const value = hit.row[field];
    item[field] = fields[field]!.type === "file" ? rt.files.describe(value) : value;
  }
  for (const [name, include] of Object.entries<any>(node.include ?? {})) {
    const { kind, target, foreign_key: key } = relations[name];
    if (kind !== "many" && !hit.canRead(key)) continue;
    if (kind === "choice") {
      const option = hit.row[key] === null ? undefined : rt.options.get(hit.row[key]);
      item[name] = option
        ? Object.fromEntries((include.fields as string[]).map((f) => [f, option[f] ?? null]))
        : null;
      continue;
    }
    if (kind === "one") {
      const id = hit.row[key];
      const one =
        id === null
          ? []
          : select(rt, caller, target, include, params, {
              link: (c, alias) => `${alias}."id" = ${c.binder.bind(id)}`,
              sort: [],
              limit: 1,
            }).found;
      item[name] = one[0] ? project(rt, caller, target, one[0], include, params) : null;
      continue;
    }
    const many = select(rt, caller, target, include, params, {
      link: (c, alias) => {
        const column = readableColumn(c, target, alias, key);
        return column === null ? null : `${column} = ${c.binder.bind(hit.row.id)}`;
      },
      sort: include.sort_by ?? [],
      limit: include.limit ?? 50,
    }).found;
    item[name] = many.map((m) => project(rt, caller, target, m, include, params));
  }
  return item;
}

function readCursor(rt: Runtime, cursor: unknown, name: string, sort: Sort[]): Record<string, any> {
  try {
    const c = JSON.parse(Buffer.from(String(cursor), "base64url").toString("utf8"));
    const fields = entityFields(rt.doc, rt.doc.views[name].from);
    const same = c.view === name && JSON.stringify(c.sort) === JSON.stringify(sort);
    const keys = ["id", ...sort.map((s) => s.field)];
    // Only the type is checked. A row that was stored before a limit became stricter still has its
    // value, and the rows after it must be possible to reach.
    const field = (k: string, v: unknown) => {
      const scale = String(v).split(".")[1]?.length ?? 0;
      return { ...fields[k]!, nullable: true, constraints: undefined, scale };
    };
    const ok =
      same &&
      isObject(c.after) &&
      typeof c.after.id === "string" &&
      keys.every((k) => {
        const v = c.after[k];
        return v === null || parseValue(field(k, v), v, rt.doc.types).ok;
      });
    if (ok) return c.after;
  } catch {}
  throw new Problem(
    422,
    "InvalidCursor",
    "The cursor does not belong to this view and sort order.",
  );
}

export function runView(rt: Runtime, caller: Caller, name: string, body: Record<string, any>) {
  const { doc } = rt;
  const view = doc.views[name];
  const maxLimit = view.max_limit ?? 100;
  const {
    params: given = {},
    sort_by: sort = [],
    limit = view.default_limit ?? 25,
    cursor,
    count = false,
    ...rest
  } = body;
  // Every mistake is listed at once.
  const errors: FieldError[] = Object.keys(rest).map((field) => ({
    field,
    message: "Is not known.",
  }));
  const params = { value: {} as Record<string, any>, fields: view.params ?? {} };
  try {
    params.value = parseFields(doc, params.fields, given, "params.");
  } catch (err) {
    if (!(err instanceof Problem && err.errors)) throw err;
    for (const error of err.errors) errors.push(error);
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    errors.push({ field: "limit", message: `Must be from 1 to ${maxLimit}.` });
  }
  if (typeof count !== "boolean") {
    errors.push({ field: "count", message: "Must be true or false." });
  } else if (count && !view.count) {
    errors.push({ field: "count", message: "This view cannot count." });
  }
  const offered: string[] = view.sort_by ?? [];
  const sortOk =
    Array.isArray(sort) &&
    sort.every(
      (s) =>
        isObject(s) &&
        Object.keys(s).every((k) => k === "field" || k === "dir") &&
        offered.includes(s.field) &&
        ["asc", "desc"].includes(s.dir),
    ) &&
    new Set(sort.map((s) => s.field)).size === sort.length;
  if (!sortOk) {
    const noDir = Array.isArray(sort) && sort.some((s) => isObject(s) && s.dir === undefined);
    const message = noDir
      ? 'Each field needs a dir: { "field": "...", "dir": "asc" }, or "desc".'
      : "Not a sort order this view offers.";
    errors.push({ field: "sort_by", message });
  }
  if (errors.length) throw invalid(errors);

  if (!canEverAllow(createCtx(doc, caller), doc.entities[view.from].visibility.row)) {
    throw new Problem(403, "Forbidden", "You cannot read this.");
  }
  const after = cursor === undefined ? undefined : readCursor(rt, cursor, name, sort);
  const { found, total } = select(rt, caller, view.from, view, params, {
    sort,
    limit: limit + 1,
    after,
    count,
  });
  const page = found.slice(0, limit);
  const more = found.length > limit;
  const last = page.at(-1);
  let next: string | null = null;
  if (more && last) {
    // A cursor can be read by the caller, so it only holds what they may read.
    const values = Object.fromEntries(
      (sort as Sort[]).map((s) => [s.field, last.canRead(s.field) ? last.row[s.field] : null]),
    );
    next = Buffer.from(
      JSON.stringify({ view: name, sort, after: { id: last.row.id, ...values } }),
    ).toString("base64url");
  }
  return {
    items: page.map((hit) => project(rt, caller, view.from, hit, view, params)),
    page_info: { has_more: more, next_cursor: next, ...(count ? { total } : {}) },
  };
}
