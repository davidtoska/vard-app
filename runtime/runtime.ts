// What every part of the runtime shares: the document, the database, and how rows are stored.
import { AsyncLocalStorage } from "node:async_hooks";
import type { DatabaseSync } from "node:sqlite";
import { entityFields, parseValue } from "vard-format";
import { type Caller, compile, createCtx } from "./conditions.ts";
import { explain, inUse, missing, pointsNowhere, ruleBroken, taken } from "./messages.ts";
import { fromDb, prepareDatabase, q, toDb } from "./schema.ts";
import { type Doc, type FieldDef, Problem, UNKNOWN_TYPE, uuidv7 } from "./util.ts";

export interface LogEntry {
  level: "info" | "error";
  /**
   * `internal_error`, `not_found`, `event_delivery_failed`, `scheduled_run_failed`,
   * `unknown_actor`, `late_use` when a handler uses its `ctx` after the command has ended, and
   * `unknown_caller` when what `authenticate` gave names no client, role or user of the service.
   * `invariant_broken` is information, and has the name of the invariant.
   */
  event: string;
  operation?: string;
  /** Why, for the developer. Never sent to the caller. */
  reason?: string;
  error?: unknown;
}

export interface StoredEvent {
  seq: number;
  name: string;
  payload: Record<string, any>;
  created_at: string;
}

export interface FileInfo {
  id: string;
  filename: string;
  content_type: string;
  size: number;
}

export interface RuntimeOptions {
  doc: Doc;
  db: DatabaseSync;
  handlers: Record<string, (ctx: any) => unknown>;
  /** What the commands call outside. A method gets its input, and a reader of the files in it. */
  ports?: Record<string, Record<string, (input: any, files: any) => unknown>>;
  log?: (entry: LogEntry) => void;
  /**
   * Called after the transaction, at least once per event, and with one event at a time. Throw to
   * get the event again: after a second, and then after longer and longer, up to five minutes. A
   * command that ends in between is also a reason to try.
   */
  onEvent?: (event: StoredEvent) => void | Promise<void>;
  /**
   * The time of a request, as a timestamp with a time zone: `2027-03-01T09:00:00.000Z`. Default:
   * the clock. What it gives is checked, and stored in UTC with milliseconds.
   */
  now?: () => string;
  /**
   * How long a handler may take, with the ports it waits for, in milliseconds. The service does
   * one thing at a time, so everyone waits meanwhile. After this the command is rolled back and
   * answered as an InternalError. Default: 30000. `Infinity` turns it off.
   */
  handlerTimeoutMs?: number;
}

/** How long to wait, in milliseconds, before an event that failed is delivered again. */
const FIRST_WAIT = 1000;
const LONGEST_WAIT = 300_000;

type Row = Record<string, any>;
type Params = Record<string, any>;

export interface Runtime extends RuntimeOptions {
  ports: Record<string, Record<string, (input: any, files: any) => unknown>>;
  log: (entry: LogEntry) => void;
  now: () => string;
  handlerTimeoutMs: number;
  all(sql: string, params?: Params): Row[];
  get(sql: string, params?: Params): Row | undefined;
  run(sql: string, params?: Params): void;
  /** Runs one request at a time, so that nobody reads what a running command has not saved. */
  exclusive<T>(work: () => T | Promise<T>): Promise<T>;
  /** Throws inside the work of `exclusive`, where waiting for more of it would never end. */
  refuseInside(): void;
  files: {
    describe(id: string | null): Omit<FileInfo, "id"> | null;
    info(id: string | null): FileInfo | null;
  };
  options: { get(id: string): Row | undefined };
  /** Delivers what is waiting, without waiting for it. Called when no command has unsaved changes. */
  deliverEvents(): void;
}

/** Only the values that the SQL names, since SQLite rejects the ones it does not know. */
function used(sql: string, params: Params): Params {
  const out: Params = {};
  for (const [, name] of sql.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)) out[name!] = params[name!];
  return out;
}

export function createRuntime(options: RuntimeOptions): Runtime {
  const { db, doc } = options;
  prepareDatabase(db, doc);
  // A port that is missing is found now, and not by the first caller of a command that uses it.
  for (const [port, def] of Object.entries<any>(doc.ports ?? {})) {
    for (const method of Object.keys(def.methods ?? {})) {
      if (typeof options.ports?.[port]?.[method] !== "function") {
        throw new Error(
          `The port ${port}.${method} is not set up. Give it to createApp: ports: { ${port}: { ${method}(input) { ... } } }.`,
        );
      }
    }
  }
  const handlerTimeoutMs = options.handlerTimeoutMs ?? 30_000;
  if (!(handlerTimeoutMs > 0)) {
    throw new Error("handlerTimeoutMs must be more than 0. Infinity turns the time limit off.");
  }
  const clock = options.now ?? (() => new Date().toISOString());
  let queue: Promise<unknown> = Promise.resolve();
  let delivering = false;
  /** The next attempt, while one is planned. */
  let retry: ReturnType<typeof setTimeout> | undefined;
  let wait = FIRST_WAIT;
  /** Whether a delivery has been tried since the start. */
  let tried = false;
  // Which work of `exclusive` the running code belongs to, also after an await. It is over when
  // `running` is false: what a handler left behind may then use the service as anyone else.
  const turns = new AsyncLocalStorage<{ running: boolean } | undefined>();
  const log =
    options.log ??
    ((entry: LogEntry) => {
      if (entry.level === "error") console.error(`[vard] ${entry.event}`, entry);
    });
  const rt: Runtime = {
    ...options,
    ports: options.ports ?? {},
    // Nothing waits for the log, so it may use the service, also when a handler is running.
    log: (entry) => turns.run(undefined, () => log(entry)),
    handlerTimeoutMs,
    // Times are compared as texts, so a clock that gives another form would answer wrong.
    now: () => {
      const given = clock();
      const time = parseValue({ type: "timestamp" }, given);
      if (!time.ok) {
        throw new Error(
          `The clock "now" gave ${JSON.stringify(given)}. It must give a time with a zone, such as "2027-03-01T09:00:00.000Z".`,
        );
      }
      return time.value as string;
    },
    all: (sql, params = {}) => db.prepare(sql).all(used(sql, params)) as Row[],
    get: (sql, params = {}) => db.prepare(sql).get(used(sql, params)) as Row | undefined,
    run: (sql, params = {}) => void db.prepare(sql).run(used(sql, params)),
    exclusive(work) {
      rt.refuseInside();
      const turn = { running: true };
      const result = queue
        .then(() => turns.run(turn, work))
        .finally(() => {
          turn.running = false;
        });
      queue = result.catch(() => {});
      return result;
    },
    refuseInside() {
      if (!turns.getStore()?.running) return;
      throw new Error(
        "The service was called from inside a handler, a port or other work that it is running. It does one thing at a time, so that call would wait for itself. In a handler, use ctx.tx, and give a port what it needs as input. Do the rest before the command, or after it in onEvent.",
      );
    },
    files: {
      info(id) {
        if (id === null) return null;
        const sql = `SELECT "id", "filename", "content_type", "size" FROM "_vard_files" WHERE "id" = :id`;
        const file = rt.get(sql, { id }) as FileInfo | undefined;
        // A file that was stored before a missing type got one.
        return file ? { ...file, content_type: file.content_type || UNKNOWN_TYPE } : null;
      },
      describe(id) {
        const info = rt.files.info(id);
        return (
          info && { filename: info.filename, content_type: info.content_type, size: info.size }
        );
      },
    },
    options: {
      get(id) {
        const option = rt.get(`SELECT * FROM "_vard_options" WHERE "id" = :id`, { id });
        return option && { ...option, set: option.set_name, active: Boolean(option.active) };
      },
    },
    deliverEvents() {
      if (!rt.onEvent || delivering || !db.isOpen) return;
      delivering = true;
      tried = true;
      // onEvent is outside the turn of the command, so it may use the service.
      void turns.run(undefined, deliver);
    },
  };

  /**
   * The oldest event that is not delivered. It is only read and marked when no command is running,
   * since the event of a running command may still be rolled back.
   */
  const undelivered = () => {
    const sql = `SELECT * FROM "_vard_events" WHERE "delivered_at" IS NULL ORDER BY "seq" LIMIT 1`;
    const e = rt.get(sql);
    // Said here, and not after an await: the next command may store an event before that.
    if (!e) delivering = false;
    return e;
  };
  async function deliver() {
    try {
      let e = undelivered();
      while (e) {
        const { seq, name, payload, created_at } = e;
        await rt.onEvent!({ seq, name, payload: JSON.parse(payload), created_at });
        clearTimeout(retry);
        retry = undefined;
        wait = FIRST_WAIT;
        e = await rt.exclusive(() => {
          rt.run(`UPDATE "_vard_events" SET "delivered_at" = :at WHERE "seq" = :seq`, {
            at: new Date().toISOString(),
            seq,
          });
          return undelivered();
        });
      }
    } catch (error) {
      delivering = false;
      // The application has stopped. The event is delivered when it starts again.
      if (!db.isOpen) return;
      rt.log({ level: "error", event: "event_delivery_failed", error });
      // A command that tried before the planned attempt does not move it, and the wait is not
      // longer for it: otherwise a busy second would put the next attempt minutes away.
      if (retry) return;
      deliverLater(wait);
      wait = Math.min(wait * 2, LONGEST_WAIT);
    }
  }
  function deliverLater(ms: number) {
    retry = setTimeout(() => {
      retry = undefined;
      void rt.exclusive(() => rt.deliverEvents());
    }, ms);
    // A process that is done does not stay for this.
    retry.unref();
  }
  // What an earlier run did not deliver. Not at once: onEvent may use the app that is being made.
  // When a command has come first, all that waits was tried after it, and this is not one more try.
  if (rt.onEvent) {
    const first = () => tried || rt.deliverEvents();
    setTimeout(() => void rt.exclusive(first), 0).unref();
  }
  return rt;
}

// --- Stored rows --------------------------------------------------------------------------------

/** A stored row as a handler sees it: every field, and a file as its description. */
export function presentRow(rt: Runtime, entity: string, raw: Row): Row {
  const out: Row = {};
  for (const [name, def] of Object.entries<any>(entityFields(rt.doc, entity))) {
    out[name] = def.type === "file" ? rt.files.info(raw[name]) : fromDb(def, raw[name]);
  }
  return out;
}

export const loadRow = (rt: Runtime, entity: string, id: string): Row | undefined =>
  rt.get(`SELECT * FROM ${q(entity)} WHERE "id" = :id`, { id });

const acceptable = (rule: any, type: string) =>
  rule.accept.includes("*/*") || rule.accept.includes(type);

/** The limits on a field hold for everything that is stored, not only for input. */
function storable(rt: Runtime, name: string, def: FieldDef, value: any, current: unknown): any {
  if (def.type === "file" && value !== null && value !== undefined) {
    const id = typeof value === "object" ? value.id : value;
    if (id === current) return id;
    const file =
      typeof id === "string"
        ? rt.get(`SELECT * FROM "_vard_files" WHERE "id" = :id AND "attached" = 0`, { id })
        : undefined;
    if (!file || !acceptable(def.file, file.content_type) || file.size > def.file.max_bytes) {
      const why = !file
        ? "there is no such file that is not already in use"
        : file.size > def.file.max_bytes
          ? `it is ${file.size} bytes, and at most ${def.file.max_bytes} are taken`
          : `it is ${file.content_type}, and the field takes ${def.file.accept.join(", ")}`;
      throw new Problem(422, "ConstraintViolation", `${name} does not accept this file: ${why}.`);
    }
    rt.run(`UPDATE "_vard_files" SET "attached" = 1 WHERE "id" = :id`, { id });
    return id;
  }
  const parsed = parseValue(def, value ?? null, rt.doc.types);
  if (!parsed.ok) {
    const why = explain(def, value, parsed.message, false);
    throw new Problem(422, "ConstraintViolation", `${name}: ${why}`);
  }
  return toDb(def, parsed.value);
}

/**
 * Does all of the work on a row, or none of it. A handler may catch the error and go on, and what
 * was refused must then not be stored with the rest.
 */
function whole<T>(rt: Runtime, work: () => T): T {
  rt.db.exec("SAVEPOINT vard_row");
  try {
    const result = work();
    rt.db.exec("RELEASE vard_row");
    return result;
  } catch (err) {
    // SQLite ends the transaction itself for some errors, such as a full disk.
    if (rt.db.isTransaction) rt.db.exec("ROLLBACK TO vard_row; RELEASE vard_row");
    throw err;
  }
}

function write(rt: Runtime, sql: string, params: Params): void {
  try {
    rt.run(sql, params);
  } catch (err: any) {
    throw storageProblem(err) ?? err;
  }
}

/** The fields that SQLite names: "UNIQUE constraint failed: User.email, User.team_id". */
const columnsOf = (err: any): string[] => {
  const columns = /failed: (.+)$/.exec(String(err.message))?.[1];
  return columns ? columns.split(", ").map((column) => column.split(".").pop()!) : [];
};

/** What SQLite refused, as the answer the standard asks for. */
export function storageProblem(err: any): Problem | null {
  switch (err?.errcode) {
    case 2067: // SQLITE_CONSTRAINT_UNIQUE
    case 1555: {
      // SQLITE_CONSTRAINT_PRIMARYKEY. SQLite names the columns: "... failed: User.email".
      return new Problem(409, "UniqueConflict", taken(columnsOf(err)));
    }
    case 787: // SQLITE_CONSTRAINT_FOREIGNKEY
      return new Problem(
        422,
        "ReferenceViolation",
        "This refers to something that is gone, or is still in use by something else.",
      );
    case 1299: // SQLITE_CONSTRAINT_NOTNULL
      return new Problem(422, "ConstraintViolation", missing(columnsOf(err)[0]));
    default:
      return null;
  }
}

function checkInvariants(rt: Runtime, entity: string, id: string): void {
  const invariants = Object.entries<any>(rt.doc.entities[entity].invariants ?? {});
  if (invariants.length === 0) return;
  const c = createCtx(rt.doc, { actor: { id: null, role: null, kind: "" }, client: "", now: "" });
  const scope = { known: {}, rows: { row: { alias: "t0", entity } } };
  const columns = invariants.map(([name, condition]) => {
    const out = compile(c, condition, scope, "raw");
    const broken = out.k === "sql" ? `(${out.sql} IS FALSE)` : out.v === false ? "1" : "0";
    return `${broken} AS ${q(name)}`;
  });
  const sql = `SELECT ${columns.join(", ")} FROM ${q(entity)} AS t0 WHERE t0."id" = ${c.binder.bind(id)}`;
  const row = rt.get(sql, c.binder.params) ?? {};
  for (const [name] of invariants) {
    if (!row[name]) continue;
    // The user gets the name as words. The developer finds the rule by the name it has.
    const reason = `The invariant ${name} of ${entity} does not hold.`;
    rt.log({ level: "info", event: "invariant_broken", operation: entity, reason });
    const detail = ruleBroken(name);
    throw new Problem(422, "InvariantViolation", detail, undefined, `${detail} (${name})`);
  }
}

export const insertRow = (rt: Runtime, caller: Caller, entity: string, values: Row): Row =>
  whole(rt, () => insert(rt, caller, entity, values));

function insert(rt: Runtime, caller: Caller, entity: string, values: Row): Row {
  const fields = entityFields(rt.doc, entity) as Record<string, FieldDef>;
  const row: Row = { id: uuidv7(), created_at: caller.now, updated_at: caller.now, version: 1 };
  for (const [name, def] of Object.entries(fields)) {
    if (name in row) continue;
    if (name === "created_by_id") row[name] = caller.actor.id;
    else
      row[name] = storable(
        rt,
        name,
        def,
        values[name] === undefined ? def.default : values[name],
        null,
      );
  }
  const names = Object.keys(row);
  try {
    write(
      rt,
      `INSERT INTO ${q(entity)} (${names.map(q).join(", ")}) VALUES (${names.map((_, i) => `:v${i}`).join(", ")})`,
      Object.fromEntries(names.map((n, i) => [`v${i}`, row[n]])),
    );
  } catch (err) {
    // The most common reason is hard to guess: the caller is signed in, but is not a stored User.
    const creator = row.created_by_id;
    if (
      err instanceof Problem &&
      err.code === "ReferenceViolation" &&
      typeof creator === "string" &&
      !rt.get(`SELECT 1 AS "found" FROM "User" WHERE "id" = :id`, { id: creator })
    ) {
      rt.log({
        level: "error",
        event: "unknown_actor",
        operation: `create ${entity}`,
        reason: `The caller ${creator} is not a row in User, so created_by_id cannot be stored. authenticate must return the id of a stored User.`,
      });
      throw new Problem(422, "ReferenceViolation", "The caller is not a stored user.");
    }
    throw namedReference(rt, fields, row, err);
  }
  checkInvariants(rt, entity, row.id);
  return presentRow(rt, entity, loadRow(rt, entity, row.id)!);
}

/**
 * SQLite does not say which reference pointed at nothing. The field is found here, so that the
 * answer names it, as the answer for a value that is not unique does.
 */
function namedReference(
  rt: Runtime,
  fields: Record<string, FieldDef>,
  values: Row,
  err: unknown,
): unknown {
  if (!(err instanceof Problem) || err.code !== "ReferenceViolation") return err;
  for (const [name, def] of Object.entries(fields)) {
    const id = values[name];
    const table = def.references ?? (def.choice_set ? "_vard_options" : undefined);
    if (!table || typeof id !== "string") continue;
    if (!rt.get(`SELECT 1 AS "found" FROM ${q(table)} WHERE "id" = :id`, { id })) {
      return new Problem(422, "ReferenceViolation", pointsNowhere(name));
    }
  }
  return err;
}

export const updateRow = (rt: Runtime, now: string, entity: string, id: string, patch: Row): Row =>
  whole(rt, () => update(rt, now, entity, id, patch));

function update(rt: Runtime, now: string, entity: string, id: string, patch: Row): Row {
  const fields = entityFields(rt.doc, entity) as Record<string, FieldDef>;
  const current = loadRow(rt, entity, id);
  if (!current) throw new Error(`There is no ${entity} ${id} to update.`);
  const params: Params = { id, now };
  const sets = [`"updated_at" = :now`, `"version" = "version" + 1`];
  const replaced: string[] = [];
  Object.entries(patch).forEach(([name, value], i) => {
    if (value === undefined) return;
    const def = fields[name]!;
    params[`v${i}`] = storable(rt, name, def, value, current[name]);
    sets.push(`${q(name)} = :v${i}`);
    if (def.type === "file" && current[name] !== null && current[name] !== params[`v${i}`]) {
      replaced.push(current[name]);
    }
  });
  try {
    write(rt, `UPDATE ${q(entity)} SET ${sets.join(", ")} WHERE "id" = :id`, params);
  } catch (err) {
    throw namedReference(rt, fields, patch, err);
  }
  // A file that is no longer on a row must not be possible to download.
  for (const file of replaced) rt.run(`DELETE FROM "_vard_files" WHERE "id" = :file`, { file });
  checkInvariants(rt, entity, id);
  return presentRow(rt, entity, loadRow(rt, entity, id)!);
}

/** Deletes a row, and does what `on_delete` says for every field that refers to it. */
export function removeRow(rt: Runtime, now: string, entity: string, id: string): void {
  // A cascade may delete rows that refer to each other, so references are checked at the end.
  rt.db.exec("PRAGMA defer_foreign_keys = ON;");
  try {
    whole(rt, () => remove(rt, now, entity, id));
  } finally {
    // What is written after this is checked at once again, so that the handler is told.
    rt.db.exec("PRAGMA defer_foreign_keys = OFF;");
  }
}

function remove(rt: Runtime, now: string, entity: string, id: string): void {
  const seen = new Set<string>();
  // Rows that lost a reference. Each is one change, however many of its fields became null.
  const emptied = new Map<string, { entity: string; id: string }>();
  const removeOne = (name: string, rowId: string) => {
    const key = `${name}:${rowId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const row = loadRow(rt, name, rowId);
    if (!row) return;
    for (const other of Object.keys(rt.doc.entities)) {
      for (const [field, def] of Object.entries<any>(entityFields(rt.doc, other))) {
        if (def.references !== name) continue;
        const sql = `SELECT "id" FROM ${q(other)} WHERE ${q(field)} = :id`;
        for (const referrer of rt.all(sql, { id: rowId })) {
          const referrerKey = `${other}:${referrer.id}`;
          if (seen.has(referrerKey)) continue;
          if (def.on_delete === "cascade") removeOne(other, referrer.id);
          else if (def.on_delete === "set_null") {
            // This counts as a change of that row: one change, the first time.
            const first = !emptied.has(referrerKey);
            emptied.set(referrerKey, { entity: other, id: referrer.id });
            const change = first ? `, "updated_at" = :now, "version" = "version" + 1` : "";
            write(rt, `UPDATE ${q(other)} SET ${q(field)} = NULL${change} WHERE "id" = :id`, {
              now,
              id: referrer.id,
            });
          } else {
            throw new Problem(422, "ReferenceViolation", inUse(other));
          }
        }
      }
    }
    rt.run(`DELETE FROM ${q(name)} WHERE "id" = :id`, { id: rowId });
    for (const [field, def] of Object.entries<any>(entityFields(rt.doc, name))) {
      if (def.type !== "file" || row[field] === null) continue;
      rt.run(`DELETE FROM "_vard_files" WHERE "id" = :file`, { file: row[field] });
    }
  };
  removeOne(entity, id);
  // The invariants must hold for the row as it ends, and a cascade may have deleted it since.
  for (const [key, row] of emptied) {
    if (!seen.has(key)) checkInvariants(rt, row.entity, row.id);
  }
}
