// Commands: the eleven steps in "Order of checks", chapter 3 of the standard.
import { createHash } from "node:crypto";
import { commandInput, entityFields, invalidatedViews, parseValue } from "vard-format";
import {
  type Caller,
  compile,
  conditionalErrors,
  createCtx,
  outSql,
  policySql,
  type Scope,
  TRUE,
} from "./conditions.ts";
import { decimal } from "./decimal.ts";
import { callPort, handlerFiles } from "./files.ts";
import { STOPPED } from "./messages.ts";
import {
  insertRow,
  loadRow,
  presentRow,
  type Runtime,
  removeRow,
  storageProblem,
  updateRow,
} from "./runtime.ts";
import { amongSql, presentOption, q, sortKey, toDb } from "./schema.ts";
import {
  canonicalJson,
  errorStatus,
  type Input,
  isObject,
  own,
  Problem,
  parseFields,
  RowProblem,
  shown,
  todayOf,
} from "./util.ts";

/** How long the answer to a key is remembered. The standard asks for at least 24 hours. */
const REPLY_DAYS = 30;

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
  constructor(message: string) {
    super(message);
    this.name = "CommandTimeout";
  }
}

/**
 * Steps 4 to 11. The caller, the key and the input are already checked. `now` gives the caller as
 * they are stored when the lock is taken, and throws when they may not call any more.
 */
export async function runCommand(
  rt: Runtime,
  asked: Caller,
  name: string,
  key: string | undefined,
  given: Input,
  now: () => Caller = () => asked,
): Promise<Reply> {
  const { doc } = rt;
  const command = doc.commands[name];
  const input = given.values;
  const remember = key !== undefined && command.idempotency !== "none";
  const slot = JSON.stringify([asked.client, asked.actor.id, name, key]);
  const hash = createHash("sha256").update(canonicalJson(given.same)).digest("hex");
  const work = async (): Promise<Reply> => {
    const caller = now();
    // Asked when the lock is taken: another process may have been running the same request.
    const sql = `SELECT "hash", "reply" FROM "_vard_replies" WHERE "slot" = :slot`;
    const earlier = remember ? rt.get(sql, { slot }) : undefined;
    if (earlier) {
      if (earlier.hash !== hash) {
        throw new Problem(422, "IdempotencyKeyReused", "This key was used with other input.");
      }
      return { json: JSON.parse(earlier.reply), replayed: true };
    }

    const target = loadTarget(rt, caller, name, input);
    checkAccess(rt, caller, name, input, target);
    if (command.target?.check_version && target!.version !== input.expected_version) {
      throw new Problem(409, "VersionConflict", "Someone else changed this first.");
    }
    checkErrors(rt, caller, name, input, target);
    checkOptions(rt, command.input ?? {}, input);
    checkFiles(rt, caller, name, command.input ?? {}, input);

    const handler = own(rt.handlers, name);
    if (!handler) throw new Error(`There is no handler for ${name}.`);
    const life = startLife(name, true);
    const ctx = handlerContext(rt, caller, name, input, target, life);
    const result = ((await settle(rt, life, () => handler(ctx))) ?? {}) as Record<string, any>;

    const data: Record<string, any> = {};
    for (const [field, def] of Object.entries<any>(command.output ?? {})) {
      const given = own(result, field);
      if (given === undefined && def.optional) continue;
      const parsed = parseValue(def, given, doc.types);
      if (!parsed.ok) throw new Error(`Output ${field} of ${name}: ${parsed.message}`);
      data[field] = parsed.value;
    }
    const json = { data, invalidates: invalidatedViews(doc, name) };
    if (remember) {
      // By the real clock, and not `now`, which can stand still or be another time in a test.
      const at = new Date();
      rt.run(
        `INSERT INTO "_vard_replies" ("slot", "hash", "reply", "created_at") VALUES (:slot, :hash, :reply, :at)`,
        { slot, hash, reply: JSON.stringify(json), at: at.toISOString() },
      );
      const oldest = new Date(at.getTime() - REPLY_DAYS * 86_400_000).toISOString();
      rt.run(`DELETE FROM "_vard_replies" WHERE "created_at" < :oldest`, { oldest });
    }
    return { json, replayed: false };
  };
  try {
    // The write lock is taken first, so the target cannot change before the end.
    const reply = await rt.transaction("write", work);
    if (!reply.replayed) void rt.deliverEvents();
    return reply;
  } catch (err) {
    const problem = storageProblem(err) ?? err;
    if (!(problem instanceof RowProblem)) throw problem;
    if (problem.code !== "InvariantViolation") {
      const reason = problem.message;
      rt.log({ level: "info", event: "row_refused", operation: name, reason });
    }
    // Only an input that the caller sent is named. What else was wrong is in the log.
    throw problem.for(
      (field) => given.sent.has(field) && Object.hasOwn(command.input ?? {}, field),
    );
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

/** What `access` and the `when` of an error read, and the FROM that gives the row it is about. */
function aboutCommand(rt: Runtime, caller: Caller, name: string, input: any, target: any) {
  const c = createCtx(rt.doc, caller);
  const entity = rt.doc.commands[name].target?.entity;
  const fields = commandInput(rt.doc, name) as any;
  const scope: Scope = {
    known: { ...c.base, input: { value: input, fields } },
    rows: target ? { target: { alias: "target", entity } } : {},
  };
  const from = () =>
    target ? ` FROM ${q(entity)} AS target WHERE target."id" = ${c.binder.bind(target.id)}` : "";
  return { c, scope, from };
}

/** Step 6. */
function checkAccess(rt: Runtime, caller: Caller, name: string, input: any, target: any): void {
  if (caller.system) return;
  const { c, scope, from } = aboutCommand(rt, caller, name, input, target);
  const access = policySql(c, rt.doc.commands[name].access, scope);
  let allowed = access.k === "const" && access.v === true;
  if (access.k === "sql") {
    allowed = Boolean(rt.get(`SELECT ${access.sql} AS "ok"${from()}`, c.binder.params)?.ok);
  }
  if (!allowed) throw new Problem(403, "Forbidden", "You cannot do this.");
}

/**
 * Step 8. A condition that is true or unknown stops the command, and the first code is the answer.
 * It holds for the application itself too: it is about the state, and not about who is asking.
 */
function checkErrors(rt: Runtime, caller: Caller, name: string, input: any, target: any): void {
  const errors = conditionalErrors(rt.doc.commands[name]);
  if (errors.length === 0) return;
  const { c, scope, from } = aboutCommand(rt, caller, name, input, target);
  const outs = errors.map(({ when }) => compile(c, when, scope, "raw"));
  const columns = outs.flatMap((out, i) =>
    out.k === "sql" ? [`(${out.sql} IS NOT FALSE) AS "stops_${i}"`] : [],
  );
  const row = columns.length
    ? rt.get(`SELECT ${columns.join(", ")}${from()}`, c.binder.params)
    : undefined;
  const at = outs.findIndex((out, i) =>
    out.k === "sql" ? row?.[`stops_${i}`] !== 0 : out.v !== false,
  );
  const stopped = errors[at];
  // What was compared is not said: the condition may read what the caller may not.
  if (stopped) throw new Problem(stopped.status, stopped.code, STOPPED);
}

/** Step 9, options. */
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

/** Step 9, files. One answer whatever the reason, so nobody can learn about the files of others. */
function checkFiles(rt: Runtime, caller: Caller, command: string, fields: any, input: any): void {
  for (const [name, def] of Object.entries<any>(fields)) {
    if (def.type !== "file" || input[name] === undefined || input[name] === null) continue;
    const file = rt.get(
      `SELECT "owner_id", "client", "command", "input", "attached" FROM "_vard_files" WHERE "id" = :id`,
      { id: input[name] },
    );
    // The application has the files it made itself, and never one that somebody uploaded.
    const mine = caller.system
      ? file?.owner_id === null && file.command === null
      : caller.actor.id !== null &&
        file?.owner_id === caller.actor.id &&
        file.client === caller.client &&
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
  const stored = (field: string, def: any, value: unknown) => {
    let given = value;
    if (def.type !== "json" && def.type !== "file") {
      // Only the form is checked: a value outside the limits of the field matches no row.
      const plain = { ...def, nullable: false, constraints: undefined };
      const parsed = parseValue(plain, value, rt.doc.types);
      if (!parsed.ok) {
        throw new Error(`A find on ${entity} got ${shown(value)} for ${field}. ${parsed.message}`);
      }
      given = parsed.value;
    }
    return toDb(def, given);
  };
  const add = (value: unknown) => {
    const key = `m${Object.keys(params).length}`;
    params[key] = value;
    return `:${key}`;
  };
  const bind = (field: string, def: any, value: unknown) => add(stored(field, def, value));
  if (!isObject(match)) throw new Error(`A find on ${entity} must get an object of fields.`);
  for (const [field, value] of Object.entries(match)) {
    const def = own(fields, field);
    if (!def) throw new Error(`${entity} has no field ${field}.`);
    const column = q(field);
    if (value === undefined) throw new Error(`A find on ${entity} got undefined for ${field}.`);
    if (def.array) {
      const ops = isObject(value) ? Object.keys(value) : [];
      const has = ops.length === 1 && ops[0] === "has" ? (value as any).has : undefined;
      if (has === undefined || has === null) {
        throw new Error(
          `${entity}.${field} is a list. A find asks whether it has a value: { ${field}: { has: ... } }.`,
        );
      }
      const wanted = bind(field, { ...def, array: false }, has);
      parts.push(
        def.type === "decimal"
          ? `EXISTS (SELECT 1 FROM json_each(${column}) AS je WHERE vard_dcmp(je.value, ${wanted}) = 0)`
          : def.type === "float"
            ? `vard_has(${column}, ${wanted})`
            : `EXISTS (SELECT 1 FROM json_each(${column}) AS je WHERE je.value = ${wanted})`,
      );
      continue;
    }
    // A value that is an object itself can only be asked for as it is, or for being there.
    const whole = def.type === "json" || def.type === "file";
    if (value === null) parts.push(`${column} IS NULL`);
    else if (whole && isObject(value) && isThere(value)) parts.push(`${column} IS NOT NULL`);
    else if (!isObject(value) || whole) parts.push(`${column} = ${bind(field, def, value)}`);
    else {
      if (Object.keys(value).length === 0) {
        const what = value instanceof Date ? "a Date. Give the time as a text" : "{}";
        throw new Error(`A find on ${entity} got nothing to compare ${field} with: ${what}.`);
      }
      for (const [op, operand] of Object.entries<any>(value)) {
        const compare = own(COMPARE, op);
        if (operand === undefined) {
          throw new Error(`A find on ${entity} got undefined for ${field}.${op}.`);
        }
        if (op === "in") {
          if (!Array.isArray(operand)) throw new Error(`${field}.in must be a list.`);
          const list = operand.map((v) => stored(field, def, v));
          parts.push(amongSql(def.type, column, list, add));
        } else if (op === "not" && Array.isArray(operand)) {
          const list = operand.map((v) => stored(field, def, v));
          // A row without a value has none of them.
          parts.push(`(${column} IS NULL OR NOT ${amongSql(def.type, column, list, add)})`);
        } else if (op === "not" || op === "ne") {
          parts.push(
            operand === null
              ? `${column} IS NOT NULL`
              : `${column} IS NOT ${bind(field, def, operand)}`,
          );
        } else if (compare && !ORDERED.includes(def.type)) {
          throw new Error(
            `${entity}.${field} is ${def.type}, which has no order to compare by. Name the values: { in: [...] }.`,
          );
        } else if (compare && operand !== null) {
          parts.push(
            def.type === "decimal"
              ? `vard_dcmp(${column}, ${bind(field, def, operand)}) ${compare} 0`
              : `${column} ${compare} ${bind(field, def, operand)}`,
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

/**
 * How long something that was handed out may be used. Work that goes on after its command has
 * ended would store its changes after the rollback, or as a part of the command of someone else.
 */
export interface Life {
  who: string;
  ended: boolean;
  /** True when what it writes belongs to a transaction. */
  transaction: boolean;
  /** The ports that have not answered yet. */
  waiting: Set<string>;
}

export const startLife = (who: string, transaction: boolean): Life => ({
  who,
  ended: false,
  transaction,
  waiting: new Set(),
});

/** The same methods, that throw when the work they were handed to has ended. */
export function during<M extends Record<string, (...args: any[]) => any>>(
  rt: Runtime,
  life: Life,
  prefix: string,
  methods: M,
): M {
  const guarded = Object.entries(methods).map(([method, run]) => [
    method,
    (...args: any[]) => {
      if (life.ended) {
        const reason = `${life.who} has ended, so ${prefix}${method} did nothing. Await everything that is started, also when a part of it fails.`;
        // The error may end in a promise that nobody waits for, so the log says it too.
        rt.log({ level: "error", event: "late_use", operation: life.who, reason });
        throw new Error(reason);
      }
      if (life.transaction && !rt.db.isTransaction) {
        throw new Error(`The transaction of ${life.who} was ended by an earlier error.`);
      }
      return run(...args);
    },
  ]);
  return Object.fromEntries(guarded) as M;
}

/** Waits for the work, but no longer than the service allows, and ends its life. */
export async function settle<T>(rt: Runtime, life: Life, work: () => T | Promise<T>): Promise<T> {
  const limit = rt.handlerTimeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    if (limit === Number.POSITIVE_INFINITY) return;
    const stop = () => {
      const ports = [...life.waiting].join(", ");
      reject(
        new CommandTimeout(
          `${life.who} did not finish within ${limit} ms${ports ? `. It was waiting for the port ${ports}` : ""}. Nothing was stored. Give what it waits for a shorter time limit of its own, or set handlerTimeoutMs in src/main.ts.`,
        ),
      );
    };
    // The longest time that a timer can have.
    timer = setTimeout(stop, Math.min(limit, 2 ** 31 - 1));
  });
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
    life.ended = true;
  }
}

/** What may be done with the rows of one entity. A list names the fields that may be written. */
export interface Rights {
  read: boolean;
  create?: string[] | true;
  update?: string[] | true;
  delete?: boolean;
}

/** An id as it is stored: one from outside may have capital letters, and is the same id. */
const storedId = (id: string): string => {
  const parsed = parseValue({ type: "uuid" }, id);
  return parsed.ok ? (parsed.value as string) : id;
};

/**
 * The stored rows of every entity, without policies: `ctx.tx` of a handler, and what the
 * application itself uses outside a request. `who` is named when something is not allowed.
 */
export function storedRows(
  rt: Runtime,
  caller: Caller,
  who: string,
  rights: (entity: string) => Rights,
  life: Life,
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
    tx[entity] = during(rt, life, `tx.${entity}.`, {
      get(id: string) {
        mustRead();
        const row = loadRow(rt, entity, storedId(id));
        return row ? presentRow(rt, entity, row) : null;
      },
      find(match: Record<string, any> = {}, options: FindOptions = {}) {
        mustRead();
        const { where, params } = matchSql(rt, entity, fields, match);
        const order = (options.sort_by ?? []).flatMap(({ field, dir }) => {
          const def = own(fields, field);
          if (!def) throw new Error(`${entity} has no field ${field}.`);
          if (def.array || def.type === "json" || def.type === "file") {
            throw new Error(`${entity}.${field} has no order, so rows cannot be sorted by it.`);
          }
          // As in a view: an enum comes in the order of its values.
          const key = sortKey(doc, def, q(field));
          // Rows without a value come last, as in a view.
          return [`(${q(field)} IS NULL)`, `${key} ${dir === "desc" ? "DESC" : "ASC"}`];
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
        const def = own(fields, field);
        if (!def || def.array || !["int", "float", "decimal"].includes(def.type)) {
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
        return updateRow(rt, caller.now, entity, storedId(id), patch);
      },
      delete(id: string) {
        if (!may.delete) throw new Error(`${who} cannot delete ${entity}.`);
        removeRow(rt, caller.now, entity, storedId(id));
      },
    });
  }
  return tx;
}

/** The options of each choice set, for reading: by their key, which never changes, or their id. */
function handlerOptions(rt: Runtime, life: Life): Record<string, any> {
  const show = (row: Record<string, any> | undefined) => (row ? presentOption(row) : null);
  return Object.fromEntries(
    Object.keys(rt.doc.choice_sets ?? {}).map((set) => [
      set,
      during(rt, life, `options.${set}.`, {
        byKey: (key: string) =>
          show(
            rt.get(`SELECT * FROM "_vard_options" WHERE "set_name" = :set AND "key" = :key`, {
              set,
              key,
            }),
          ),
        get(id: string) {
          const option = rt.options.get(storedId(id));
          return show(option?.set === set ? option : undefined);
        },
      }),
    ]),
  );
}

/** Step 10. The handler reads stored rows without policies, but can only do what is declared. */
function handlerContext(
  rt: Runtime,
  caller: Caller,
  name: string,
  input: any,
  target: any,
  life: Life,
) {
  const { doc } = rt;
  const command = doc.commands[name];
  const writes: Record<string, any> = command.writes ?? {};
  const reads = (entity: string) =>
    Boolean(writes[entity]) ||
    (command.reads ?? []).includes(entity) ||
    command.target?.entity === entity;
  const files = during(rt, life, "files.", handlerFiles(rt, caller.now, name, input, reads));
  const rights = (entity: string): Rights => ({
    read: reads(entity),
    create: writes[entity]?.create,
    update: writes[entity]?.update,
    delete: Boolean(writes[entity]?.delete),
  });
  const tx = storedRows(rt, caller, name, rights, life);
  const ports: Record<string, any> = {};
  for (const port of command.uses_ports ?? []) {
    // A port gets no other files than the handler itself may read.
    const given = callPort(rt, port, files.read);
    const call = (method: string) => (input: any) => {
      const answer = given[method]!(input);
      if (answer instanceof Promise) {
        life.waiting.add(`${port}.${method}`);
        // The handler gets this one, so that an error it forgot to await is still unhandled.
        return answer.finally(() => void life.waiting.delete(`${port}.${method}`));
      }
      return answer;
    };
    const methods = Object.keys(given).map((method) => [method, call(method)]);
    ports[port] = during(rt, life, `ports.${port}.`, Object.fromEntries(methods));
  }
  const { emit } = during(rt, life, "", {
    emit(event: string, payload: Record<string, any>) {
      if (!(command.emits ?? []).includes(event)) throw new Error(`${name} cannot emit ${event}.`);
      let checked: Record<string, any>;
      try {
        checked = parseFields(doc, doc.events[event].payload, payload, caller.now);
      } catch (err: any) {
        const fields = (err.errors ?? []).map((e: any) => `${e.field}: ${e.message}`).join(" ");
        throw new Error(`${name} emitted ${event} with a wrong payload. ${fields}`);
      }
      rt.run(
        `INSERT INTO "_vard_events" ("name", "payload", "created_at") VALUES (:name, :payload, :now)`,
        { name: event, payload: JSON.stringify(checked), now: caller.now },
      );
    },
  });
  // The days are there when the service says in which time zone.
  const days = doc.service?.time_zone
    ? { today: todayOf(doc, caller.now), dayOf: (moment: string) => todayOf(doc, moment) }
    : {};
  return {
    actor: caller.actor,
    client: caller.client,
    now: caller.now,
    ...days,
    input,
    target,
    tx,
    files,
    options: handlerOptions(rt, life),
    ports,
    emit,
    fail(code: string, detail?: string): never {
      const status = errorStatus(own(command.errors, code));
      if (status === undefined) throw new Error(`${name} has no error ${code}.`);
      throw new Problem(status, code, detail ?? "The command stopped.");
    },
  };
}
