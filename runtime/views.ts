// Views: which rows, fields and totals a caller gets. See "Views" in chapter 3 of the standard.
import { entityFields, entityRelations, parseValue, totalFields } from "vard-format";
import {
  type Caller,
  type Ctx,
  canEverAllow,
  compile,
  createCtx,
  fieldReadable,
  type Out,
  outSql,
  policySql,
  readableColumn,
} from "./conditions.ts";
import type { Runtime } from "./runtime.ts";
import { fromDb, q, sortKey, sumText } from "./schema.ts";
import {
  type FieldDef,
  type FieldError,
  fieldError,
  invalid,
  isObject,
  own,
  Problem,
  parseFields,
  SUM_DIGITS,
} from "./util.ts";

interface Sort {
  field: string;
  dir: "asc" | "desc";
}
interface Params {
  value: Record<string, any>;
  fields: Record<string, FieldDef>;
}
interface Query {
  /** Ties the rows to those they are included in. */
  link?: {
    /** The field that is compared, and with what in SQL. */
    field: string;
    with: string;
    params?: Record<string, unknown>;
    /** True when the field is a reference, which the caller must be able to read. */
    guarded?: boolean;
  };
  sort: Sort[];
  /** Without a limit every row comes, in no order. */
  limit?: number;
  after?: Record<string, any>;
  count?: boolean;
}
/** A row, or a group of rows, and what the caller may read of it. */
interface Found {
  row: Record<string, any>;
  canRead: (name: string) => boolean;
}

const ALIAS = "t0";
/** In a query for groups: the row they are included in. */
const PARENT = "__parent";

const whereSql = (parts: string[]) => (parts.length ? ` WHERE ${parts.join(" AND ")}` : "");
const isMany = (node: any) => node.totals === undefined || node.fields.length > 0;

/** The rows of a view or an include, before they are sorted, or `null` when there can be none. */
function matching(
  rt: Runtime,
  caller: Caller,
  entity: string,
  node: any,
  params: Params,
  link: Query["link"],
): { c: Ctx; where: string[] } | null {
  const c = createCtx(rt.doc, caller);
  const rows = { row: { alias: ALIAS, entity } };
  const parts: Out[] = [
    policySql(c, rt.doc.entities[entity].visibility.row, { known: c.base, rows }),
  ];
  if (node.where) {
    parts.push(compile(c, node.where, { known: { ...c.base, param: params }, rows }, "read"));
  }
  const where: string[] = [];
  if (link) {
    Object.assign(c.binder.params, link.params);
    // The comparison is a condition of its own, so that it can use an index.
    where.push(`${ALIAS}.${q(link.field)} ${link.with}`);
    if (link.guarded) parts.push(fieldReadable(c, entity, ALIAS, link.field));
  }
  for (const part of parts) {
    if (part.k === "sql") where.push(part.sql);
    else if (part.v !== true) return null;
  }
  return { c, where };
}

/** One of the values that rows are sorted by. Together they are the same for no two rows. */
interface Key {
  name: string;
  /** The value as the caller may read it. */
  column: string;
  /** What is compared. */
  key: string;
  def: FieldDef;
  desc: boolean;
  nullable: boolean;
}

/** `null` is last in both directions. */
const orderSql = (keys: Key[]): string =>
  keys
    .flatMap(({ column, key, desc, nullable }) => [
      ...(nullable ? [`(${column} IS NULL)`] : []),
      `${key} ${desc ? "DESC" : "ASC"}`,
    ])
    .join(", ");

/** The rows after the one that a cursor holds the values of. */
function laterSql(rt: Runtime, c: Ctx, keys: Key[], after: Record<string, any>): string {
  const later = (i: number): string => {
    const at = keys[i];
    if (!at) return "0";
    const value = own(after, at.name) ?? null;
    const rest = later(i + 1);
    if (value === null) return at.nullable ? `(${at.column} IS NULL AND ${rest})` : "0";
    const bound = sortKey(rt.doc, at.def, c.binder.bind(value));
    const beyond = `${at.key} ${at.desc ? "<" : ">"} ${bound}`;
    const same = rest === "0" ? "" : ` OR (${at.key} = ${bound} AND ${rest})`;
    return `(${beyond}${at.nullable ? ` OR ${at.column} IS NULL` : ""}${same})`;
  };
  return later(0);
}

/** Prepares a question for rows. It is asked with the params of its link, once or many times. */
function rowsOf(
  rt: Runtime,
  caller: Caller,
  entity: string,
  node: any,
  params: Params,
  o: Query,
): { ask: (link?: Record<string, unknown>) => Found[]; total: () => number } {
  const { doc } = rt;
  const from = matching(rt, caller, entity, node, params, o.link);
  if (!from) return { ask: () => [], total: () => 0 };
  const { c, where } = from;
  const fields = entityFields(doc, entity) as Record<string, FieldDef>;
  const relations = entityRelations(doc, entity) as Record<string, any>;

  // Only what is asked for is read, and for a field with a policy of its own, whether this row
  // shows it.
  const references = Object.keys(node.include ?? {})
    .map((name) => relations[name])
    .filter((r) => r.kind !== "many")
    .map((r) => r.foreign_key as string);
  const wanted = [
    ...new Set<string>(["id", ...node.fields, ...references, ...o.sort.map((s) => s.field)]),
  ];
  const fixed = new Map<string, boolean>();
  const columns = wanted.map((name) => `${ALIAS}.${q(name)}`);
  for (const name of wanted) {
    const readable = fieldReadable(c, entity, ALIAS, name);
    if (readable.k === "const") fixed.set(name, readable.v === true);
    else columns.push(`${outSql(readable)} AS ${q(`__read_${name}`)}`);
  }

  const table = `${q(entity)} AS ${ALIAS}`;
  const total = () =>
    Number(rt.get(`SELECT count(*) AS "n" FROM ${table}${whereSql(where)}`, c.binder.params)!.n);
  let sql = `SELECT ${columns.join(", ")} FROM ${table}`;
  if (o.limit === undefined) sql += whereSql(where);
  else {
    const keys = [...o.sort, { field: "id", dir: "asc" }].map(({ field, dir }): Key => {
      // A field that is not readable sorts as null.
      const column = readableColumn(c, entity, ALIAS, field) ?? "NULL";
      const def = fields[field]!;
      const nullable = Boolean(def.nullable) || fixed.get(field) !== true;
      const key = column === "NULL" ? column : sortKey(doc, def, column);
      return { name: field, column, key, def, desc: dir === "desc", nullable };
    });
    const page = o.after ? [...where, laterSql(rt, c, keys, o.after)] : where;
    sql += `${whereSql(page)} ORDER BY ${orderSql(keys)} LIMIT ${c.binder.bind(o.limit)}`;
  }
  const ask = (link: Record<string, unknown> = {}) =>
    rt.all(sql, { ...c.binder.params, ...link }).map((raw): Found => {
      const row: Record<string, any> = {};
      for (const name of wanted) row[name] = fromDb(fields[name]!, raw[name]);
      return { row, canRead: (name) => fixed.get(name) ?? Boolean(raw[`__read_${name}`]) };
    });
  return { ask, total };
}

/**
 * The groups of a view or an include with totals. In an include they come for all the rows they
 * are included in at once, each with the id of its own in `PARENT`, and `limit` is for each.
 */
function groupsOf(
  rt: Runtime,
  caller: Caller,
  entity: string,
  node: any,
  params: Params,
  o: Query,
): { found: Found[]; total: number } {
  const { doc } = rt;
  const fields = entityFields(doc, entity) as Record<string, FieldDef>;
  const totals = totalFields(doc, entity, node) as Record<string, FieldDef>;
  const grouped = node.fields as string[];
  const one = grouped.length === 0;
  const from = matching(rt, caller, entity, node, params, o.link);
  if (!from) return { found: one && !o.link ? [noRows(totals)] : [], total: one ? 1 : 0 };
  const { c, where } = from;

  const columns: string[] = [];
  const by: string[] = [];
  if (o.link) {
    columns.push(`${ALIAS}.${q(o.link.field)} AS ${q(PARENT)}`);
    by.push(`${ALIAS}.${q(o.link.field)}`);
  }
  for (const name of grouped) {
    const column = `${ALIAS}.${q(name)}`;
    columns.push(`${column} AS ${q(name)}`);
    // Two decimals are equal also when one was stored with fewer decimals.
    by.push(fields[name]!.type === "decimal" ? `rtrim(${column}, '0')` : column);
  }
  for (const [name, { op, field }] of Object.entries<any>(node.totals)) {
    if (op === "count") columns.push(`count(*) AS ${q(name)}`);
    else {
      // A sum of some of the values would look like the whole one. So it is left out when one of
      // the rows does not show the field, also when that row has no value.
      const readable = fieldReadable(c, entity, ALIAS, field);
      const sum = sumSql(totals[name]!, `${ALIAS}.${q(field)}`);
      const shown =
        readable.k === "const" && readable.v
          ? sum
          : `CASE WHEN count(CASE WHEN ${outSql(readable)} THEN NULL ELSE 1 END) = 0 THEN ${sum} END`;
      columns.push(`${shown} AS ${q(name)}`);
    }
  }
  const groupBy = by.length ? ` GROUP BY ${by.join(", ")}` : "";
  const inner = `SELECT ${columns.join(", ")} FROM ${q(entity)} AS ${ALIAS}${whereSql(where)}${groupBy}`;
  const total = one
    ? 1
    : o.count
      ? Number(rt.get(`SELECT count(*) AS "n" FROM (${inner})`, c.binder.params)!.n)
      : 0;

  const keys = [...o.sort, ...grouped.map((field) => ({ field, dir: "asc" }))].map(
    ({ field, dir }): Key => {
      const isTotal = Object.hasOwn(totals, field);
      const def = isTotal ? totals[field]! : fields[field]!;
      const column = `g.${q(field)}`;
      const nullable = isTotal ? node.totals[field].op === "sum" : Boolean(def.nullable);
      const key = sortKey(doc, def, column);
      return { name: field, column, key, def, desc: dir === "desc", nullable };
    },
  );
  // A sum of whole numbers can be larger than a number is exact for, and is then an error when it
  // is to be shown. So it comes as a text.
  const shown = [...(o.link ? [PARENT] : []), ...grouped, ...Object.keys(totals)].map((name) =>
    own<any>(node.totals, name)?.op === "sum" && totals[name]!.type === "int"
      ? `CAST(g.${q(name)} AS TEXT) AS ${q(name)}`
      : `g.${q(name)}`,
  );
  let sql = `SELECT ${shown.join(", ")} FROM (${inner}) AS g`;
  if (!one && o.link) {
    sql = `SELECT ${shown.join(", ")} FROM (SELECT g.*, row_number() OVER (PARTITION BY g.${q(PARENT)} ORDER BY ${orderSql(keys)}) AS "__place" FROM (${inner}) AS g) AS g WHERE g."__place" <= ${c.binder.bind(o.limit)} ORDER BY g."__place"`;
  } else if (!one) {
    const page = o.after ? [laterSql(rt, c, keys, o.after)] : [];
    sql += `${whereSql(page)} ORDER BY ${orderSql(keys)} LIMIT ${c.binder.bind(o.limit)}`;
  }
  const found = rt.all(sql, c.binder.params).map((raw): Found => {
    const row: Record<string, any> = { [PARENT]: raw[PARENT] };
    for (const name of grouped) row[name] = fromDb(fields[name]!, raw[name]);
    for (const name of Object.keys(totals)) row[name] = raw[name];
    return { row, canRead: (name) => !Object.hasOwn(totals, name) || row[name] !== null };
  });
  return { found, total };
}

/**
 * The sum of a field over a group: zero when there is nothing to add. Whole numbers are added in
 * two parts, so that neither can become too large on the way.
 */
function sumSql(def: FieldDef, column: string): string {
  if (def.type === "decimal") return `vard_dsum(${column})`;
  const part = (how: string) => `coalesce(sum(${column} ${how} 1000000000), 0)`;
  return `(${part("/")} * 1000000000 + ${part("%")})`;
}

/** The one group of a view with empty `fields`, when there is no row. */
const noRows = (totals: Record<string, FieldDef>): Found => ({
  row: Object.fromEntries(
    Object.entries(totals).map(([name, { type }]) => [
      name,
      type === "decimal" ? `0.${"0".repeat(12)}` : 0,
    ]),
  ),
  canRead: () => true,
});

/** A total as it is shown. */
function showTotal(def: FieldDef, value: any): string | number {
  if (def.type === "decimal") return sumText(value, def.scale);
  const sum = Number(value);
  if (!Number.isSafeInteger(sum)) throw new Error("The sum is larger than an int can be.");
  return sum;
}

/** What the caller gets of each row, with what is included in it. */
function project(
  rt: Runtime,
  caller: Caller,
  entity: string,
  hits: Found[],
  node: any,
  params: Params,
): Record<string, any>[] {
  if (hits.length === 0) return [];
  const { doc } = rt;
  const fields = entityFields(doc, entity);
  const relations = entityRelations(doc, entity) as Record<string, any>;
  const totals = totalFields(doc, entity, node) as Record<string, FieldDef>;
  const items = hits.map((hit) => {
    const item: Record<string, any> = {};
    for (const name of node.fields as string[]) {
      if (!hit.canRead(name)) continue;
      const value = hit.row[name];
      item[name] = fields[name]!.type === "file" ? rt.files.describe(value) : value;
    }
    for (const [name, def] of Object.entries(totals)) {
      if (hit.canRead(name)) item[name] = showTotal(def, hit.row[name]);
    }
    return item;
  });
  for (const [name, include] of Object.entries<any>(node.include ?? {})) {
    const { kind, target, foreign_key: key } = relations[name];
    if (kind !== "many") {
      const shown = hits.map((hit) => hit.canRead(key));
      const ids = new Set<string>(
        hits.flatMap(({ row }, i) => (shown[i] && row[key] !== null ? [row[key]] : [])),
      );
      const related =
        kind === "choice"
          ? optionsById(rt, ids, include)
          : rowsById(rt, caller, target, ids, include, params);
      items.forEach((item, i) => {
        if (shown[i]) item[name] = related.get(hits[i]!.row[key]) ?? null;
      });
      continue;
    }
    const sort: Sort[] = include.sort_by ?? [];
    const limit: number = include.limit ?? 50;
    if (include.totals) {
      // One question for all the rows, and not one for each.
      const { found } = groupsOf(rt, caller, target, include, params, {
        link: { ...among(hits.map((hit) => hit.row.id)), field: key, guarded: true },
        sort,
        limit,
      });
      const groups = project(rt, caller, target, found, include, params);
      const byParent = new Map<string, Record<string, any>[]>();
      groups.forEach((group, i) => {
        const parent = found[i]!.row[PARENT];
        byParent.set(parent, [...(byParent.get(parent) ?? []), group]);
      });
      const types = totalFields(doc, target, include) as Record<string, FieldDef>;
      items.forEach((item, i) => {
        const own = byParent.get(hits[i]!.row.id);
        if (isMany(include)) item[name] = own ?? [];
        else item[name] = own?.[0] ?? shownTotals(types, noRows(types));
      });
      continue;
    }
    const { ask } = rowsOf(rt, caller, target, include, params, {
      link: { field: key, with: "= :parent", guarded: true },
      sort,
      limit,
    });
    const found = hits.map((hit) => ask({ parent: hit.row.id }));
    const rows = project(rt, caller, target, found.flat(), include, params);
    let at = 0;
    items.forEach((item, i) => {
      item[name] = rows.slice(at, at + found[i]!.length);
      at += found[i]!.length;
    });
  }
  return items;
}

const shownTotals = (types: Record<string, FieldDef>, { row }: Found) =>
  Object.fromEntries(Object.entries(types).map(([name, def]) => [name, showTotal(def, row[name])]));

/** Is one of these. One value holds them all, so the SQL is the same however many they are. */
const among = (ids: string[]) => ({
  with: `IN (SELECT "value" FROM json_each(:among))`,
  params: { among: JSON.stringify(ids) },
});

function rowsById(
  rt: Runtime,
  caller: Caller,
  entity: string,
  ids: Set<string>,
  node: any,
  params: Params,
): Map<string, Record<string, any>> {
  if (ids.size === 0) return new Map();
  const link = { ...among([...ids]), field: "id" };
  const found = rowsOf(rt, caller, entity, node, params, { link, sort: [] }).ask();
  const items = project(rt, caller, entity, found, node, params);
  return new Map(found.map(({ row }, i) => [row.id, items[i]!]));
}

function optionsById(rt: Runtime, ids: Set<string>, node: any): Map<string, Record<string, any>> {
  return new Map(
    [...ids].flatMap((id) => {
      const option = rt.options.get(id);
      if (!option) return [];
      const shown = (node.fields as string[]).map((f) => [f, option[f] ?? null]);
      return [[id, Object.fromEntries(shown)] as const];
    }),
  );
}

// --- The view -----------------------------------------------------------------------------------

/** What a cursor holds beside the values of the sort: what no two rows, or groups, have alike. */
const lastKeys = (view: any): string[] => (view.totals ? view.fields : ["id"]);

const SUM = new RegExp(`^-?(0|[1-9][0-9]{0,${SUM_DIGITS - 1}})\\.[0-9]{1,12}$`);

function readCursor(rt: Runtime, cursor: unknown, name: string, sort: Sort[]): Record<string, any> {
  try {
    const view = rt.doc.views[name];
    const c = JSON.parse(Buffer.from(String(cursor), "base64url").toString("utf8"));
    const fields = entityFields(rt.doc, view.from);
    const totals = totalFields(rt.doc, view.from, view);
    const same = c.view === name && JSON.stringify(c.sort) === JSON.stringify(sort);
    const last = lastKeys(view);
    // Only the type is checked. A row that was stored before a limit became stricter still has its
    // value, and the rows after it must be possible to reach.
    const fits = (k: string, v: unknown): boolean => {
      if (v === null) return k !== "id";
      // A sum has room for more digits than a value.
      if (Object.hasOwn(totals, k) && totals[k]!.type === "decimal") {
        return typeof v === "string" && SUM.test(v);
      }
      const scale = String(v).split(".")[1]?.length ?? 0;
      const def = { ...(own<any>(totals, k) ?? fields[k]), constraints: undefined, scale };
      return parseValue(def, v, rt.doc.types).ok;
    };
    const ok =
      same &&
      isObject(c.after) &&
      // A view that gives one item has no next page, and so no cursor.
      last.length > 0 &&
      [...last, ...sort.map((s) => s.field)].every(
        (k) => Object.hasOwn(c.after, k) && fits(k, c.after[k]),
      );
    if (ok) return c.after;
  } catch {}
  throw new Problem(
    422,
    "InvalidCursor",
    "The cursor does not belong to this view and sort order.",
  );
}

/** Checks a request for a view, and lists every mistake at once. */
function readRequest(rt: Runtime, caller: Caller, view: any, body: Record<string, any>) {
  const maxLimit = view.max_limit ?? 100;
  const {
    params: given = {},
    sort_by: sort = [],
    limit = view.default_limit ?? 25,
    cursor,
    count = false,
    ...rest
  } = body;
  const errors: FieldError[] = Object.keys(rest).map((field) => ({
    field,
    message: "Is not known.",
    rule: "unknown",
  }));
  const params: Params = { value: {}, fields: view.params ?? {} };
  try {
    params.value = parseFields(rt.doc, params.fields, given, caller.now, "params.");
  } catch (err) {
    if (!(err instanceof Problem && err.errors)) throw err;
    for (const error of err.errors) errors.push(error);
  }
  const size = parseValue({ type: "int", constraints: { min: 1, max: maxLimit } }, limit);
  if (!size.ok) errors.push(fieldError("limit", size, `Must be from 1 to ${maxLimit}.`));
  if (typeof count !== "boolean") {
    errors.push({ field: "count", message: "Must be true or false.", rule: "type" });
  } else if (count && !view.count) {
    errors.push({ field: "count", message: "This view cannot count.", rule: "value" });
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
    errors.push(
      noDir
        ? {
            field: "sort_by",
            message: 'Each field needs a dir: { "field": "...", "dir": "asc" }, or "desc".',
            rule: "required",
          }
        : { field: "sort_by", message: "Not a sort order this view offers.", rule: "value" },
    );
  }
  if (errors.length) throw invalid(errors);
  return { params, sort: sort as Sort[], limit: limit as number, cursor, count: count as boolean };
}

export function runView(rt: Runtime, caller: Caller, name: string, body: Record<string, any>) {
  const { doc } = rt;
  const view = doc.views[name];
  const { params, sort, limit, cursor, count } = readRequest(rt, caller, view, body);
  if (!canEverAllow(createCtx(doc, caller), doc.entities[view.from].visibility.row)) {
    throw new Problem(403, "Forbidden", "You cannot read this.");
  }
  const query: Query = {
    sort,
    limit: limit + 1,
    after: cursor === undefined ? undefined : readCursor(rt, cursor, name, sort),
    count,
  };
  let found: Found[];
  let total: number;
  if (view.totals) ({ found, total } = groupsOf(rt, caller, view.from, view, params, query));
  else {
    const rows = rowsOf(rt, caller, view.from, view, params, query);
    found = rows.ask();
    total = count ? rows.total() : 0;
  }
  const page = found.slice(0, limit);
  const more = found.length > limit;
  const last = page.at(-1);
  let next: string | null = null;
  if (more && last) {
    const names = [...new Set([...lastKeys(view), ...sort.map((s) => s.field)])];
    const types = totalFields(doc, view.from, view) as Record<string, FieldDef>;
    // A cursor can be read by the caller, so it only holds what they may read.
    const values = names.map((field) => {
      if (!last.canRead(field)) return [field, null];
      const value = last.row[field];
      const total = own(types, field);
      return [field, total ? showTotal(total, value) : value];
    });
    next = Buffer.from(
      JSON.stringify({ view: name, sort, after: Object.fromEntries(values) }),
    ).toString("base64url");
  }
  return {
    items: project(rt, caller, view.from, page, view, params),
    page_info: { has_more: more, next_cursor: next, ...(count ? { total } : {}) },
  };
}
