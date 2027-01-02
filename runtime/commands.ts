// Commands: the ten steps in "Order of checks", chapter 3 of the standard.
import { createHash } from "node:crypto";
import { commandInput, entityFields, invalidatedViews, parseValue } from "vard-format";
import { type Caller, createCtx, outSql, policySql, TRUE } from "./conditions.ts";
import { decimal } from "./decimal.ts";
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
import { canonicalJson, isObject, Problem, parseFields, shown } from "./util.ts";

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

/** A handler that took longer than it may. Its command did nothing. */
export class CommandTimeout extends Error {
  constructor(name: string, ms: number) {
    super(
      `${name} did not end in ${ms / 1000} seconds, so it was stopped, and nothing it did was stored. What it did through a port is done. Is a port waiting for something that does not answer?`,
    );
    this.name = "CommandTimeout";
  }
}

/**
 * Runs a handler, and not for longer than it may take. Commands wait for each other, so one that
 * never ends would stop all of them. What the handler does afterwards is stopped by its context.
 */
async function withLimit<T>(name: string, ms: number | undefined, work: () => T | Promise<T>) {
  const result = work();
  if (!(result instanceof Promise) || ms === undefined) return result;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CommandTimeout(name, ms)), ms);
  });
  try {
    return await Promise.race([result, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Steps 4 to 10. The caller, the key and the input are already checked. */
export async function runCommand(
  rt: Runtime,
  caller: Caller,
  name: string,
  key: string | undefined,
  input: Record<string, any>,
  timeout?: number,
): Promise<Reply> {
  const { doc } = rt;
  const command = doc.commands[name];
  const remember = key !== undefined && command.idempotency !== "none";
  const slot = JSON.stringify([caller.client, caller.actor.id, name, key]);
  const hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const work = async (): Promise<Reply> => {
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
    const target = loadTarget(rt, caller, name, input);
    checkAccess(rt, caller, name, input, target);
    if (command.target?.check_version && target!.version !== input.expected_version) {
      throw new Problem(409, "VersionConflict", "Someone else changed this first.");
    }
    checkOptions(rt, command.input ?? {}, input);
    checkFiles(rt, caller, name, command.input ?? {}, input);

    const handler = rt.handlers[name];
    if (!handler) throw new Error(`There is no handler for ${name}.`);
    const { context, end } = handlerContext(rt, caller, name, input, target);
    let result: Record<string, any>;
    try {
      result = ((await withLimit(name, timeout, () => handler(context))) ?? {}) as typeof result;
    } finally {
      // The transaction ends here. What the handler left running must not write in the next one.
      end();
    }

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
    return { json, replayed: false };
  };
  // The write lock is taken first, so the target cannot change before the end.
  try {
    return await rt.transaction("write", work);
  } catch (err) {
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
  const visible = allow_hidden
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
    const mine = file && caller.actor.id !== null && file.owner_id === caller.actor.id;
    if (!mine || file.attached || file.command !== command || file.input !== name) {
      throw new Problem(422, "InvalidFile", `${name} is not a file you have uploaded for this.`);
    }
  }
}

interface FindOptions {
  limit?: number;
  sort_by?: { field: string; dir?: "asc" | "desc" }[];
}

const COMPARE: Record<string, string> = { gt: ">", gte: ">=", lt: "<", lte: "<=" };

/**
 * The WHERE of a find. A value means "is equal to", and `{ gt, gte, lt, lte, ne, in }` compares.
 * A value that is `undefined` is a mistake in the handler: leaving it out would match every row.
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
        throw new Error(`A find on ${entity} got ${shown(value)} for ${field}. ${parsed.message}`);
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
    if (value === null) parts.push(`${column} IS NULL`);
    else if (!isObject(value) || def.type === "json" || def.type === "file" || def.array) {
      parts.push(`${column} = ${bind(field, def, value)}`);
    } else {
      for (const [op, operand] of Object.entries<any>(value)) {
        if (operand === undefined) {
          throw new Error(`A find on ${entity} got undefined for ${field}.${op}.`);
        }
        if (op === "in") {
          if (!Array.isArray(operand)) throw new Error(`${field}.in must be a list.`);
          const list = operand.map((v) => bind(field, def, v)).join(", ");
          parts.push(operand.length ? `${column} IN (${list})` : "0");
        } else if (op === "ne") {
          parts.push(
            operand === null
              ? `${column} IS NOT NULL`
              : `${column} IS NOT ${bind(field, def, operand)}`,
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

/**
 * Step 9. The handler reads stored rows without policies, but can only do what is declared. After
 * `end` it can do nothing: the steps from 5 to 10 are one transaction, and it is over.
 */
function handlerContext(rt: Runtime, caller: Caller, name: string, input: any, target: any) {
  const { doc } = rt;
  const command = doc.commands[name];
  const writes: Record<string, any> = command.writes ?? {};
  const tx = storedRows(rt, caller, name, (entity) => ({
    read:
      Boolean(writes[entity]) ||
      (command.reads ?? []).includes(entity) ||
      command.target?.entity === entity,
    create: writes[entity]?.create,
    update: writes[entity]?.update,
    delete: Boolean(writes[entity]?.delete),
  }));
  let live = true;
  const guard =
    <A extends any[], R>(what: string, work: (...args: A) => R) =>
    (...args: A): R => {
      if (!live) {
        throw new Error(
          `${name} has ended, and its handler called ${what} afterwards. Is an await missing?`,
        );
      }
      return work(...args);
    };
  for (const [entity, methods] of Object.entries<Record<string, any>>(tx)) {
    for (const [method, work] of Object.entries(methods)) {
      methods[method] = guard(`tx.${entity}.${method}`, work);
    }
  }
  const ports: Record<string, any> = {};
  for (const port of command.uses_ports ?? []) {
    const given = rt.ports[port];
    if (!given) throw new Error(`The port ${port} is not set up.`);
    // Called on the port itself, which can be an object that needs its `this`.
    ports[port] = Object.fromEntries(
      Object.keys(doc.ports[port].methods ?? {}).map((method) => [
        method,
        guard(`ports.${port}.${method}`, (input: any) => given[method]!(input)),
      ]),
    );
  }
  const context = {
    actor: caller.actor,
    client: caller.client,
    now: caller.now,
    input,
    target,
    tx,
    ports,
    emit: guard("emit", (event: string, payload: Record<string, any>) => {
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
    }),
    fail(code: string, detail?: string): never {
      const status = command.errors?.[code];
      if (status === undefined) throw new Error(`${name} has no error ${code}.`);
      throw new Problem(status, code, detail ?? "The command stopped.");
    },
  };
  const end = () => {
    live = false;
  };
  return { context, end };
}
