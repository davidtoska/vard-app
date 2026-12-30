// Commands: the ten steps in "Order of checks", chapter 3 of the standard.
import { createHash } from "node:crypto";
import { commandInput, entityFields, invalidatedViews, parseValue } from "vard-format";
import { type Caller, createCtx, outSql, policySql, TRUE } from "./conditions.ts";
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
import { canonicalJson, Problem, parseFields } from "./util.ts";

const NOT_FOUND = () => new Problem(404, "NotFound", "There is no such row.");

/** Step 2. */
export function checkKey(command: any, key: string | undefined): void {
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

/** Step 9. The handler reads stored rows without policies, but can only do what is declared. */
function handlerContext(rt: Runtime, caller: Caller, name: string, input: any, target: any) {
  const { doc } = rt;
  const command = doc.commands[name];
  const writes: Record<string, any> = command.writes ?? {};
  const tx: Record<string, any> = {};
  for (const entity of Object.keys(doc.entities)) {
    const fields = entityFields(doc, entity) as Record<string, any>;
    const declared = writes[entity] ?? {};
    const canRead =
      Boolean(writes[entity]) ||
      (command.reads ?? []).includes(entity) ||
      command.target?.entity === entity;
    const mustRead = () => {
      if (!canRead) throw new Error(`${name} cannot read ${entity}.`);
    };
    const mayWrite = (part: "create" | "update", names: string[]) => {
      const allowed: string[] | undefined = declared[part];
      if (!allowed) throw new Error(`${name} cannot ${part} ${entity}.`);
      const extra = names.filter((f) => !allowed.includes(f));
      if (extra.length) throw new Error(`${name} cannot ${part} ${entity}.${extra.join(", ")}.`);
    };
    tx[entity] = {
      get(id: string) {
        mustRead();
        const row = loadRow(rt, entity, id);
        return row ? presentRow(rt, entity, row) : null;
      },
      find(match: Record<string, any> = {}, options: { limit?: number } = {}) {
        mustRead();
        const params: Record<string, any> = {};
        const where = Object.entries(match).map(([field, value], i) => {
          const def = fields[field];
          if (!def) throw new Error(`${entity} has no field ${field}.`);
          if (value === null) return `${q(field)} IS NULL`;
          params[`m${i}`] = toDb(def, value);
          return `${q(field)} = :m${i}`;
        });
        let sql = `SELECT * FROM ${q(entity)}`;
        if (where.length) sql += ` WHERE ${where.join(" AND ")}`;
        sql += ` ORDER BY "id"`;
        if (options.limit !== undefined) sql += ` LIMIT ${Math.trunc(options.limit)}`;
        return rt.all(sql, params).map((row) => presentRow(rt, entity, row));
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
        if (!declared.delete) throw new Error(`${name} cannot delete ${entity}.`);
        removeRow(rt, caller.now, entity, id);
      },
    };
  }
  const ports: Record<string, any> = {};
  for (const port of command.uses_ports ?? []) {
    if (!rt.ports[port]) throw new Error(`The port ${port} is not set up.`);
    ports[port] = rt.ports[port];
  }
  return {
    actor: caller.actor,
    client: caller.client,
    now: caller.now,
    input,
    target,
    tx,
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
