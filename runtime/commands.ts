// Commands: the ten steps in "Order of checks", chapter 3 of the standard.
import { createHash } from "node:crypto";
import { commandInput, entityFields, invalidatedViews, parseValue } from "vard-format";
import { type Caller, createCtx, outSql, policySql, TRUE } from "./conditions.ts";
import { decimal } from "./decimal.ts";
import { callPort, handlerFiles } from "./files.ts";
import {
  insertRow,
  loadRow,
  presentRow,
  type Runtime,
  removeRow,
  storageProblem,
  updateRow,
} from "./runtime.ts";
import { q, toDb } from "./schema.ts";
import { canonicalJson, isObject, Problem, parseFields } from "./util.ts";

const NOT_FOUND = () => new Problem(404, "NotFound", "There is no such row.");

/** Step 2. */
export function checkKey(command: any, key: string | undefined): void {
  // "none: it is ignored", whatever it looks like.
  if (command.idempotency === "none") return;
  if (command.idempotency === "required" && key === undefined) {
    throw new Problem(400, "MissingIdempotencyKey", "Send an Idempotency-Key.");
  }
  if (key !== undefined && !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) {
    throw new Problem(400, "InvalidIdempotencyKey", "The Idempotency-Key has the wrong form.");
  }
}

export interface Reply {
  json: { data: Record<string, any>; invalidates: string[] };
  replayed: boolean;
}

/** Steps 4 to 10. The caller, the key and the input are already checked. */
export async function runCommand(
  rt: Runtime,
  caller: Caller,
  name: string,
  key: string | undefined,
  input: Record<string, any>,
): Promise<Reply> {
  const { doc } = rt;
  const command = doc.commands[name];
  const remember = key !== undefined && command.idempotency !== "none";
  const slot = JSON.stringify([caller.client, caller.actor.id, name, key]);
  const hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  if (remember) {
    const sql = `SELECT "hash", "reply" FROM "_vard_replies" WHERE "slot" = :slot`;
    const earlier = rt.get(sql, { slot });
    if (earlier) {
      if (earlier.hash !== hash) {
        throw new Problem(422, "IdempotencyKeyReused", "This key was used with other input.");
      }
      return { json: JSON.parse(earlier.reply), replayed: true };
    }
  }

  // IMMEDIATE takes the write lock now, so the target cannot change before the end.
  rt.db.exec("BEGIN IMMEDIATE");
  try {
    const target = loadTarget(rt, caller, name, input);
    checkAccess(rt, caller, name, input, target);
    if (command.target?.check_version && target!.version !== input.expected_version) {
      throw new Problem(409, "VersionConflict", "Someone else changed this first.");
    }
    checkOptions(rt, command.input ?? {}, input);
    checkFiles(rt, caller, name, command.input ?? {}, input);

    const handler = rt.handlers[name];
    if (!handler) throw new Error(`There is no handler for ${name}.`);
    const result = ((await handler(handlerContext(rt, caller, name, input, target))) ??
      {}) as Record<string, any>;

    const data: Record<string, any> = {};
    for (const [field, def] of Object.entries<any>(command.output ?? {})) {
      if (result[field] === undefined && def.optional) continue;
      const parsed = parseValue(def, result[field], doc.types);
      if (!parsed.ok) throw new Error(`Output ${field} of ${name}: ${parsed.message}`);
      data[field] = parsed.value;
    }
    const json = { data, invalidates: invalidatedViews(doc, name) };
    if (remember) {
      rt.run(
        `INSERT INTO "_vard_replies" ("slot", "hash", "reply", "created_at") VALUES (:slot, :hash, :reply, :now)`,
        { slot, hash, reply: JSON.stringify(json), now: caller.now },
      );
    }
    rt.db.exec("COMMIT");
    void rt.deliverEvents();
    return { json, replayed: false };
  } catch (err) {
    if (rt.db.isTransaction) rt.db.exec("ROLLBACK");
    throw storageProblem(err) ?? err;
  }
}

/** Step 5. A row the caller cannot see gives exactly the same answer as no row. */
function loadTarget(rt: Runtime, caller: Caller, name: string, input: Record<string, any>) {
  const target = rt.doc.commands[name].target;
  if (!target) return null;
  const { entity, by, field = "id", allow_hidden } = target;
  const c = createCtx(rt.doc, caller);
  const rows = { row: { alias: "target", entity } };
  const visible =
    allow_hidden || caller.system
      ? TRUE
      : policySql(c, rt.doc.entities[entity].visibility.row, { known: c.base, rows });
  const sql = `SELECT target.*, ${outSql(visible)} AS "__visible" FROM ${q(entity)} AS target WHERE target.${q(field)} = ${c.binder.bind(input[by])}`;
  const row =
    input[by] === null || input[by] === undefined ? undefined : rt.get(sql, c.binder.params);
  if (!row?.__visible) {
    const reason = row ? "the caller cannot see the row" : "there is no such row";
    rt.log({ level: "info", event: "not_found", operation: name, reason });
    throw NOT_FOUND();
  }
  return presentRow(rt, entity, row);
}

/** Step 6. */
function checkAccess(rt: Runtime, caller: Caller, name: string, input: any, target: any): void {
  if (caller.system) return;
  const command = rt.doc.commands[name];
  const c = createCtx(rt.doc, caller);
  const known = { ...c.base, input: { value: input, fields: commandInput(rt.doc, name) as any } };
  const entity = command.target?.entity;
  const rows: Record<string, { alias: string; entity: string }> = target
    ? { target: { alias: "target", entity } }
    : {};
  const access = policySql(c, command.access, { known, rows });
  let allowed = access.k === "const" && access.v === true;
  if (access.k === "sql") {
    const from = target
      ? ` FROM ${q(entity)} AS target WHERE target."id" = ${c.binder.bind(target.id)}`
      : "";
    allowed = Boolean(rt.get(`SELECT ${access.sql} AS "ok"${from}`, c.binder.params)?.ok);
  }
  if (!allowed) throw new Problem(403, "Forbidden", "You cannot do this.");
}

/** Step 8, options. */
function checkOptions(rt: Runtime, fields: Record<string, any>, input: Record<string, any>): void {
  for (const [name, def] of Object.entries(fields)) {
    if (!def.choice_set || input[name] === undefined || input[name] === null) continue;
    for (const id of [input[name]].flat()) {
      const option = rt.options.get(id);
      if (!option || option.set !== def.choice_set) {
        throw new Problem(422, "InvalidOption", `${name} is not a valid choice.`);
      }
      if (!option.active)
        throw new Problem(422, "OptionArchived", `${name} can no longer be chosen.`);
    }
  }
}

/** Step 8, files. One answer whatever the reason, so nobody can learn about the files of others. */
function checkFiles(rt: Runtime, caller: Caller, command: string, fields: any, input: any): void {
  for (const [name, def] of Object.entries<any>(fields)) {
    if (def.type !== "file" || input[name] === undefined || input[name] === null) continue;
    const file = rt.get(`SELECT * FROM "_vard_files" WHERE "id" = :id`, { id: input[name] });
    // The application has the files it made itself, and never one that somebody uploaded.
    const mine = caller.system
      ? file?.owner_id === null && file.command === null
      : caller.actor.id !== null &&
        file?.owner_id === caller.actor.id &&
        file.command === command &&
        file.input === name;
    if (!file || !mine || file.attached) {
      throw new Problem(422, "InvalidFile", `${name} is not a file you have uploaded for this.`);
    }
  }
}

interface FindOptions {
  limit?: number;
  sort_by?: { field: string; dir?: "asc" | "desc" }[];
}

const COMPARE: Record<string, string> = { gt: ">", gte: ">=", lt: "<", lte: "<=" };
/** The types whose values have an order. Those of an enum would be compared by their letters. */
const ORDERED = ["int", "float", "decimal", "date", "timestamp", "string", "email", "uuid"];

/**
 * The WHERE of a find. A value means "is equal to", and `{ gt, gte, lt, lte, in, not }` compares.
 * `not` takes a value, `null` or a list. `ne` is the older name of `not` with one value.
 * A value that is `undefined` is a mistake in the handler: leaving it out would match every row.
 * So is a comparison with nothing in it, such as a `Date`.
 * Every value is put in the form it is stored in, so that a time with another zone, or without
 * milliseconds, compares as the time it is. A value of the wrong type is a mistake too.
 */
function matchSql(rt: Runtime, entity: string, fields: Record<string, any>, match: any) {
  const params: Record<string, any> = {};
  const parts: string[] = [];
  const bind = (field: string, def: any, value: unknown) => {
    let stored = value;
    if (def.type !== "json" && def.type !== "file" && !def.array) {
      // Only the form is checked: a value outside the limits of the field matches no row.
      const plain = { ...def, nullable: false, constraints: undefined };
      const parsed = parseValue(plain, value, rt.doc.types);
      if (!parsed.ok) {
        throw new Error(
          `A find on ${entity} got ${JSON.stringify(value)} for ${field}. ${parsed.message}`,
        );
      }
      stored = parsed.value;
    }
    const key = `m${Object.keys(params).length}`;
    params[key] = toDb(def, stored);
    return `:${key}`;
  };
  if (!isObject(match)) throw new Error(`A find on ${entity} must get an object of fields.`);
  for (const [field, value] of Object.entries(match)) {
    const def = fields[field];
    if (!def) throw new Error(`${entity} has no field ${field}.`);
    const column = q(field);
    if (value === undefined) throw new Error(`A find on ${entity} got undefined for ${field}.`);
    // A value that is an object itself can only be asked for as it is, or for being there.
    const whole = def.type === "json" || def.type === "file" || def.array;
    if (value === null) parts.push(`${column} IS NULL`);
    else if (whole && isObject(value) && isThere(value)) parts.push(`${column} IS NOT NULL`);
    else if (!isObject(value) || whole) parts.push(`${column} = ${bind(field, def, value)}`);
    else {
      if (Object.keys(value).length === 0) {
        const what = value instanceof Date ? "a Date. Give the time as a text" : "{}";
        throw new Error(`A find on ${entity} got nothing to compare ${field} with: ${what}.`);
      }
      for (const [op, operand] of Object.entries<any>(value)) {
        if (operand === undefined) {
          throw new Error(`A find on ${entity} got undefined for ${field}.${op}.`);
        }
        if (op === "in") {
          if (!Array.isArray(operand)) throw new Error(`${field}.in must be a list.`);
          const list = operand.map((v) => bind(field, def, v)).join(", ");
          parts.push(operand.length ? `${column} IN (${list})` : "0");
        } else if (op === "not" && Array.isArray(operand)) {
          const list = operand.map((v) => bind(field, def, v)).join(", ");
          // A row without a value has none of them.
          if (operand.length) parts.push(`(${column} IS NULL OR ${column} NOT IN (${list}))`);
        } else if (op === "not" || op === "ne") {
          parts.push(
            operand === null
              ? `${column} IS NOT NULL`
              : `${column} IS NOT ${bind(field, def, operand)}`,
          );
        } else if (COMPARE[op] && !ORDERED.includes(def.type)) {
          throw new Error(
            `${entity}.${field} is ${def.type}, which has no order to compare by. Name the values: { in: [...] }.`,
          );
        } else if (COMPARE[op] && operand !== null) {
          parts.push(
            def.type === "decimal"
              ? `vard_dcmp(${column}, ${bind(field, def, operand)}) ${COMPARE[op]} 0`
              : `${column} ${COMPARE[op]} ${bind(field, def, operand)}`,
          );
        } else throw new Error(`A find on ${entity} cannot compare ${field} with ${op}.`);
      }
    }
  }
  return { where: parts.length ? ` WHERE ${parts.join(" AND ")}` : "", params };
}

/** `{ not: null }`: has a value, whatever it is. */
const isThere = (value: Record<string, any>) => {
  const keys = Object.keys(value);
  return keys.length === 1 && ["not", "ne"].includes(keys[0]!) && value[keys[0]!] === null;
};

/** What may be done with the rows of one entity. A list names the fields that may be written. */
export interface Rights {
  read: boolean;
  create?: string[] | true;
  update?: string[] | true;
  delete?: boolean;
}

/**
 * The stored rows of every entity, without policies: `ctx.tx` of a handler, and what the
 * application itself uses outside a request. `who` is named when something is not allowed.
 */
export function storedRows(
  rt: Runtime,
  caller: Caller,
  who: string,
  rights: (entity: string) => Rights,
): Record<string, any> {
  const { doc } = rt;
  const tx: Record<string, any> = {};
  for (const entity of Object.keys(doc.entities)) {
    const fields = entityFields(doc, entity) as Record<string, any>;
    const may = rights(entity);
    const mustRead = () => {
      if (!may.read) throw new Error(`${who} cannot read ${entity}.`);
    };
    const mayWrite = (part: "create" | "update", names: string[]) => {
      const allowed = may[part];
      if (!allowed) throw new Error(`${who} cannot ${part} ${entity}.`);
      if (allowed === true) {
        const unknown = names.filter((f) => !Object.hasOwn(doc.entities[entity].fields, f));
        if (unknown.length) {
          throw new Error(`${entity} has no field ${unknown.join(", ")} that can be written.`);
        }
        return;
      }
      const extra = names.filter((f) => !allowed.includes(f));
      if (extra.length) throw new Error(`${who} cannot ${part} ${entity}.${extra.join(", ")}.`);
    };
    tx[entity] = {
      get(id: string) {
        mustRead();
        const row = loadRow(rt, entity, id);
        return row ? presentRow(rt, entity, row) : null;
      },
      find(match: Record<string, any> = {}, options: FindOptions = {}) {
        mustRead();
        const { where, params } = matchSql(rt, entity, fields, match);
        const order = (options.sort_by ?? []).flatMap(({ field, dir }) => {
          const def = fields[field];
          if (!def) throw new Error(`${entity} has no field ${field}.`);
          const key = def.type === "decimal" ? `vard_dkey(${q(field)})` : q(field);
          // Rows without a value come last, as in a view.
          return [`(${key} IS NULL)`, `${key} ${dir === "desc" ? "DESC" : "ASC"}`];
        });
        let sql = `SELECT * FROM ${q(entity)}${where} ORDER BY ${[...order, '"id"'].join(", ")}`;
        if (options.limit !== undefined) {
          if (!Number.isInteger(options.limit) || options.limit < 0) {
            throw new Error(`The limit of a find by ${who} must be a whole number, 0 or more.`);
          }
          sql += ` LIMIT ${options.limit}`;
        }
        return rt.all(sql, params).map((row) => presentRow(rt, entity, row));
      },
      count(match: Record<string, any> = {}) {
        mustRead();
        const { where, params } = matchSql(rt, entity, fields, match);
        return Number(rt.get(`SELECT COUNT(*) AS "n" FROM ${q(entity)}${where}`, params)!.n);
      },
      sum(field: string, match: Record<string, any> = {}) {
        mustRead();
        const def = fields[field];
        if (!def || !["int", "float", "decimal"].includes(def.type)) {
          throw new Error(`${entity}.${field} is not a number, so it cannot be added up.`);
        }
        const { where, params } = matchSql(rt, entity, fields, match);
        const sql = `SELECT ${q(field)} AS "v" FROM ${q(entity)}${where}`;
        const values = rt.all(sql, params).flatMap((row) => (row.v === null ? [] : [row.v]));
        // Decimals are added as whole numbers, never as floats.
        if (def.type === "decimal") return decimal.round(decimal.sum(values), def.scale);
        return values.reduce((total, value) => total + Number(value), 0);
      },
      create(values: Record<string, any>) {
        mayWrite("create", Object.keys(values));
        return insertRow(rt, caller, entity, values);
      },
      update(id: string, patch: Record<string, any>) {
        mayWrite("update", Object.keys(patch));
        return updateRow(rt, caller.now, entity, id, patch);
      },
      delete(id: string) {
        if (!may.delete) throw new Error(`${who} cannot delete ${entity}.`);
        removeRow(rt, caller.now, entity, id);
      },
    };
  }
  return tx;
}

/** Step 9. The handler reads stored rows without policies, but can only do what is declared. */
function handlerContext(rt: Runtime, caller: Caller, name: string, input: any, target: any) {
  const { doc } = rt;
  const command = doc.commands[name];
  const writes: Record<string, any> = command.writes ?? {};
  const reads = (entity: string) =>
    Boolean(writes[entity]) ||
    (command.reads ?? []).includes(entity) ||
    command.target?.entity === entity;
  const files = handlerFiles(rt, caller.now, name, input, reads);
  const tx = storedRows(rt, caller, name, (entity) => ({
    read: reads(entity),
    create: writes[entity]?.create,
    update: writes[entity]?.update,
    delete: Boolean(writes[entity]?.delete),
  }));
  const ports: Record<string, any> = {};
  for (const port of command.uses_ports ?? []) {
    // A port gets no other files than the handler itself may read.
    ports[port] = callPort(rt, port, files.read);
  }
  return {
    actor: caller.actor,
    client: caller.client,
    now: caller.now,
    input,
    target,
    tx,
    files,
    ports,
    emit(event: string, payload: Record<string, any>) {
      if (!(command.emits ?? []).includes(event)) throw new Error(`${name} cannot emit ${event}.`);
      let checked: Record<string, any>;
      try {
        checked = parseFields(doc, doc.events[event].payload, payload);
      } catch (err: any) {
        const fields = (err.errors ?? []).map((e: any) => `${e.field}: ${e.message}`).join(" ");
        throw new Error(`${name} emitted ${event} with a wrong payload. ${fields}`);
      }
      rt.run(
        `INSERT INTO "_vard_events" ("name", "payload", "created_at") VALUES (:name, :payload, :now)`,
        { name: event, payload: JSON.stringify(checked), now: caller.now },
      );
    },
    fail(code: string, detail?: string): never {
      const status = command.errors?.[code];
      if (status === undefined) throw new Error(`${name} has no error ${code}.`);
      throw new Problem(status, code, detail ?? "The command stopped.");
    },
  };
}
